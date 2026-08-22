import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsArray,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CreateRoomAssetDto } from './create-room-asset.dto';

export class BulkRoomAssetDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  roomId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  propertyId: string;

  @ApiProperty({ type: [CreateRoomAssetDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateRoomAssetDto)
  assets: CreateRoomAssetDto[];
}
