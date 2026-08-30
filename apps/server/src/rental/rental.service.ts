import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import { Vehicle, VehicleStatus } from './entities/vehicle.entity';
import { VehicleRental, RentalStatus } from './entities/vehicle-rental.entity';
import {
  CreateVehicleDto,
  CreateRentalDto,
  UpdateVehicleDto,
} from './dto/rental.dto';

// Allowed status transitions for the rental state machine
const ALLOWED_TRANSITIONS: Record<RentalStatus, RentalStatus[]> = {
  [RentalStatus.ACTIVE]: [RentalStatus.COMPLETED, RentalStatus.CANCELLED],
  [RentalStatus.COMPLETED]: [],
  [RentalStatus.CANCELLED]: [],
};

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

  async updateVehicle(id: string, dto: UpdateVehicleDto) {
    const vehicle = await this.vehicleRepo.findOne({ where: { id } });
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
    const totalAmount = days * dto.pricePerDay;

    return this.dataSource.transaction(async (manager) => {
      // Check vehicle availability before creating rental
      if (dto.vehicleId) {
        const vehicle = await manager.findOne(Vehicle, {
          where: { id: dto.vehicleId },
          lock: { mode: 'pessimistic_write' },
        });
        if (!vehicle) throw new NotFoundException('Vehicle not found');
        if (vehicle.status !== VehicleStatus.AVAILABLE) {
          throw new BadRequestException(
            `Vehicle "${vehicle.name}" is not available (current status: ${vehicle.status})`,
          );
        }
      }

      // 1. Create Rental Record
      const rental = this.rentalRepo.create({
        ...dto,
        startTime: start,
        endTime: end,
        totalAmount,
        status: RentalStatus.ACTIVE,
      });
      const savedRental = await manager.save(rental);

      // 2. Update Vehicle Status if internal
      if (dto.vehicleId) {
        await manager.update(Vehicle, dto.vehicleId, {
          status: VehicleStatus.RENTED,
        });
      }

      return savedRental;
    });
  }

  async recordPickup(id: string) {
    const rental = await this.rentalRepo.findOneBy({ id });
    if (!rental) throw new NotFoundException('Rental not found');
    if (rental.status !== RentalStatus.ACTIVE) {
      throw new BadRequestException('Can only pick up active rentals');
    }
    if (rental.actualPickupTime) {
      throw new BadRequestException('Rental has already been picked up');
    }
    await this.rentalRepo.update(id, { actualPickupTime: new Date() });
    return this.rentalRepo.findOneBy({ id });
  }

  async recordReturn(id: string) {
    const rental = await this.rentalRepo.findOneBy({ id });
    if (!rental) throw new NotFoundException('Rental not found');
    if (rental.status !== RentalStatus.ACTIVE) {
      throw new BadRequestException('Can only return active rentals');
    }

    return this.dataSource.transaction(async (manager) => {
      await manager.update(VehicleRental, id, {
        actualReturnTime: new Date(),
        status: RentalStatus.COMPLETED,
      });

      if (rental.vehicleId) {
        await manager.update(Vehicle, rental.vehicleId, {
          status: VehicleStatus.AVAILABLE,
        });
      }
      return this.rentalRepo.findOneBy({ id });
    });
  }

  async updateStatus(id: string, status: RentalStatus) {
    const rental = await this.rentalRepo.findOneBy({ id });
    if (!rental) throw new NotFoundException('Rental not found');

    // Validate state machine transitions
    const allowed = ALLOWED_TRANSITIONS[rental.status];
    if (!allowed || !allowed.includes(status)) {
      throw new BadRequestException(
        `Cannot transition from "${rental.status}" to "${status}". Allowed transitions: ${allowed?.join(', ') || 'none'}`,
      );
    }

    return this.dataSource.transaction(async (manager) => {
      await manager.update(VehicleRental, id, { status });

      // Revert vehicle status when rental is completed or cancelled
      if (
        (status === RentalStatus.COMPLETED || status === RentalStatus.CANCELLED) &&
        rental.vehicleId
      ) {
        await manager.update(Vehicle, rental.vehicleId, {
          status: VehicleStatus.AVAILABLE,
        });
      }

      return this.rentalRepo.findOneBy({ id });
    });
  }
}
