import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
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
      .compile();

    controller = module.get<AutomationController>(AutomationController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
