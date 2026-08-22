import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AssetSchema } from './entities/asset-schema.entity';
import { RoomAsset } from './entities/room-asset.entity';
import { AssetService } from './asset.service';
import { AssetController, RoomAssetController } from './asset.controller';
import { AuditLogModule } from '../audit-log/audit-log.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([AssetSchema, RoomAsset]),
    AuditLogModule,
  ],
  controllers: [AssetController, RoomAssetController],
  providers: [AssetService],
  exports: [AssetService],
})
export class AssetModule {}
