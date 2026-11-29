import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BookingStatus } from '../entities/booking.entity';

/**
 * PATCH /bookings/:id. Money fields (totalAmount, remainingAmount, paymentStatus), propertyId and
 * bookingCode are deliberately absent: totals are always derived on the server.
 */
export class UpdateBookingDto {
  @ApiPropertyOptional({
    description: 'ISO timestamp; triggers an availability re-check',
  })
  @IsOptional()
  @IsDateString()
  checkIn?: string;

  @ApiPropertyOptional({
    description:
      'ISO timestamp; earlier than planned + status CHECKED_OUT = early checkout',
  })
  @IsOptional()
  @IsDateString()
  checkOut?: string;

  @ApiPropertyOptional({ enum: BookingStatus })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  @ApiPropertyOptional({
    description: 'Assign / reassign a room of the same property',
  })
  @IsOptional()
  @IsUUID()
  roomId?: string;

  @ApiPropertyOptional({
    description: 'Which booking room to reassign when the booking has several',
  })
  @IsOptional()
  @IsUUID()
  bookingRoomId?: string;

  @ApiPropertyOptional({
    description:
      'With roomId: add the room to the booking instead of replacing one (fills an unassigned room first)',
  })
  @IsOptional()
  @IsBoolean()
  addRoom?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  adults?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  children?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  infants?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  guestId?: string;
}

export class CancelBookingDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}
