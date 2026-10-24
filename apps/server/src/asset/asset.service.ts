import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
    const schema = await this.schemaRepo.findOne({ where: scoped(id, propertyId) });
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
    const where: any = {};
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

  async createRoomAsset(dto: CreateRoomAssetDto): Promise<RoomAsset> {
    const asset = this.roomAssetRepo.create(dto);
    return this.roomAssetRepo.save(asset);
  }

  async updateRoomAsset(
    id: string,
    dto: UpdateRoomAssetDto,
    propertyId?: string,
  ): Promise<RoomAsset> {
    const asset = await this.findOneRoomAsset(id, propertyId);
    Object.assign(asset, dto);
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
    // Remove existing assets for this room
    await this.roomAssetRepo.delete({ roomId });

    // Insert new assets
    const created = assets.map((dto) =>
      this.roomAssetRepo.create({ ...dto, roomId, propertyId }),
    );
    return this.roomAssetRepo.save(created);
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
