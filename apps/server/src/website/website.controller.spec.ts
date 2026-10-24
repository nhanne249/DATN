import { Test, TestingModule } from '@nestjs/testing';
import { WebsiteController } from './website.controller';
import { WebsiteService } from './website.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';

describe('WebsiteController', () => {
  let controller: WebsiteController;
  const websiteService = { getConfig: jest.fn(), updateConfig: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const allow = { canActivate: jest.fn(() => true) };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [WebsiteController],
      providers: [{ provide: WebsiteService, useValue: websiteService }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue(allow)
      .overrideGuard(RolesGuard)
      .useValue(allow)
      .overrideGuard(PropertyAccessGuard)
      .useValue(allow)
      .overrideGuard(PermissionGuard)
      .useValue(allow)
      .compile();

    controller = module.get<WebsiteController>(WebsiteController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('reads and updates the config of the requested property', async () => {
    websiteService.getConfig.mockResolvedValue({ id: 'cfg-1' });
    websiteService.updateConfig.mockResolvedValue({
      id: 'cfg-1',
      theme: 'dark',
    });

    await expect(controller.getConfig('property-1')).resolves.toEqual({
      id: 'cfg-1',
    });
    await controller.updateConfig('property-1', { theme: 'dark' });

    expect(websiteService.getConfig).toHaveBeenCalledWith('property-1');
    expect(websiteService.updateConfig).toHaveBeenCalledWith('property-1', {
      theme: 'dark',
    });
  });
});
