import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsNumber,
  IsDateString,
  IsBoolean,
  IsUUID,
  Max,
  Min,
} from 'class-validator';

/** expenses.amount is decimal(12,2): larger values overflow the column (500). */
export const MAX_EXPENSE_AMOUNT = 9_999_999_999;

export class CreateExpenseDto {
  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  code?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  title?: string;

  @ApiProperty()
  @IsString()
  category: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  description?: string;

  @ApiProperty({ minimum: 0.01, maximum: MAX_EXPENSE_AMOUNT })
  @IsNumber()
  @Min(0.01)
  @Max(MAX_EXPENSE_AMOUNT)
  amount: number;

  @ApiProperty()
  @IsDateString()
  @IsOptional()
  date?: Date;

  @ApiProperty({ default: false })
  @IsBoolean()
  @IsOptional()
  isRecurring?: boolean;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  recurringInterval?: string;

  @ApiProperty({ required: false })
  @IsDateString()
  @IsOptional()
  recurringEndDate?: Date;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}
