import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  IsOptional,
  IsIn,
  IsDateString,
  IsNumber,
  IsInt,
  IsArray,
  IsUUID,
  ArrayMaxSize,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { BookingStatus } from '../entities/booking.entity';

export const CREATABLE_BOOKING_STATUSES = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.CHECKED_IN,
];

export class BookingRoomDto {
  @ApiProperty()
  @IsUUID()
  roomId: string;

  @ApiProperty({ description: 'Nightly price' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  priceAtBooking: number;
}

export class CreateBookingDto {
  @ApiProperty({ required: false, description: 'Generated when omitted' })
  @IsString()
  @IsOptional()
  @MaxLength(50)
  bookingCode?: string;

  @ApiProperty()
  @IsDateString()
  checkIn: string;

  @ApiProperty()
  @IsDateString()
  checkOut: string;

  @ApiProperty({
    enum: CREATABLE_BOOKING_STATUSES,
    default: BookingStatus.CONFIRMED,
  })
  @IsIn(CREATABLE_BOOKING_STATUSES)
  @IsOptional()
  status?: BookingStatus;

  @ApiProperty({ default: 1 })
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  adults?: number;

  @ApiProperty({ default: 0 })
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  children?: number;

  @ApiProperty({ default: 0 })
  @IsInt()
  @Min(0)
  @Max(100)
  @IsOptional()
  infants?: number;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  notes?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  @MaxLength(100)
  source?: string;

  @ApiProperty()
  @IsUUID()
  guestId: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;

  @ApiProperty({ type: [BookingRoomDto], required: false })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => BookingRoomDto)
  rooms?: BookingRoomDto[];
}
