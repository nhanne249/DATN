import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsNumber,
  IsOptional,
  IsBoolean,
  IsEnum,
  Max,
  Min,
  ValidateBy,
  ValidationArguments,
} from 'class-validator';
import { InventoryTransactionType } from '../entities/inventory-transaction.entity';

// decimal(12, 3) stock columns
const MAX_QUANTITY = 999_999_999;

/** IN / OUT need a quantity > 0; ADJUSTMENT sets the absolute stock, so 0 is allowed. */
const IsTransactionQuantity = () =>
  ValidateBy({
    name: 'isTransactionQuantity',
    validator: {
      validate: (value: unknown, args?: ValidationArguments) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) return false;
        const { type } = (args?.object ?? {}) as { type?: InventoryTransactionType };
        return type === InventoryTransactionType.ADJUSTMENT ? value >= 0 : value > 0;
      },
      defaultMessage: () =>
        'quantity must be greater than 0 (0 is only allowed for ADJUSTMENT)',
    },
  });

export class CreateInventoryItemDto {
  @ApiProperty()
  @IsString()
  propertyId: string;

  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  minStock?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;
}

export class UpdateInventoryItemDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  unit?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  category?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  minStock?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateInventoryTransactionDto {
  @ApiProperty()
  @IsString()
  propertyId: string;

  @ApiProperty()
  @IsString()
  itemId: string;

  @ApiProperty({ enum: InventoryTransactionType })
  @IsEnum(InventoryTransactionType)
  type: InventoryTransactionType;

  @ApiProperty({ description: '> 0 for IN/OUT; new absolute stock (>= 0) for ADJUSTMENT' })
  @IsNumber({ maxDecimalPlaces: 3 })
  @IsTransactionQuantity()
  @Max(MAX_QUANTITY)
  quantity: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitCost?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  referenceId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  note?: string;
}
