import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { WebsiteService } from './website.service';
import { WebsiteConfig } from './entities/website-config.entity';

describe('WebsiteService', () => {
  let service: WebsiteService;
  const configRepo = {
    findOne: jest.fn(),
    create: jest.fn((value: unknown) => value),
    save: jest.fn((value: unknown) => Promise.resolve(value)),
    update: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebsiteService,
        { provide: getRepositoryToken(WebsiteConfig), useValue: configRepo },
      ],
    }).compile();

    service = module.get<WebsiteService>(WebsiteService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a default config the first time a property asks for it', async () => {
    configRepo.findOne.mockResolvedValue(null);

    const config = await service.getConfig('property-1');

    expect(configRepo.save).toHaveBeenCalledTimes(1);
    expect(config).toMatchObject({
      propertyId: 'property-1',
      theme: 'default',
    });
  });

  it('returns the stored config when it exists', async () => {
    configRepo.findOne.mockResolvedValue({
      id: 'cfg-1',
      propertyId: 'property-1',
    });

    await expect(service.getConfig('property-1')).resolves.toEqual({
      id: 'cfg-1',
      propertyId: 'property-1',
    });
    expect(configRepo.save).not.toHaveBeenCalled();
  });
});
