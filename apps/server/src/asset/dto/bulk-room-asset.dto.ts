import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, IsArray, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { CreateRoomAssetDto } from './create-room-asset.dto';

export class BulkRoomAssetDto {
  @ApiProperty()
  @IsUUID()
  roomId: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;

  @ApiProperty({ type: [CreateRoomAssetDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRoomAssetDto)
  assets: CreateRoomAssetDto[];
}
