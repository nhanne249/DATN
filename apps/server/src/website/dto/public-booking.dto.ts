import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreatePublicBookingDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  guestName: string;

  @Transform(trim)
  @IsString()
  @MaxLength(20)
  @Matches(/^\+?[0-9][0-9 .\-()]{7,19}$/, {
    message: 'guestPhone must be a valid phone number',
  })
  guestPhone: string;

  @Transform(trim)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  guestEmail?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;

  @IsUUID()
  roomTypeId: string;

  /** yyyy-MM-dd (Vietnam calendar date) */
  @IsDateString()
  checkIn: string;

  /** yyyy-MM-dd (Vietnam calendar date) */
  @IsDateString()
  checkOut: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  adults?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  children?: number;
}
