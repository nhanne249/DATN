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
import { Property } from '../../property/entities/property.entity';
import { Room } from '../../room/entities/room.entity';
import { AssetSchema } from './asset-schema.entity';

@Entity('room_assets')
@Index(['propertyId'])
@Index(['roomId'])
export class RoomAsset {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ApiProperty()
  @Column()
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @ApiProperty()
  @Column()
  roomId: string;

  @ManyToOne(() => Room, (room) => room.roomAssets, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'roomId' })
  room: Room;

  @ApiProperty()
  @Column()
  schemaId: string;

  @ManyToOne(() => AssetSchema, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'schemaId' })
  schema: AssetSchema;

  @ApiProperty()
  @Column()
  name: string;

  @ApiProperty({ default: 1 })
  @Column({ type: 'int', default: 1 })
  quantity: number;

  @ApiProperty({ required: false })
  @Column({ type: 'text', nullable: true })
  imageUrl?: string;

  @ApiProperty({ type: Object, default: {} })
  @Column({ type: 'jsonb', default: {} })
  attributeValues: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
