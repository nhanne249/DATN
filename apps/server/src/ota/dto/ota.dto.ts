import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsBoolean,
  IsOptional,
  IsObject,
  IsUUID,
  Matches,
} from 'class-validator';

export class CreateOtaChannelDto {
  @ApiProperty({ example: 'Channex' })
  @IsString()
  name: string;

  @ApiProperty({ example: 'channex' })
  @IsString()
  type: string;

  @ApiPropertyOptional({
    example: { apiKey: '...', channexPropertyId: '...', sandbox: true },
  })
  @IsOptional()
  @IsObject()
  credentials?: Record<string, unknown>;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  propertyId: string;
}

export class GetOtaChannelsQueryDto {
  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  propertyId: string;
}

export class UpdateOtaChannelDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  credentials?: Record<string, unknown>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateOtaMappingDto {
  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  channelId: string;

  @ApiProperty({ example: 'uuid' })
  @IsUUID()
  roomTypeId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  externalRoomId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  externalRateId?: string;
}

/** Legacy webhook DTO — kept for backward compatibility */
export class OtaWebhookDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  channelId?: string;

  @ApiProperty()
  @IsString()
  channelType: string;

  @ApiProperty()
  @IsString()
  reservationId: string;

  @ApiProperty()
  @IsString()
  externalRoomId: string;

  @ApiProperty()
  @IsString()
  status: string;
}

/** Channex booking customer (booking / booking revision `customer` attribute). */
export interface ChannexCustomer {
  name?: string | null;
  surname?: string | null;
  mail?: string | null;
  phone?: string | null;
  [key: string]: unknown;
}

export interface ChannexOccupancy {
  adults?: number | null;
  children?: number | null;
  infants?: number | null;
}

export interface ChannexBookingRoom {
  room_type_id?: string | null;
  rate_plan_id?: string | null;
  /** Total for this room over the stay (decimal string) */
  amount?: string | number | null;
  checkin_date?: string | null;
  checkout_date?: string | null;
  occupancy?: ChannexOccupancy | null;
}

/**
 * Flattened attributes of a Channex booking (`GET /bookings[/:id]`, `id` = booking id) or
 * booking revision (`GET /booking_revisions/...`, `id` = revision id and `booking_id` set).
 */
export interface ChannexBooking {
  id?: string;
  booking_id?: string | null;
  revision_id?: string | null;
  property_id?: string | null;
  ota_reservation_code?: string | null;
  ota_name?: string | null;
  unique_id?: string | null;
  /** 'new' | 'modified' | 'cancelled' */
  status?: string | null;
  arrival_date?: string | null;
  departure_date?: string | null;
  arrival_hour?: string | null;
  amount?: string | number | null;
  currency?: string | null;
  customer?: ChannexCustomer | null;
  rooms?: ChannexBookingRoom[] | null;
  occupancy?: ChannexOccupancy | null;
  notes?: string | null;
}

/** Channex webhook envelope (`payload` is omitted when the webhook has send_data=false). */
export interface ChannexWebhookBody {
  event: string;
  payload?: {
    booking_id?: string;
    property_id?: string;
    revision_id?: string;
    [key: string]: unknown;
  } | null;
  property_id?: string;
  user_id?: string;
  timestamp?: string;
}

/** Signature-related webhook headers, extracted by the controller. */
export interface OtaWebhookHeaders {
  /** x-hmac-signature-256 (one hex signature, or two separated by comma/space during key rotation) */
  signature?: string;
  /** x-hmac-timestamp (unix epoch seconds) */
  timestamp?: string;
  /** x-hmac-keys-256 (labels of the signing keys) */
  keys?: string;
  /** x-channex-signature / x-ota-signature: HMAC of the raw body only (legacy custom format) */
  legacySignature?: string;
}

export class PushAriBodyDto {
  @ApiPropertyOptional({
    description:
      "Optional sanity check: must equal the channel's stored Channex property id (400 otherwise)",
  })
  @IsOptional()
  @IsString()
  channexPropertyId?: string;

  @ApiPropertyOptional({
    description:
      'Channex Rate Plan ID used when the channel has a single mapping without externalRateId',
  })
  @IsOptional()
  @IsString()
  channexRatePlanId?: string;

  @ApiPropertyOptional({
    description: 'Date from YYYY-MM-DD (default: today, Vietnam time)',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateFrom must be YYYY-MM-DD' })
  dateFrom?: string;

  @ApiPropertyOptional({
    description: 'Date to YYYY-MM-DD, inclusive (default: dateFrom + 90 days)',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'dateTo must be YYYY-MM-DD' })
  dateTo?: string;
}
