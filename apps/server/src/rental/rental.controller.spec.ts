import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { RentalController } from './rental.controller';
import { RentalService } from './rental.service';
import { RentalStatus } from './entities/vehicle-rental.entity';

// Guards are covered by their own specs
const allowAll = { canActivate: () => true };

describe('RentalController', () => {
  let controller: RentalController;
  const rentalService = {
    recordReturn: jest.fn(),
    updateStatus: jest.fn(),
    updateRental: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RentalController],
      providers: [{ provide: RentalService, useValue: rentalService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(allowAll)
      .overrideGuard(RolesGuard)
      .useValue(allowAll)
      .overrideGuard(PropertyAccessGuard)
      .useValue(allowAll)
      .overrideGuard(PermissionGuard)
      .useValue(allowAll)
      .compile();

    controller = module.get<RentalController>(RentalController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('passes the request property scope (query first, then body) to the service', async () => {
    await controller.recordReturn('rental-1', undefined, 'prop-body');
    expect(rentalService.recordReturn).toHaveBeenCalledWith('rental-1', 'prop-body');

    await controller.updateStatus(
      'rental-1',
      { status: RentalStatus.CANCELLED },
      'prop-query',
      'prop-body',
    );
    expect(rentalService.updateStatus).toHaveBeenCalledWith(
      'rental-1',
      RentalStatus.CANCELLED,
      'prop-query',
    );

    await controller.updateRental(
      'rental-1',
      { notes: 'Updated note' },
      undefined,
      'prop-body',
    );
    expect(rentalService.updateRental).toHaveBeenCalledWith(
      'rental-1',
      { notes: 'Updated note' },
      'prop-body',
    );
  });
});
