import { BadRequestException } from '@nestjs/common';
import { In } from 'typeorm';
import { AssetService } from './asset.service';
import { AssetSchema } from './entities/asset-schema.entity';
import { RoomAsset } from './entities/room-asset.entity';

describe('AssetService', () => {
  const manager = {
    count: jest.fn(),
    delete: jest.fn(),
    create: jest.fn((_entity: unknown, value: object) => ({ ...value })),
    save: jest.fn((_entity: unknown, value: unknown) => Promise.resolve(value)),
    transaction: jest.fn(),
  };
  manager.transaction.mockImplementation(
    (work: (m: typeof manager) => unknown) => Promise.resolve(work(manager)),
  );
  const roomAssetRepo = {
    manager,
    create: jest.fn((value: object) => ({ ...value })),
    save: jest.fn((value: unknown) => Promise.resolve(value)),
    findOne: jest.fn(),
  };
  const service = new AssetService({} as any, roomAssetRepo as any);

  const asset = (schemaId: string) => ({
    propertyId: 'prop-1',
    roomId: 'room-1',
    schemaId,
    name: 'TV',
  });

  beforeEach(() => jest.clearAllMocks());

  it("refuses a room asset built on another property's schema", async () => {
    manager.count.mockResolvedValue(0);
    await expect(
      service.createRoomAsset(asset('schema-of-b')),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(manager.count).toHaveBeenCalledWith(AssetSchema, {
      where: { id: In(['schema-of-b']), propertyId: 'prop-1' },
    });
    expect(roomAssetRepo.save).not.toHaveBeenCalled();
  });

  it('validates the schemas before wiping the room in a bulk replace', async () => {
    manager.count.mockResolvedValue(1); // only one of the two distinct schemas is ours
    await expect(
      service.bulkUpsertRoomAssets('room-1', 'prop-1', [
        asset('s1'),
        asset('s1'),
        asset('s2'),
      ]),
    ).rejects.toThrow('Asset schema not found in this property');
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('replaces the room assets inside one transaction', async () => {
    manager.count.mockResolvedValue(1);
    await service.bulkUpsertRoomAssets('room-1', 'prop-1', [asset('s1')]);
    expect(manager.transaction).toHaveBeenCalledTimes(1);
    expect(manager.delete).toHaveBeenCalledWith(RoomAsset, {
      roomId: 'room-1',
      propertyId: 'prop-1',
    });
    expect(manager.save).toHaveBeenCalledWith(RoomAsset, [
      expect.objectContaining({ schemaId: 's1', roomId: 'room-1' }),
    ]);
  });

  it('re-checks the schema when an asset switches schema', async () => {
    roomAssetRepo.findOne.mockResolvedValue({
      id: 'a1',
      propertyId: 'prop-1',
      schemaId: 's1',
      schema: { id: 's1' },
    });
    manager.count.mockResolvedValue(1);
    await service.updateRoomAsset('a1', { schemaId: 's2' }, 'prop-1');
    expect(manager.count).toHaveBeenCalledWith(AssetSchema, {
      where: { id: In(['s2']), propertyId: 'prop-1' },
    });
    const saved = roomAssetRepo.save.mock.calls[0][0] as Partial<RoomAsset>;
    expect(saved.schemaId).toBe('s2');
    expect(saved.schema).toBeUndefined();
  });
});
