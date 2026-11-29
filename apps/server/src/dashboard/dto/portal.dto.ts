import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const MAX_AMOUNT = 9_999_999_999;

export class PropertyScopedDto {
  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class CreateCalendarShareDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  scope: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  audience: string;

  @ApiProperty()
  @IsDateString()
  expiresAt: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  url?: string;
}

export class CreateChannelRestrictionDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  rule: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  channel: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  scope: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  value: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  status?: string;
}

export class UpdateChannelRestrictionDto extends PropertyScopedDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  rule?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  channel?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  scope?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  value?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  status?: string;
}

export class BulkApplyRestrictionsDto extends PropertyScopedDto {
  @ApiPropertyOptional({ type: [String], description: 'Empty = all active restrictions' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ids?: string[];

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  status: string;
}

export class AssignChannelMessageDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  assignee: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

export class CreateResponseTemplateDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(10000)
  content: string;
}

export class UpsertAllocationRuleDto extends PropertyScopedDto {
  @ApiProperty()
  @IsUUID()
  roomTypeId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  allocation: string;
}

export const PRICING_PERCENT_MIN = -90;
export const PRICING_PERCENT_MAX = 500;

export class SimulateDynamicPricingDto extends PropertyScopedDto {
  @ApiPropertyOptional({ minimum: PRICING_PERCENT_MIN, maximum: PRICING_PERCENT_MAX })
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(PRICING_PERCENT_MIN)
  @Max(PRICING_PERCENT_MAX)
  percent?: number;
}

export class ApplyDynamicPricingDto extends PropertyScopedDto {
  @ApiProperty()
  @IsUUID()
  roomTypeId: string;

  @ApiProperty({ minimum: PRICING_PERCENT_MIN, maximum: PRICING_PERCENT_MAX })
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(PRICING_PERCENT_MIN)
  @Max(PRICING_PERCENT_MAX)
  adjustmentPercent: number;
}

export class ResyncChannelsDto extends PropertyScopedDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  channelId?: string;
}

export class ConnectChannelDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({ example: 'channex' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  type: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  credentials?: Record<string, unknown>;
}

export class CreateRecurringExpenseDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title: string;

  @ApiProperty()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(MAX_AMOUNT)
  amount: number;

  @ApiProperty({ enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] })
  @IsIn(['daily', 'weekly', 'monthly', 'quarterly', 'yearly'])
  interval: string;

  @ApiProperty({ example: '2026-11-01' })
  @IsDateString()
  nextDueDate: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;
}

export class UpdateRecurringExpenseDto extends PropertyScopedDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(MAX_AMOUNT)
  amount?: number;

  @ApiPropertyOptional({ enum: ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] })
  @IsOptional()
  @IsIn(['daily', 'weekly', 'monthly', 'quarterly', 'yearly'])
  interval?: string;

  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @IsDateString()
  nextDueDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateEInvoiceDto extends PropertyScopedDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  customerName: string;

  @ApiProperty()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(MAX_AMOUNT)
  total: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  bookingCode?: string;
}

export class UpdateEInvoiceDto extends PropertyScopedDto {
  @ApiPropertyOptional({ enum: ['Pending sign', 'Issued', 'Rejected'] })
  @IsOptional()
  @IsIn(['Pending sign', 'Issued', 'Rejected'])
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  customerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(MAX_AMOUNT)
  total?: number;
}

export class UpdateAccountProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(2, 100)
  name?: string;

  @ApiPropertyOptional({ description: 'Empty string clears the phone number' })
  @IsOptional()
  @ValidateIf((dto: UpdateAccountProfileDto) => dto.phone !== '')
  @Matches(/^\+?\d{8,15}$/, { message: 'phone must be a valid phone number' })
  phone?: string;

  @ApiPropertyOptional({ description: 'Empty string clears the email' })
  @IsOptional()
  @ValidateIf((dto: UpdateAccountProfileDto) => dto.email !== '')
  @IsEmail()
  @MaxLength(255)
  email?: string;
}

export class UpdateAccountPasswordDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  currentPassword: string;

  @ApiProperty({ description: 'Ít nhất 8 ký tự, gồm chữ cái, số và ký tự đặc biệt' })
  @IsString()
  @Matches(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9])\S{8,}$/, {
    message: 'Mật khẩu cần ít nhất 8 ký tự, gồm chữ cái, số và ít nhất 1 ký tự đặc biệt',
  })
  newPassword: string;
}

export class TrackHelpSearchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  query: string;
}

export class TrackGuideOpenDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  propertyId?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  topic: string;
}
