import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, Matches } from 'class-validator';

const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Explicit allowlist of the settings a property member may change. */
export class UpdatePropertySettingsDto {
  @ApiPropertyOptional({ example: '14:00' })
  @IsOptional()
  @IsString()
  @Matches(TIME_OF_DAY, { message: 'checkInTime phải có dạng HH:mm' })
  checkInTime?: string;

  @ApiPropertyOptional({ example: '12:00' })
  @IsOptional()
  @IsString()
  @Matches(TIME_OF_DAY, { message: 'checkOutTime phải có dạng HH:mm' })
  checkOutTime?: string;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  allowHourlyBooking?: boolean;

  @ApiPropertyOptional({ example: false })
  @IsOptional()
  @IsBoolean()
  requirePaymentBeforeCheckOut?: boolean;

  @ApiPropertyOptional({ enum: ['status', 'source'] })
  @IsOptional()
  @IsIn(['status', 'source'])
  calendarEventColor?: string;

  @ApiPropertyOptional({ enum: ['day', 'week', 'month'] })
  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  defaultCalendarView?: string;
}
