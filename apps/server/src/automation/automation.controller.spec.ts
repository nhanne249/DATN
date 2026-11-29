import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { REQUIRE_PERMISSION_KEY } from '../auth/decorators/require-permission.decorator';
import { AutomationController } from './automation.controller';
import { AutomationService } from './automation.service';

// Guards are covered by their own specs
const allowAll = { canActivate: () => true };

describe('AutomationController', () => {
  let controller: AutomationController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AutomationController],
      providers: [{ provide: AutomationService, useValue: {} }],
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

    controller = module.get<AutomationController>(AutomationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('requires task permissions (view to read, manage to create)', () => {
    const meta = (name: keyof AutomationController) =>
      Reflect.getMetadata(
        REQUIRE_PERMISSION_KEY,
        AutomationController.prototype[name],
      ) as unknown;
    expect(meta('findAllTemplates')).toEqual({
      resource: 'entity.task',
      action: 'view',
    });
    expect(meta('createTemplate')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
    expect(meta('findAllFlows')).toEqual({
      resource: 'entity.task',
      action: 'view',
    });
    expect(meta('createFlow')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
    expect(meta('updateTemplate')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
    expect(meta('deleteTemplate')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
    expect(meta('updateFlow')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
    expect(meta('deleteFlow')).toEqual({
      resource: 'entity.task',
      action: 'manage',
    });
  });
});
