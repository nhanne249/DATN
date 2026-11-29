import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { AutomationService } from './automation.service';
import { EmailTemplate } from './entities/email-template.entity';
import { AutomationFlow } from './entities/automation-flow.entity';

describe('AutomationService', () => {
  let service: AutomationService;
  const templateRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };
  const flowRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AutomationService,
        { provide: getRepositoryToken(EmailTemplate), useValue: templateRepo },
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

  it('updates and deletes a flow scoped to property', async () => {
    const flow = { id: 'flow-1', propertyId: 'prop-1', name: 'Old', isActive: true };
    flowRepo.findOne.mockResolvedValue(flow);
    flowRepo.save.mockImplementation(async (x) => x);

    const updated = await service.updateFlow('flow-1', { name: 'New', isActive: false }, 'prop-1');
    expect(flowRepo.findOne).toHaveBeenCalledWith({ where: { id: 'flow-1', propertyId: 'prop-1' } });
    expect(updated).toMatchObject({ name: 'New', isActive: false });

    await expect(service.deleteFlow('flow-1', 'prop-1')).resolves.toEqual({ success: true });
    expect(flowRepo.remove).toHaveBeenCalledWith(flow);
  });

  it('throws NotFoundException when updating/deleting missing template or flow', async () => {
    templateRepo.findOne.mockResolvedValue(null);
    flowRepo.findOne.mockResolvedValue(null);

    await expect(service.updateTemplate('missing', { name: 'X' }, 'prop-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteTemplate('missing', 'prop-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.updateFlow('missing', { name: 'X' }, 'prop-1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.deleteFlow('missing', 'prop-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});
