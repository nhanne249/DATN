import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaymentMethod } from '../entities/payment.entity';

/** Accepted `paymentMethod` values (case-insensitive) → stored PaymentMethod. */
export const PAYMENT_METHOD_ALIASES: Record<string, PaymentMethod> = {
  CASH: PaymentMethod.CASH,
  TRANSFER: PaymentMethod.TRANSFER,
  BANK_TRANSFER: PaymentMethod.TRANSFER,
  CARD: PaymentMethod.CREDIT_CARD,
  CREDIT_CARD: PaymentMethod.CREDIT_CARD,
  MOMO: PaymentMethod.MOMO,
  VN_PAY: PaymentMethod.VN_PAY,
  VNPAY: PaymentMethod.VN_PAY,
  OTHER: PaymentMethod.OTHER,
};

export class CreatePaymentDto {
  @ApiProperty({
    description: 'Must be > 0 and ≤ the booking remaining balance',
  })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @ApiProperty({ enum: Object.keys(PAYMENT_METHOD_ALIASES), example: 'CASH' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsIn(Object.keys(PAYMENT_METHOD_ALIASES), {
    message: `paymentMethod must be one of: ${Object.keys(PAYMENT_METHOD_ALIASES).join(', ')}`,
  })
  paymentMethod: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  reference?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
