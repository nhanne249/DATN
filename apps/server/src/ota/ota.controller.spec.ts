import { Test, TestingModule } from '@nestjs/testing';
import { ROLE } from '../user/enum/role';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { OtaController } from './ota.controller';
import { OtaService } from './ota.service';

describe('OtaController', () => {
  let controller: OtaController;

  const otaServiceMock = {
    findAllChannels: jest.fn(),
    findChannelById: jest.fn(),
    createChannel: jest.fn(),
    updateChannel: jest.fn(),
    deleteChannel: jest.fn(),
    createMapping: jest.fn(),
    deleteMapping: jest.fn(),
    getSyncLogs: jest.fn(),
    processWebhook: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const allow = { canActivate: jest.fn(() => true) };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [OtaController],
      providers: [{ provide: OtaService, useValue: otaServiceMock }],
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

    controller = module.get<OtaController>(OtaController);
  });

  it('passes user context into service for property-scoped listing', async () => {
    const req: any = {
      user: {
        id: 'user-1',
        role: ROLE.INTERNAL_USER,
        propertyId: 'property-1',
      },
    };
    otaServiceMock.findAllChannels.mockResolvedValue([]);

    await controller.findAllChannels(req, { propertyId: 'property-1' });

    expect(otaServiceMock.findAllChannels).toHaveBeenCalledWith(
      'property-1',
      req.user,
    );
  });

  it('forwards the Channex x-hmac-* headers and the raw body bytes to the service', async () => {
    const payload = {
      event: 'booking_new',
      payload: {
        booking_id: 'B-1',
        revision_id: 'rev-1',
        property_id: 'chx-1',
      },
      property_id: 'chx-1',
    };
    const rawBody = Buffer.from(JSON.stringify(payload));
    otaServiceMock.processWebhook.mockResolvedValue({ success: true });

    await controller.processWebhook({ rawBody } as any, payload, {
      'x-hmac-signature-256': 'abc, def',
      'x-hmac-timestamp': '1761350400',
      'x-hmac-keys-256': 'key-1,key-2',
    });

    expect(otaServiceMock.processWebhook).toHaveBeenCalledWith(
      payload,
      {
        signature: 'abc, def',
        timestamp: '1761350400',
        keys: 'key-1,key-2',
        legacySignature: undefined,
      },
      rawBody,
    );
  });

  it('still reads the legacy x-channex-signature / x-ota-signature headers', async () => {
    otaServiceMock.processWebhook.mockResolvedValue({ success: true });

    await controller.processWebhook(
      { rawBody: Buffer.from('{}') } as any,
      {},
      {
        'x-ota-signature': 'sha256=ota',
      },
    );
    await controller.processWebhook(
      { rawBody: Buffer.from('{}') } as any,
      {},
      {
        'x-channex-signature': 'sha256=chx',
        'x-ota-signature': 'sha256=ota',
      },
    );

    expect(
      otaServiceMock.processWebhook.mock.calls.map((call) => call[1]),
    ).toEqual([
      expect.objectContaining({
        signature: undefined,
        legacySignature: 'sha256=ota',
      }),
      expect.objectContaining({ legacySignature: 'sha256=chx' }),
    ]);
  });

  it('answers webhooks with 200 (not 201)', () => {
    expect(
      Reflect.getMetadata(
        '__httpCode__',
        OtaController.prototype.processWebhook,
      ),
    ).toBe(200);
  });
});
