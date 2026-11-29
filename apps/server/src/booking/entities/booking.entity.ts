import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Property } from '../../property/entities/property.entity';
import { Guest } from '../../guest/entities/guest.entity';
import { BookingRoom } from './booking-room.entity';
import { Payment } from './payment.entity';
import { ServiceUsage } from './service-usage.entity';
import { Task } from '../../task/entities/task.entity';

/**
 * A room that was sold (e.g. by an OTA) but could not be placed in a physical room yet. Its nightly
 * price still counts in the room charge until staff assign a room for it.
 */
export interface UnassignedRoom {
  roomTypeId?: string;
  label: string;
  nightly: number;
}

export enum BookingStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  CHECKED_IN = 'CHECKED_IN',
  CHECKED_OUT = 'CHECKED_OUT',
  CANCELLED = 'CANCELLED',
  NO_SHOW = 'NO_SHOW',
}

@Entity('bookings')
@Index('UQ_bookings_booking_code', ['bookingCode'], { unique: true })
@Index(['propertyId', 'checkIn'])
@Index(['propertyId', 'createdAt'])
@Index(['guestId'])
export class Booking {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty()
  @Column()
  bookingCode: string;

  @ApiProperty()
  @Column({ type: 'timestamp' })
  checkIn: Date;

  @ApiProperty()
  @Column({ type: 'timestamp' })
  checkOut: Date;

  @ApiProperty({ required: false })
  @Column({ type: 'timestamp', nullable: true })
  actualCheckIn?: Date;

  @ApiProperty({ required: false })
  @Column({ type: 'timestamp', nullable: true })
  actualCheckOut?: Date;

  @ApiProperty({ enum: BookingStatus, default: BookingStatus.CONFIRMED })
  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.CONFIRMED,
  })
  status: BookingStatus;

  @ApiProperty({ required: false })
  @Column({ nullable: true })
  source?: string;

  @ApiProperty({ default: 0 })
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  totalAmount: number;

  @ApiProperty({ default: 0 })
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  paidAmount: number;

  @ApiProperty({ default: 0 })
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  remainingAmount: number;

  @ApiProperty({
    description: 'Rooms sold but not placed yet (OTA overbooking)',
    default: [],
  })
  @Column({ type: 'jsonb', default: [] })
  unassignedRooms: UnassignedRoom[];

  @ApiProperty({ required: false })
  @Column({ type: 'text', nullable: true })
  notes?: string;

  @ApiProperty({ required: false })
  @Column({ type: 'text', nullable: true })
  cancellationReason?: string;

  @ApiProperty({ default: 1 })
  @Column({ default: 1 })
  adults: number;

  @ApiProperty({ default: 0 })
  @Column({ default: 0 })
  children: number;

  @ApiProperty({ default: 0 })
  @Column({ default: 0 })
  infants: number;

  @ApiProperty()
  @Column()
  guestId: string;

  // NO ACTION: deleting a guest must never wipe bookings / payments (GuestService refuses it).
  // Not RESTRICT, which is checked per row and would break the property-level cascade.
  @ManyToOne(() => Guest, (guest: Guest) => guest.bookings, {
    onDelete: 'NO ACTION',
  })
  @JoinColumn({ name: 'guestId' })
  guest: Guest;

  @ApiProperty()
  @Column()
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @OneToMany(() => BookingRoom, (br: BookingRoom) => br.booking)
  rooms: BookingRoom[];

  @OneToMany(() => Payment, (p: Payment) => p.booking)
  payments: Payment[];

  @OneToMany(() => ServiceUsage, (su: ServiceUsage) => su.booking)
  serviceUsages: ServiceUsage[];

  @OneToMany(() => Task, (task: Task) => task.booking)
  tasks: Task[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
