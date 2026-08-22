import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsBoolean,
  IsArray,
  ValidateNested,
  IsEnum,
  IsNotEmpty,
} from 'class-validator';
import { Type } from 'class-transformer';

export class AssetAttributeDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  key: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  label: string;

  @ApiProperty({ enum: ['text', 'number', 'textarea', 'select'] })
  @IsEnum(['text', 'number', 'textarea', 'select'])
  type: 'text' | 'number' | 'textarea' | 'select';

  @ApiProperty()
  @IsBoolean()
  required: boolean;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  suggestions: string[];
}

export class CreateAssetSchemaDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  propertyId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiPropertyOptional()
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ type: [AssetAttributeDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AssetAttributeDto)
  attributes: AssetAttributeDto[];

  @ApiPropertyOptional()
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
