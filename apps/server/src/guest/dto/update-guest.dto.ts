import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateGuestDto } from './create-guest.dto';

// propertyId is fixed once created (moving a guest would orphan their bookings)
export class UpdateGuestDto extends PartialType(
  OmitType(CreateGuestDto, ['propertyId'] as const),
) {}
