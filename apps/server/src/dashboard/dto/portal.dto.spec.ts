import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  ApplyDynamicPricingDto,
  UpdateAccountProfileDto,
  UpdateEInvoiceDto,
  UpdateRecurringExpenseDto,
} from './portal.dto';
import { CreateInventoryTransactionDto } from '../../inventory/dto/inventory.dto';
import { InventoryTransactionType } from '../../inventory/entities/inventory-transaction.entity';

const errorsOf = async <T extends object>(cls: new () => T, plain: object) =>
  (await validate(plainToInstance(cls, plain))).map((error) => error.property);

describe('request DTO validation', () => {
  const propertyId = '0d4f6c1e-8a43-4c1b-9f1e-2a3b4c5d6e7f';
  const roomTypeId = '6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

  it('applyDynamicPricing requires an adjustment between -90 and 500', async () => {
    expect(await errorsOf(ApplyDynamicPricingDto, { propertyId, roomTypeId })).toContain(
      'adjustmentPercent',
    );
    expect(
      await errorsOf(ApplyDynamicPricingDto, { propertyId, roomTypeId, adjustmentPercent: 501 }),
    ).toContain('adjustmentPercent');
    expect(
      await errorsOf(ApplyDynamicPricingDto, { propertyId, roomTypeId, adjustmentPercent: -10 }),
    ).toEqual([]);
  });

  it('account profile accepts empty strings (clear) but rejects malformed values', async () => {
    expect(await errorsOf(UpdateAccountProfileDto, { name: 'An', email: '', phone: '' })).toEqual([]);
    expect(
      await errorsOf(UpdateAccountProfileDto, { email: 'not-an-email', phone: '12' }),
    ).toEqual(['phone', 'email']);
  });

  it('inventory quantity must be > 0, except an ADJUSTMENT down to 0', async () => {
    const base = { propertyId, itemId: 'item-1' };
    expect(
      await errorsOf(CreateInventoryTransactionDto, {
        ...base,
        type: InventoryTransactionType.IN,
        quantity: 0,
      }),
    ).toContain('quantity');
    expect(
      await errorsOf(CreateInventoryTransactionDto, {
        ...base,
        type: InventoryTransactionType.OUT,
        quantity: -1,
      }),
    ).toContain('quantity');
    expect(
      await errorsOf(CreateInventoryTransactionDto, {
        ...base,
        type: InventoryTransactionType.ADJUSTMENT,
        quantity: 0,
      }),
    ).toEqual([]);
  });

  it('validates UpdateRecurringExpenseDto and UpdateEInvoiceDto', async () => {
    expect(
      await errorsOf(UpdateRecurringExpenseDto, {
        propertyId,
        isActive: false,
        amount: 100000,
        interval: 'monthly',
      }),
    ).toEqual([]);
    expect(
      await errorsOf(UpdateRecurringExpenseDto, {
        propertyId,
        amount: -5,
        interval: 'hourly',
      }),
    ).toEqual(['amount', 'interval']);

    expect(
      await errorsOf(UpdateEInvoiceDto, {
        propertyId,
        status: 'Issued',
      }),
    ).toEqual([]);
    expect(
      await errorsOf(UpdateEInvoiceDto, {
        propertyId,
        status: 'InvalidStatus',
      }),
    ).toContain('status');
  });
});
