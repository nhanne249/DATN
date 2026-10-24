import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { Property } from '../../property/entities/property.entity';

@Entity('inventory_items')
@Index(['propertyId'])
export class InventoryItem {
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
  name: string;

  @ApiProperty({ required: false })
  @Column({ nullable: true })
  description?: string;

  @ApiProperty()
  @Column({ default: 'cái' })
  unit: string;

  @ApiProperty()
  @Column({ default: 'Chưa phân loại' })
  category: string;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 12, scale: 3, default: 0 })
  currentStock: number;

  @ApiProperty()
  @Column({ type: 'decimal', precision: 12, scale: 3, default: 0 })
  minStock: number;

  @ApiProperty({ required: false })
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  unitCost?: number;

  @ApiProperty()
  @Column({ default: true })
  isActive: boolean;

  @ApiProperty()
  @CreateDateColumn()
  createdAt: Date;

  @ApiProperty()
  @UpdateDateColumn()
  updatedAt: Date;
}
