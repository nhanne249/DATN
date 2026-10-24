import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Booking } from './booking.entity';
import { Room } from '../../room/entities/room.entity';

@Entity('booking_rooms')
@Index(['roomId'])
@Index(['bookingId'])
export class BookingRoom {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty()
  @Column()
  bookingId: string;

  @ManyToOne(() => Booking, (booking: Booking) => booking.rooms, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  @ApiProperty()
  @Column()
  roomId: string;

  // NO ACTION: a room with booking history can't be deleted (RoomService refuses it), while a
  // property delete can still cascade through rooms and bookings in one statement
  @ManyToOne(() => Room, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'roomId' })
  room: Room;

  @ApiProperty()
  @Column({ type: 'float' })
  priceAtBooking: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
