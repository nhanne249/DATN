import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import {
  IsString,
  IsBoolean,
  IsOptional,
  IsUUID,
  IsHexColor,
  IsNotEmpty,
  MaxLength,
} from 'class-validator';

export class CreatePaymentMethodDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdatePaymentMethodDto extends PartialType(
  OmitType(CreatePaymentMethodDto, ['propertyId'] as const),
) {}

export class CreateBankAccountDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  bankName: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  accountNumber: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  accountName: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  branch?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdateBankAccountDto extends PartialType(
  OmitType(CreateBankAccountDto, ['propertyId'] as const),
) {}

export class CreateLabelDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: '#3B82F6' })
  @IsOptional()
  @IsHexColor()
  color?: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdateLabelDto extends PartialType(
  OmitType(CreateLabelDto, ['propertyId'] as const),
) {}

export class CreatePrintTemplateDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  type: string;

  @ApiProperty()
  @IsString()
  content: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdatePrintTemplateDto extends PartialType(
  OmitType(CreatePrintTemplateDto, ['propertyId'] as const),
) {}

export class CreateCategoryDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: 'guest', example: 'expense' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  type?: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdateCategoryDto extends PartialType(
  OmitType(CreateCategoryDto, ['propertyId'] as const),
) {}

export class CreateBookingSourceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiPropertyOptional({ default: 'direct', example: 'ota' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  type?: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class UpdateBookingSourceDto extends PartialType(
  OmitType(CreateBookingSourceDto, ['propertyId'] as const),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
