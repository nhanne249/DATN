import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';

// Guards are covered by their own specs
const allowAll = { canActivate: () => true };

describe('SettingsController', () => {
  let controller: SettingsController;
  const settingsService = {
    updateLabel: jest.fn(),
    removeLabel: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [SettingsController],
      providers: [{ provide: SettingsService, useValue: settingsService }],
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

    controller = module.get<SettingsController>(SettingsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('scopes updates and deletes by the request property', async () => {
    await controller.updateLabel('label-1', { name: 'VIP' }, undefined, 'prop-1');
    expect(settingsService.updateLabel).toHaveBeenCalledWith(
      'label-1',
      { name: 'VIP' },
      'prop-1',
    );

    await controller.removeLabel('label-1', 'prop-1');
    expect(settingsService.removeLabel).toHaveBeenCalledWith('label-1', 'prop-1');
  });
});
