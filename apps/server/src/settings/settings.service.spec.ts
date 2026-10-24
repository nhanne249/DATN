import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { SettingsService } from './settings.service';
import { PaymentMethod } from './entities/payment-method.entity';
import { BankAccount } from './entities/bank-account.entity';
import { BookingSource } from './entities/booking-source.entity';
import { Label } from './entities/label.entity';
import { Category } from './entities/category.entity';
import { PrintTemplate } from './entities/print-template.entity';

const repoMock = () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn((value: unknown) => value),
  save: jest.fn(async (value: unknown) => value),
  remove: jest.fn(),
  update: jest.fn(),
});

describe('SettingsService', () => {
  let service: SettingsService;
  let labelRepo: ReturnType<typeof repoMock>;

  beforeEach(async () => {
    labelRepo = repoMock();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SettingsService,
        { provide: getRepositoryToken(PaymentMethod), useValue: repoMock() },
        { provide: getRepositoryToken(BankAccount), useValue: repoMock() },
        { provide: getRepositoryToken(BookingSource), useValue: repoMock() },
        { provide: getRepositoryToken(Label), useValue: labelRepo },
        { provide: getRepositoryToken(Category), useValue: repoMock() },
        { provide: getRepositoryToken(PrintTemplate), useValue: repoMock() },
      ],
    }).compile();

    service = module.get<SettingsService>(SettingsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('does not touch a record of another property', async () => {
    labelRepo.findOne.mockResolvedValue(null);

    await expect(
      service.updateLabel('label-1', { name: 'VIP' }, 'prop-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(labelRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'label-1', propertyId: 'prop-1' },
    });
    expect(labelRepo.save).not.toHaveBeenCalled();
  });
});
