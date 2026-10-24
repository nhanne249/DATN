import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from './entities/property.entity';
import { CreatePropertyDto } from './dto/create-property.dto';
import { UpdatePropertyDto } from './dto/update-property.dto';
import { UpdatePropertySettingsDto } from './dto/update-property-settings.dto';

const SETTINGS_FIELDS = [
  'checkInTime',
  'checkOutTime',
  'allowHourlyBooking',
  'requirePaymentBeforeCheckOut',
  'calendarEventColor',
  'defaultCalendarView',
] as const;

type PropertySettings = Pick<Property, (typeof SETTINGS_FIELDS)[number]>;

@Injectable()
export class PropertyService {
  constructor(
    @InjectRepository(Property)
    private readonly repo: Repository<Property>,
  ) {}

  async create(dto: CreatePropertyDto): Promise<Property> {
    const property = this.repo.create(dto);
    return await this.repo.save(property);
  }

  async findAll(): Promise<Property[]> {
    return await this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async findById(id: string): Promise<Property | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findOne(id: string): Promise<Property> {
    // Never load the users relation here: it would expose staff accounts of the property
    const property = await this.repo.findOne({
      where: { id },
      relations: ['roomTypes'],
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }
    return property;
  }

  /** Slug and approval status can only be changed by a system admin. */
  async update(id: string, dto: UpdatePropertyDto, isAdmin = false): Promise<Property> {
    const property = await this.findById(id);
    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { status, slug, ...editable } = dto;
    Object.assign(property, isAdmin ? dto : editable);
    return await this.repo.save(property);
  }

  async findBySlug(slug: string): Promise<Property | null> {
    return this.repo.findOne({ where: { slug } });
  }

  async remove(id: string): Promise<void> {
    const property = await this.findById(id);
    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }
    await this.repo.remove(property);
  }

  async getSettings(id: string): Promise<PropertySettings> {
    const property = await this.findById(id);
    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }
    return this.pickSettings(property);
  }

  async updateSettings(id: string, dto: UpdatePropertySettingsDto): Promise<PropertySettings> {
    const property = await this.findById(id);
    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }
    for (const field of SETTINGS_FIELDS) {
      if (dto[field] !== undefined) {
        (property as unknown as Record<string, unknown>)[field] = dto[field];
      }
    }
    const saved = await this.repo.save(property);
    return this.pickSettings(saved);
  }

  private pickSettings(property: Property): PropertySettings {
    return {
      checkInTime: property.checkInTime,
      checkOutTime: property.checkOutTime,
      allowHourlyBooking: property.allowHourlyBooking,
      requirePaymentBeforeCheckOut: property.requirePaymentBeforeCheckOut,
      calendarEventColor: property.calendarEventColor,
      defaultCalendarView: property.defaultCalendarView,
    };
  }
}
