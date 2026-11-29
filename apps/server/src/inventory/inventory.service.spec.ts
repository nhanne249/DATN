import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InventoryService } from './inventory.service';
import { InventoryItem } from './entities/inventory-item.entity';
import { InventoryTransactionType } from './entities/inventory-transaction.entity';

describe('InventoryService', () => {
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
    create: jest.fn((_entity: unknown, value: unknown) => value),
    save: jest.fn(async (_entity: unknown, value: unknown) => value),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => unknown) =>
      work(manager),
    ),
  };
  const itemRepo = {
    findOne: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const service = new InventoryService(
    itemRepo as any,
    {} as any,
    dataSource as any,
  );

  beforeEach(() => jest.clearAllMocks());

  it('looks the item up inside the caller property and adds stock numerically', async () => {
    // A decimal that still arrives as a string must not be concatenated
    manager.findOne.mockResolvedValue({
      id: 'item-1',
      currentStock: '5.5',
      unit: 'kg',
    });

    const tx: any = await service.createTransaction(
      {
        propertyId: 'prop-1',
        itemId: 'item-1',
        type: InventoryTransactionType.IN,
        quantity: 2,
      },
      'staff-1',
    );

    expect(manager.findOne).toHaveBeenCalledWith(
      InventoryItem,
      expect.objectContaining({
        where: { id: 'item-1', propertyId: 'prop-1' },
      }),
    );
    expect(manager.update).toHaveBeenCalledWith(InventoryItem, 'item-1', {
      currentStock: 7.5,
    });
    expect(tx).toMatchObject({
      stockBefore: 5.5,
      stockAfter: 7.5,
      staffId: 'staff-1',
    });
  });

  it('rejects items of another property and overdrawn stock', async () => {
    manager.findOne.mockResolvedValueOnce(null);
    await expect(
      service.createTransaction(
        {
          propertyId: 'prop-1',
          itemId: 'foreign',
          type: InventoryTransactionType.OUT,
          quantity: 1,
        },
        'staff-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    manager.findOne.mockResolvedValueOnce({
      id: 'item-1',
      currentStock: 1,
      unit: 'pcs',
    });
    await expect(
      service.createTransaction(
        {
          propertyId: 'prop-1',
          itemId: 'item-1',
          type: InventoryTransactionType.OUT,
          quantity: 2,
        },
        'staff-1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('scopes item updates by property', async () => {
    itemRepo.findOne.mockResolvedValue(null);
    await expect(
      service.updateItem('item-1', { name: 'x' }, 'prop-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(itemRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'item-1', propertyId: 'prop-1' },
    });
  });

  it('updates only the edited columns, never the stock', async () => {
    itemRepo.findOne
      .mockResolvedValueOnce({
        id: 'item-1',
        propertyId: 'prop-1',
        currentStock: 10,
      })
      .mockResolvedValueOnce({ id: 'item-1', name: 'Towel', currentStock: 5 });

    const updated = await service.updateItem(
      'item-1',
      { name: 'Towel', currentStock: 999, propertyId: 'prop-2' } as any,
      'prop-1',
    );

    expect(itemRepo.update).toHaveBeenCalledWith('item-1', { name: 'Towel' });
    expect(itemRepo.save).not.toHaveBeenCalled();
    expect(updated).toMatchObject({ currentStock: 5 });
  });

  it('records a unit cost of 0 on a stock-in', async () => {
    manager.findOne.mockResolvedValue({
      id: 'item-1',
      currentStock: 1,
      unit: 'pcs',
    });
    await service.createTransaction(
      {
        propertyId: 'prop-1',
        itemId: 'item-1',
        type: InventoryTransactionType.IN,
        quantity: 2,
        unitCost: 0,
      },
      'staff-1',
    );
    expect(manager.update).toHaveBeenCalledWith(InventoryItem, 'item-1', {
      currentStock: 3,
      unitCost: 0,
    });
  });
});
