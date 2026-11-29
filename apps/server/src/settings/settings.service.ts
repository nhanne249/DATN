import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Not, Repository } from 'typeorm';
import { PaymentMethod } from './entities/payment-method.entity';
import { BankAccount } from './entities/bank-account.entity';
import { BookingSource } from './entities/booking-source.entity';
import { Label } from './entities/label.entity';
import { Category } from './entities/category.entity';
import { PrintTemplate } from './entities/print-template.entity';
import {
  CreatePaymentMethodDto,
  CreateBankAccountDto,
  CreateLabelDto,
  CreatePrintTemplateDto,
  CreateCategoryDto,
  CreateBookingSourceDto,
  UpdatePaymentMethodDto,
  UpdateBankAccountDto,
  UpdateLabelDto,
  UpdatePrintTemplateDto,
  UpdateCategoryDto,
  UpdateBookingSourceDto,
} from './dto/settings.dto';

// By-id lookups are limited to the caller's property when one is known
const scoped = (id: string, propertyId?: string) =>
  propertyId ? { id, propertyId } : { id };

@Injectable()
export class SettingsService {
  constructor(
    @InjectRepository(PaymentMethod)
    private readonly paymentMethodRepo: Repository<PaymentMethod>,
    @InjectRepository(BankAccount)
    private readonly bankAccountRepo: Repository<BankAccount>,
    @InjectRepository(BookingSource)
    private readonly bookingSourceRepo: Repository<BookingSource>,
    @InjectRepository(Label)
    private readonly labelRepo: Repository<Label>,
    @InjectRepository(Category)
    private readonly categoryRepo: Repository<Category>,
    @InjectRepository(PrintTemplate)
    private readonly printTemplateRepo: Repository<PrintTemplate>,
  ) {}

  // ===== PAYMENT METHODS =====
  getPaymentMethods(propertyId: string) {
    return this.paymentMethodRepo.find({
      where: { propertyId },
      order: { createdAt: 'ASC' },
    });
  }

  createPaymentMethod(dto: CreatePaymentMethodDto) {
    const method = this.paymentMethodRepo.create(dto);
    return this.paymentMethodRepo.save(method);
  }

