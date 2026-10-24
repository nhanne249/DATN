import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Vehicle, VehicleStatus } from './entities/vehicle.entity';
import { VehicleRental, RentalStatus } from './entities/vehicle-rental.entity';
import {
  CreateVehicleDto,
  CreateRentalDto,
  UpdateVehicleDto,
} from './dto/rental.dto';
import {
  addBookingCharge,
  recalculateBookingTotals,
  round2,
} from '../booking/booking-helpers';

// Allowed status transitions for the rental state machine
const ALLOWED_TRANSITIONS: Record<RentalStatus, RentalStatus[]> = {
  [RentalStatus.ACTIVE]: [RentalStatus.COMPLETED, RentalStatus.CANCELLED],
  [RentalStatus.COMPLETED]: [],
  [RentalStatus.CANCELLED]: [],
};

const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

@Injectable()
export class RentalService {
  constructor(
    @InjectRepository(Vehicle)
    private readonly vehicleRepo: Repository<Vehicle>,
    @InjectRepository(VehicleRental)
    private readonly rentalRepo: Repository<VehicleRental>,
    private readonly dataSource: DataSource,
  ) {}

  // ===== VEHICLES =====
  findAllVehicles(propertyId: string) {
    return this.vehicleRepo.find({
      where: { propertyId },
      order: { plateNumber: 'ASC' },
    });
  }

  async createVehicle(dto: CreateVehicleDto) {
    const vehicle = this.vehicleRepo.create(dto);
    return this.vehicleRepo.save(vehicle);
  }

  async updateVehicle(id: string, dto: UpdateVehicleDto, propertyId?: string) {
    const vehicle = await this.vehicleRepo.findOne({ where: scoped(id, propertyId) });
    if (!vehicle) throw new NotFoundException('Vehicle not found');

    Object.assign(vehicle, dto);
    return this.vehicleRepo.save(vehicle);
  }

  // ===== RENTALS =====
  findAllRentals(propertyId: string) {
    return this.rentalRepo.find({
      where: { propertyId },
      relations: ['vehicle', 'booking'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * A rental linked to a booking (dto.bookingId, same property, not CANCELLED / NO_SHOW) is
   * billed on it: the booking's totals are re-derived in the same transaction.
   */
  async createRental(dto: CreateRentalDto) {
    const start = new Date(dto.startTime);
    const end = new Date(dto.endTime);

    // Validate date ordering
    if (end <= start) {
      throw new BadRequestException('endTime must be after startTime');
    }

    const days = Math.max(
      1,
      Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
    );
    const totalAmount = round2(days * dto.pricePerDay);

    return this.dataSource.transaction(async (manager) => {
      // The vehicle must belong to the same property and be free
      if (dto.vehicleId) {
        const vehicle = await manager.findOne(Vehicle, {
          where: { id: dto.vehicleId, propertyId: dto.propertyId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!vehicle) throw new NotFoundException('Vehicle not found');
        if (vehicle.status !== VehicleStatus.AVAILABLE) {
          throw new BadRequestException(
            `Vehicle "${vehicle.name}" is not available (current status: ${vehicle.status})`,
          );
        }
      }

      // 1. Create Rental Record (billed on the linked booking, if any)
      const rental = manager.create(VehicleRental, {
        ...dto,
        startTime: start,
        endTime: end,
        totalAmount,
        status: RentalStatus.ACTIVE,
      });
      const save = () => manager.save(rental);
      const savedRental = dto.bookingId
        ? await addBookingCharge(
            manager,
            { bookingId: dto.bookingId, propertyId: dto.propertyId },
            save,
          )
        : await save();

      // 2. Update Vehicle Status if internal
      if (dto.vehicleId) {
        await manager.update(Vehicle, dto.vehicleId, {
          status: VehicleStatus.RENTED,
        });
      }

      return savedRental;
    });
  }

  /** Loads and row-locks a rental (of the property, when given) inside a transaction. */
  private async lockRental(
    manager: EntityManager,
    id: string,
    propertyId?: string,
  ): Promise<VehicleRental> {
    const rental = await manager.findOne(VehicleRental, {
      where: scoped(id, propertyId),
      lock: { mode: 'pessimistic_write' },
    });
    if (!rental) throw new NotFoundException('Rental not found');
    return rental;
  }

  /** Runs `change` and re-derives the totals of the booking the rental is billed on, if any. */
  private async withBookingTotals(
    manager: EntityManager,
    rental: VehicleRental,
    change: () => Promise<unknown>,
  ): Promise<void> {
    if (rental.bookingId) {
      await recalculateBookingTotals(manager, rental.bookingId, change);
    } else {
      await change();
    }
  }

  /** Frees the vehicle only while it is still marked RENTED (keeps MAINTENANCE as is). */
  private async releaseVehicle(manager: EntityManager, vehicleId?: string) {
    if (!vehicleId) return;
    await manager.update(
      Vehicle,
      { id: vehicleId, status: VehicleStatus.RENTED },
      { status: VehicleStatus.AVAILABLE },
    );
  }

  async recordPickup(id: string, propertyId?: string) {
    return this.dataSource.transaction(async (manager) => {
      const rental = await this.lockRental(manager, id, propertyId);
      if (rental.status !== RentalStatus.ACTIVE) {
        throw new BadRequestException('Can only pick up active rentals');
      }
      if (rental.actualPickupTime) {
        throw new BadRequestException('Rental has already been picked up');
      }
      await manager.update(VehicleRental, id, { actualPickupTime: new Date() });
      return manager.findOneBy(VehicleRental, { id });
    });
  }

  async recordReturn(id: string, propertyId?: string) {
    return this.dataSource.transaction(async (manager) => {
      const rental = await this.lockRental(manager, id, propertyId);
      if (rental.status !== RentalStatus.ACTIVE) {
        throw new BadRequestException('Can only return active rentals');
      }

      await this.withBookingTotals(manager, rental, () =>
        manager.update(VehicleRental, id, {
          actualReturnTime: new Date(),
          status: RentalStatus.COMPLETED,
        }),
      );
      await this.releaseVehicle(manager, rental.vehicleId);

      // Read back through the transaction so the response reflects these writes
      return manager.findOneBy(VehicleRental, { id });
    });
  }

  async updateStatus(id: string, status: RentalStatus, propertyId?: string) {
    return this.dataSource.transaction(async (manager) => {
      const rental = await this.lockRental(manager, id, propertyId);

      // Validate state machine transitions
      const allowed = ALLOWED_TRANSITIONS[rental.status];
      if (!allowed || !allowed.includes(status)) {
        throw new BadRequestException(
          `Cannot transition from "${rental.status}" to "${status}". Allowed transitions: ${allowed?.join(', ') || 'none'}`,
        );
      }

      // A cancelled rental drops off the booking's bill.
      await this.withBookingTotals(manager, rental, () =>
        manager.update(VehicleRental, id, { status }),
      );

      // Revert vehicle status when rental is completed or cancelled
      if (status === RentalStatus.COMPLETED || status === RentalStatus.CANCELLED) {
        await this.releaseVehicle(manager, rental.vehicleId);
      }

      return manager.findOneBy(VehicleRental, { id });
    });
  }
}
