import { OmitType, PartialType } from '@nestjs/swagger';
import { CreateRoomTypeDto } from './create-room-type.dto';

// propertyId is fixed once created (moving a type would move its rooms and bookings)
export class UpdateRoomTypeDto extends PartialType(
  OmitType(CreateRoomTypeDto, ['propertyId'] as const),
) {}
