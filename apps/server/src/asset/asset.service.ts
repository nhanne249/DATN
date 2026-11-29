import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, FindOptionsWhere, In, Repository } from 'typeorm';
import { AssetSchema } from './entities/asset-schema.entity';
import { RoomAsset } from './entities/room-asset.entity';
import { CreateAssetSchemaDto } from './dto/create-asset-schema.dto';
import { UpdateAssetSchemaDto } from './dto/update-asset-schema.dto';
import { CreateRoomAssetDto } from './dto/create-room-asset.dto';
import { UpdateRoomAssetDto } from './dto/update-room-asset.dto';

const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

@Injectable()
export class AssetService {
  constructor(
    @InjectRepository(AssetSchema)
    private readonly schemaRepo: Repository<AssetSchema>,
    @InjectRepository(RoomAsset)
    private readonly roomAssetRepo: Repository<RoomAsset>,
  ) {}

  // ── Asset Schemas ─────────────────────────────────────────────────────────

  async findAllSchemas(propertyId: string): Promise<AssetSchema[]> {
    return this.schemaRepo.find({
      where: { propertyId },
      order: { createdAt: 'DESC' },
    });
  }

  async findOneSchema(id: string, propertyId?: string): Promise<AssetSchema> {
    const schema = await this.schemaRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!schema) throw new NotFoundException('Asset schema not found');
    return schema;
  }

  async createSchema(dto: CreateAssetSchemaDto): Promise<AssetSchema> {
    const schema = this.schemaRepo.create(dto);
    return this.schemaRepo.save(schema);
  }

  async updateSchema(
    id: string,
    dto: UpdateAssetSchemaDto,
    propertyId?: string,
  ): Promise<AssetSchema> {
    const schema = await this.findOneSchema(id, propertyId);
    Object.assign(schema, dto);
    return this.schemaRepo.save(schema);
  }

  async removeSchema(id: string, propertyId?: string): Promise<void> {
    const schema = await this.findOneSchema(id, propertyId);
    await this.schemaRepo.remove(schema);
  }

  // ── Room Assets ───────────────────────────────────────────────────────────

  async findRoomAssets(
    roomId?: string,
    propertyId?: string,
  ): Promise<RoomAsset[]> {
    const where: FindOptionsWhere<RoomAsset> = {};
    if (roomId) where.roomId = roomId;
    if (propertyId) where.propertyId = propertyId;

    return this.roomAssetRepo.find({
      where,
      relations: ['schema'],
      order: { createdAt: 'ASC' },
    });
  }

  async findOneRoomAsset(id: string, propertyId?: string): Promise<RoomAsset> {
    const asset = await this.roomAssetRepo.findOne({
      where: scoped(id, propertyId),
      relations: ['schema'],
    });
    if (!asset) throw new NotFoundException('Room asset not found');
    return asset;
  }

  /** Every schema id must be one of `propertyId`'s schemas (no borrowing another hotel's). */
  private async assertSchemasInProperty(
    manager: EntityManager,
    schemaIds: string[],
    propertyId: string,
  ): Promise<void> {
    const unique = [...new Set(schemaIds)];
    if (unique.length === 0) return;
    const found = await manager.count(AssetSchema, {
      where: { id: In(unique), propertyId },
    });
    if (found !== unique.length) {
      throw new BadRequestException('Asset schema not found in this property');
    }
  }

  async createRoomAsset(dto: CreateRoomAssetDto): Promise<RoomAsset> {
    await this.assertSchemasInProperty(
      this.roomAssetRepo.manager,
      [dto.schemaId],
      dto.propertyId,
    );
    const asset = this.roomAssetRepo.create(dto);
    return this.roomAssetRepo.save(asset);
  }

  async updateRoomAsset(
    id: string,
    dto: UpdateRoomAssetDto,
    propertyId?: string,
  ): Promise<RoomAsset> {
    const asset = await this.findOneRoomAsset(id, propertyId);
    if (dto.schemaId !== undefined || dto.propertyId !== undefined) {
      await this.assertSchemasInProperty(
        this.roomAssetRepo.manager,
        [dto.schemaId ?? asset.schemaId],
        dto.propertyId ?? asset.propertyId,
      );
    }
    Object.assign(asset, dto);
    // The loaded relation would win over a schemaId change on save()
    if (dto.schemaId !== undefined) delete (asset as Partial<RoomAsset>).schema;
    return this.roomAssetRepo.save(asset);
  }

  async removeRoomAsset(id: string, propertyId?: string): Promise<void> {
    const asset = await this.findOneRoomAsset(id, propertyId);
    await this.roomAssetRepo.remove(asset);
  }

  async bulkUpsertRoomAssets(
    roomId: string,
    propertyId: string,
    assets: CreateRoomAssetDto[],
  ): Promise<RoomAsset[]> {
    // Validate first and replace atomically: a bad schema id must not leave the room with no assets
    return this.roomAssetRepo.manager.transaction(async (manager) => {
      await this.assertSchemasInProperty(
        manager,
        assets.map((dto) => dto.schemaId),
        propertyId,
      );
      await manager.delete(RoomAsset, { roomId, propertyId });
      const created = assets.map((dto) =>
        manager.create(RoomAsset, { ...dto, roomId, propertyId }),
      );
      return manager.save(RoomAsset, created);
    });
  }

  // ── Public: get assets grouped by room type ───────────────────────────────

  async getAssetsForRooms(
    roomIds: string[],
  ): Promise<Record<string, RoomAsset[]>> {
    if (roomIds.length === 0) return {};

    const assets = await this.roomAssetRepo.find({
      where: roomIds.map((roomId) => ({ roomId })),
      relations: ['schema'],
      order: { createdAt: 'ASC' },
    });

    const grouped: Record<string, RoomAsset[]> = {};
    for (const asset of assets) {
      if (!grouped[asset.roomId]) grouped[asset.roomId] = [];
      grouped[asset.roomId].push(asset);
    }
    return grouped;
  }
}
