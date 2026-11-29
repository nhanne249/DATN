import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, FindOptionsWhere } from 'typeorm';
import { InventoryItem } from './entities/inventory-item.entity';
import {
  InventoryTransaction,
  InventoryTransactionType,
} from './entities/inventory-transaction.entity';
import {
  CreateInventoryItemDto,
  UpdateInventoryItemDto,
  CreateInventoryTransactionDto,
} from './dto/inventory.dto';

// Stock columns are decimal(12, 3)
const roundStock = (value: number) => Math.round(value * 1000) / 1000;

const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

/** Item columns PATCH may change — never the stock (only movements change it) or the property. */
const UPDATABLE_ITEM_FIELDS = [
  'name',
  'description',
  'unit',
  'category',
  'minStock',
  'unitCost',
  'isActive',
] as const satisfies ReadonlyArray<keyof UpdateInventoryItemDto>;

@Injectable()
export class InventoryService {
  constructor(
    @InjectRepository(InventoryItem)
    private readonly itemRepo: Repository<InventoryItem>,
    @InjectRepository(InventoryTransaction)
    private readonly txRepo: Repository<InventoryTransaction>,
    private readonly dataSource: DataSource,
  ) {}

  // Items
  async findAllItems(propertyId: string): Promise<InventoryItem[]> {
    return this.itemRepo.find({
      where: { propertyId },
      order: { category: 'ASC', name: 'ASC' },
    });
  }

  async findLowStockItems(propertyId: string): Promise<InventoryItem[]> {
    return this.itemRepo
      .createQueryBuilder('item')
      .where('item.propertyId = :propertyId', { propertyId })
      .andWhere('item.currentStock <= item.minStock')
      .andWhere('item.isActive = true')
      .orderBy('item.currentStock', 'ASC')
      .getMany();
  }

  async createItem(dto: CreateInventoryItemDto): Promise<InventoryItem> {
    const item = this.itemRepo.create({
      ...dto,
      unit: dto.unit ?? 'cái',
      category: dto.category ?? 'Chưa phân loại',
      minStock: dto.minStock ?? 0,
      currentStock: 0,
    });
    return this.itemRepo.save(item);
  }

  async updateItem(
    id: string,
    dto: UpdateInventoryItemDto,
    propertyId?: string,
  ): Promise<InventoryItem> {
    const item = await this.itemRepo.findOne({ where: scoped(id, propertyId) });
    if (!item) throw new NotFoundException('Inventory item not found');
    // UPDATE only the edited columns: save() would write back the whole row as loaded, undoing a
    // stock movement committed in the meantime.
    const changes: Partial<InventoryItem> = {};
    for (const key of UPDATABLE_ITEM_FIELDS) {
      if (dto[key] !== undefined) Object.assign(changes, { [key]: dto[key] });
    }
    if (Object.keys(changes).length > 0)
      await this.itemRepo.update(item.id, changes);
    const updated = await this.itemRepo.findOne({ where: { id: item.id } });
    if (!updated) throw new NotFoundException('Inventory item not found');
    return updated;
  }

  async deleteItem(id: string, propertyId?: string): Promise<void> {
    const item = await this.itemRepo.findOne({ where: scoped(id, propertyId) });
    if (!item) throw new NotFoundException('Inventory item not found');
    await this.itemRepo.remove(item);
  }

  // Transactions
  async findTransactions(
    propertyId: string,
    itemId?: string,
  ): Promise<InventoryTransaction[]> {
    const where: FindOptionsWhere<InventoryTransaction> = { propertyId };
    if (itemId) where.itemId = itemId;
    return this.txRepo.find({
      where,
      relations: ['item', 'staff'],
      order: { createdAt: 'DESC' },
    });
  }

  async createTransaction(
    dto: CreateInventoryTransactionDto,
    staffId: string,
  ): Promise<InventoryTransaction> {
    return this.dataSource.transaction(async (manager) => {
      // Row lock serialises concurrent movements on the same item
      const item = await manager.findOne(InventoryItem, {
        where: { id: dto.itemId, propertyId: dto.propertyId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!item) throw new NotFoundException('Inventory item not found');

      const quantity = Number(dto.quantity);
      const stockBefore = Number(item.currentStock) || 0;
      let stockAfter: number;

      if (dto.type === InventoryTransactionType.IN) {
        stockAfter = roundStock(stockBefore + quantity);
      } else if (dto.type === InventoryTransactionType.OUT) {
        if (stockBefore < quantity) {
          throw new BadRequestException(
            `Insufficient stock. Available: ${stockBefore} ${item.unit}`,
          );
        }
        stockAfter = roundStock(stockBefore - quantity);
      } else {
        // ADJUSTMENT — set absolute value
        stockAfter = roundStock(quantity);
      }

      await manager.update(InventoryItem, item.id, {
        currentStock: stockAfter,
        // 0 is a real cost (free / donated stock), only "not given" keeps the old one
        ...(dto.unitCost !== undefined && dto.unitCost !== null
          ? { unitCost: dto.unitCost }
          : {}),
      });

      const tx = manager.create(InventoryTransaction, {
        ...dto,
        quantity,
        staffId,
        stockBefore,
        stockAfter,
      });
      return manager.save(InventoryTransaction, tx);
    });
  }
}
