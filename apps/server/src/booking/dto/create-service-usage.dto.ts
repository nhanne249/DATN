import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

export class CreateServiceUsageDto {
  @ApiPropertyOptional({
    description: 'Existing service of the booking property',
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @ApiProperty({
    description:
      'Required unless serviceId is given; unknown names create a service',
  })
  @ValidateIf((dto: CreateServiceUsageDto) => !dto.serviceId)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  serviceName?: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity: number;

  @ApiProperty({
    description:
      'Unit price; defaults to the service price when serviceId is given',
  })
  @ValidateIf(
    (dto: CreateServiceUsageDto) =>
      !dto.serviceId || dto.priceAtBooking !== undefined,
  )
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceAtBooking?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

export class UpdateServiceUsageDto {
  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  quantity?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
