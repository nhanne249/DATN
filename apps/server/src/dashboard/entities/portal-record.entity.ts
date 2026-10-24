import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('portal_records')
@Index(['propertyId', 'module'])
export class PortalRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  propertyId: string;

  @Column()
  module: string;

  @Column()
  type: string;

  @Column({ nullable: true })
  title?: string;

  @Column({ nullable: true })
  status?: string;

  @Column({ nullable: true })
  createdBy?: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({ type: 'jsonb', default: {} })
  payload: Record<string, unknown>;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