  async updatePaymentMethod(
    id: string,
    dto: UpdatePaymentMethodDto,
    propertyId?: string,
  ) {
    const method = await this.paymentMethodRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!method) throw new NotFoundException('Payment method not found');
    Object.assign(method, dto);
    return this.paymentMethodRepo.save(method);
  }

  async removePaymentMethod(id: string, propertyId?: string) {
    const method = await this.paymentMethodRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!method) throw new NotFoundException('Payment method not found');
    await this.paymentMethodRepo.remove(method);
    return { success: true };
  }

  // ===== BANK ACCOUNTS =====
  getBankAccounts(propertyId: string) {
    return this.bankAccountRepo.find({
      where: { propertyId },
      order: { createdAt: 'ASC' },
    });
  }

  async createBankAccount(dto: CreateBankAccountDto) {
    if (dto.isDefault) {
      await this.bankAccountRepo.update(
        { propertyId: dto.propertyId, isDefault: true },
        { isDefault: false },
      );
    }
    const account = this.bankAccountRepo.create(dto);
    return this.bankAccountRepo.save(account);
  }

  async updateBankAccount(
    id: string,
    dto: UpdateBankAccountDto,
    propertyId?: string,
  ) {
    const account = await this.bankAccountRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!account) throw new NotFoundException('Bank account not found');
    if (dto.isDefault) {
      await this.bankAccountRepo.update(
        { propertyId: account.propertyId, isDefault: true },
        { isDefault: false },
      );
    }
    Object.assign(account, dto);
    return this.bankAccountRepo.save(account);
  }

  async removeBankAccount(id: string, propertyId?: string) {
    const account = await this.bankAccountRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!account) throw new NotFoundException('Bank account not found');
    await this.bankAccountRepo.remove(account);
    return { success: true };
  }

  // ===== BOOKING SOURCES =====
  getBookingSources(propertyId: string) {
    return this.bookingSourceRepo.find({
      where: { propertyId },
      order: { createdAt: 'ASC' },
    });
  }

  createBookingSource(dto: CreateBookingSourceDto) {
    const source = this.bookingSourceRepo.create({
      name: dto.name,
      type: dto.type || 'direct',
      propertyId: dto.propertyId,
    });
    return this.bookingSourceRepo.save(source);
  }

  async updateBookingSource(
    id: string,
    dto: UpdateBookingSourceDto,
    propertyId?: string,
  ) {
    const source = await this.bookingSourceRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!source) throw new NotFoundException('Booking source not found');
    Object.assign(source, dto);
    return this.bookingSourceRepo.save(source);
  }

  async removeBookingSource(id: string, propertyId?: string) {
    const source = await this.bookingSourceRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!source) throw new NotFoundException('Booking source not found');
    await this.bookingSourceRepo.remove(source);
    return { success: true };
  }

  // ===== LABELS =====
  getLabels(propertyId: string) {
    return this.labelRepo.find({
      where: { propertyId },
      order: { name: 'ASC' },
    });
  }

  createLabel(dto: CreateLabelDto) {
    const label = this.labelRepo.create(dto);
    return this.labelRepo.save(label);
  }

  async updateLabel(id: string, dto: UpdateLabelDto, propertyId?: string) {
    const label = await this.labelRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!label) throw new NotFoundException('Label not found');
    Object.assign(label, dto);
    return this.labelRepo.save(label);
  }

  async removeLabel(id: string, propertyId?: string) {
    const label = await this.labelRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!label) throw new NotFoundException('Label not found');
    await this.labelRepo.remove(label);
    return { success: true };
  }

  // ===== CATEGORIES =====
  /** `type` keeps one type only; `excludeType` drops one (e.g. expense categories). */
  getCategories(
    propertyId: string,
    type?: string,
    options: { excludeType?: string } = {},
  ) {
    const typeFilter = type
      ? { type }
      : options.excludeType
        ? { type: Not(options.excludeType) }
        : {};
    return this.categoryRepo.find({
      where: { propertyId, ...typeFilter },
      order: { createdAt: 'DESC' },
    });
  }

  /** Type of a category of the property (404 when it is not there). */
  async getCategoryType(id: string, propertyId?: string): Promise<string> {
    const category = await this.categoryRepo.findOne({
      where: scoped(id, propertyId),
      select: ['id', 'type'],
    });
    if (!category) throw new NotFoundException('Category not found');
    return category.type;
  }

  createCategory(dto: CreateCategoryDto) {
    const category = this.categoryRepo.create({
      name: dto.name,
      type: dto.type || 'guest',
      propertyId: dto.propertyId,
    });
    return this.categoryRepo.save(category);
  }

  async updateCategory(
    id: string,
    dto: UpdateCategoryDto,
    propertyId?: string,
  ) {
    const category = await this.categoryRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!category) throw new NotFoundException('Category not found');

    Object.assign(category, dto);
    return this.categoryRepo.save(category);
  }

  async removeCategory(id: string, propertyId?: string) {
    const category = await this.categoryRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!category) throw new NotFoundException('Category not found');
    await this.categoryRepo.remove(category);
    return { success: true };
  }

  // ===== PRINT TEMPLATES =====
  getPrintTemplates(propertyId: string, type?: string) {
    const where: { propertyId: string; type?: string } = { propertyId };
    if (type) where.type = type;

    return this.printTemplateRepo.find({
      where,
      order: { updatedAt: 'DESC' },
    });
  }

  async getPrintTemplateByType(propertyId: string, type: string) {
    return this.printTemplateRepo.findOne({
      where: { propertyId, type },
    });
  }

  async upsertPrintTemplate(dto: CreatePrintTemplateDto) {
    const existing = await this.printTemplateRepo.findOne({
      where: { propertyId: dto.propertyId, type: dto.type },
    });

    if (existing) {
      Object.assign(existing, dto);
      return this.printTemplateRepo.save(existing);
    }

    const created = this.printTemplateRepo.create(dto);
    return this.printTemplateRepo.save(created);
  }

  async updatePrintTemplate(
    id: string,
    dto: UpdatePrintTemplateDto,
    propertyId?: string,
  ) {
    const template = await this.printTemplateRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!template) throw new NotFoundException('Print template not found');

    Object.assign(template, dto);
    return this.printTemplateRepo.save(template);
  }

  async removePrintTemplate(id: string, propertyId?: string) {
    const template = await this.printTemplateRepo.findOne({
      where: scoped(id, propertyId),
    });
    if (!template) throw new NotFoundException('Print template not found');
    await this.printTemplateRepo.remove(template);
    return { success: true };
  }
}
