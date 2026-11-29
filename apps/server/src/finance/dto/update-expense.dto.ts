import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import { IsNumber, IsOptional, Max, Min } from 'class-validator';
import { CreateExpenseDto, MAX_EXPENSE_AMOUNT } from './create-expense.dto';

export class UpdateExpenseDto extends PartialType(
  OmitType(CreateExpenseDto, ['amount'] as const),
) {
  // New expenses need a positive amount; edits also accept 0 so rows saved before that rule
  // (the edit form always resends the amount) stay editable.
  @ApiProperty({ required: false, minimum: 0, maximum: MAX_EXPENSE_AMOUNT })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(MAX_EXPENSE_AMOUNT)
  amount?: number;
}
