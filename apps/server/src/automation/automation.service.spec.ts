import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AutomationService } from './automation.service';
import { EmailTemplate } from './entities/email-template.entity';
import { AutomationFlow } from './entities/automation-flow.entity';

describe('AutomationService', () => {
  let service: AutomationService;
  const flowRepo = { find: jest.fn() };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutomationService,
        { provide: getRepositoryToken(EmailTemplate), useValue: { find: jest.fn() } },
        { provide: getRepositoryToken(AutomationFlow), useValue: flowRepo },
      ],
    }).compile();

    service = module.get<AutomationService>(AutomationService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('lists flows of the given property only', async () => {
    flowRepo.find.mockResolvedValue([]);
    await service.findAllFlows('prop-1');
    expect(flowRepo.find).toHaveBeenCalledWith({ where: { propertyId: 'prop-1' } });
  });
});
