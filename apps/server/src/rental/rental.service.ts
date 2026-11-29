import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
import { Vehicle, VehicleStatus } from './entities/vehicle.entity';
import { VehicleRental, RentalStatus } from './entities/vehicle-rental.entity';
import {
  CreateVehicleDto,
  CreateRentalDto,
  UpdateVehicleDto,
  UpdateRentalDto,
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

const UPDATABLE_VEHICLE_FIELDS = [
  'plateNumber',
  'name',
  'provider',
  'type',
  'dailyPrice',
  'status',
] as const satisfies ReadonlyArray<keyof UpdateVehicleDto>;

const UPDATABLE_RENTAL_FIELDS = [
  'vehicleName',
  'plateNumber',
  'type',
  'provider',
  'guestName',
  'guestPhone',
  'notes',
] as const satisfies ReadonlyArray<keyof UpdateRentalDto>;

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

  /**
   * Writes only the edited columns under a row lock (save() would write back a stale status set by a
   * concurrent rental). The status is owned by rentals while one is ACTIVE, and RENTED is only ever
   * set by creating a rental.
   */
  async updateVehicle(id: string, dto: UpdateVehicleDto, propertyId?: string) {
    return this.dataSource.transaction(async (manager) => {
      const vehicle = await manager.findOne(Vehicle, {
        where: scoped(id, propertyId),
        lock: { mode: 'pessimistic_write' },
      });
      if (!vehicle) throw new NotFoundException('Vehicle not found');

      if (dto.status !== undefined && dto.status !== vehicle.status) {
        if (dto.status === VehicleStatus.RENTED) {
          throw new BadRequestException(
            'A vehicle becomes RENTED by creating a rental, not by editing it',
          );
        }
        const activeRental = await manager.exists(VehicleRental, {
          where: { vehicleId: vehicle.id, status: RentalStatus.ACTIVE },
        });
        if (activeRental) {
          throw new BadRequestException(
            `Vehicle "${vehicle.name}" has an active rental; complete or cancel it before changing its status`,
          );
        }
      }

      const changes: Partial<Vehicle> = {};
      for (const key of UPDATABLE_VEHICLE_FIELDS) {
        if (dto[key] !== undefined) Object.assign(changes, { [key]: dto[key] });
      }
      if (Object.keys(changes).length > 0)
        await manager.update(Vehicle, vehicle.id, changes);
      return manager.findOneOrFail(Vehicle, { where: { id: vehicle.id } });
    });
  }

  // ===== RENTALS =====
  findAllRentals(propertyId: string) {
    return this.rentalRepo.find({
      where: { propertyId },
      relations: [
        'vehicle',
        'booking',
        'booking.rooms',
        'booking.rooms.room',
        'booking.guest',
      ],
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

  async updateRental(id: string, dto: UpdateRentalDto, propertyId?: string) {
    return this.dataSource.transaction(async (manager) => {
      const rental = await this.lockRental(manager, id, propertyId);
      if (rental.status === RentalStatus.CANCELLED) {
        throw new BadRequestException('Cannot update a cancelled rental');
      }

      const start = dto.startTime ? new Date(dto.startTime) : rental.startTime;
      const end = dto.endTime ? new Date(dto.endTime) : rental.endTime;
      if (end <= start) {
        throw new BadRequestException('endTime must be after startTime');
      }

      const pricePerDay = dto.pricePerDay ?? rental.pricePerDay;
      const days = Math.max(
        1,
        Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
      );
      const totalAmount = round2(days * pricePerDay);

      const changes: Partial<VehicleRental> = {
        startTime: start,
        endTime: end,
        pricePerDay,
        totalAmount,
      };
      for (const key of UPDATABLE_RENTAL_FIELDS) {
        if (dto[key] !== undefined) Object.assign(changes, { [key]: dto[key] });
      }

      const nextVehicleId =
        dto.vehicleId === undefined ? undefined : dto.vehicleId || null;
      const currentVehicleId = rental.vehicleId ?? null;
      if (nextVehicleId !== undefined && nextVehicleId !== currentVehicleId) {
        if (rental.status !== RentalStatus.ACTIVE) {
          throw new BadRequestException(
            'Cannot change vehicle of a completed rental',
          );
        }
        if (nextVehicleId) {
          const newVehicle = await manager.findOne(Vehicle, {
            where: { id: nextVehicleId, propertyId: rental.propertyId },
            lock: { mode: 'pessimistic_write' },
          });
          if (!newVehicle) throw new NotFoundException('Vehicle not found');
          if (newVehicle.status !== VehicleStatus.AVAILABLE) {
            throw new BadRequestException(
              `Vehicle "${newVehicle.name}" is not available (current status: ${newVehicle.status})`,
            );
          }
          await this.releaseVehicle(manager, rental.vehicleId);
          await manager.update(Vehicle, nextVehicleId, {
            status: VehicleStatus.RENTED,
          });
          changes.vehicleId = nextVehicleId;
        } else {
          await this.releaseVehicle(manager, rental.vehicleId);
          Object.assign(changes, { vehicleId: null });
        }
      }

      const oldBookingId = rental.bookingId ?? null;
      const nextBookingId =
        dto.bookingId === undefined ? oldBookingId : dto.bookingId || null;
      const bookingChanged = nextBookingId !== oldBookingId;
      if (bookingChanged) {
        Object.assign(changes, { bookingId: nextBookingId });
      }

      const applyWrite = () => manager.update(VehicleRental, id, changes);

      if (bookingChanged) {
        if (nextBookingId) {
          await addBookingCharge(
            manager,
            { bookingId: nextBookingId, propertyId: rental.propertyId },
            applyWrite,
          );
        } else {
          await applyWrite();
        }
        if (oldBookingId) {
          await recalculateBookingTotals(manager, oldBookingId);
        }
      } else {
        await this.withBookingTotals(manager, rental, applyWrite);
      }

      return manager.findOneBy(VehicleRental, { id });
    });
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
      if (
        status === RentalStatus.COMPLETED ||
        status === RentalStatus.CANCELLED
      ) {
        await this.releaseVehicle(manager, rental.vehicleId);
      }

      return manager.findOneBy(VehicleRental, { id });
    });
  }
}
