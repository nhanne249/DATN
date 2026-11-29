import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  LessThanOrEqual,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { Booking, BookingStatus } from '../booking/entities/booking.entity';
import { Room } from '../room/entities/room.entity';
import { RoomType } from '../room/entities/room-type.entity';
import { OtaChannel } from '../ota/entities/ota-channel.entity';
import { OtaMapping } from '../ota/entities/ota-mapping.entity';
import { SyncLog, SyncStatus } from '../ota/entities/sync-log.entity';
import { Expense } from '../finance/entities/expense.entity';
import { Payment, PaymentStatus } from '../booking/entities/payment.entity';
import { User } from '../user/entities/user.entity';
import { AuditLog } from '../audit-log/entities/audit-log.entity';
import { WebsiteConfig } from '../website/entities/website-config.entity';
import { PortalRecord } from './entities/portal-record.entity';
import { UserService } from '../user/user.service';
import { OtaService } from '../ota/ota.service';
import { UserPayload } from '../common/interfaces/request-with-user.interface';
import {
  endOfVnDay,
  startOfVnDay,
  toVnDateKey,
  vnToday,
} from '../common/utils/date.util';
import {
  NON_OCCUPYING_STATUSES,
  buildStayStats,
  percent,
  sumByVnDay,
  toAmount,
  vnDayKeys,
} from './stay-stats.util';
import { PRICING_PERCENT_MAX, PRICING_PERCENT_MIN } from './dto/portal.dto';

@Injectable()
export class PortalService {
  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Room)
    private readonly roomRepo: Repository<Room>,
    @InjectRepository(RoomType)
    private readonly roomTypeRepo: Repository<RoomType>,
    @InjectRepository(OtaChannel)
    private readonly otaChannelRepo: Repository<OtaChannel>,
    @InjectRepository(OtaMapping)
    private readonly otaMappingRepo: Repository<OtaMapping>,
    @InjectRepository(SyncLog)
    private readonly syncLogRepo: Repository<SyncLog>,
    @InjectRepository(Expense)
    private readonly expenseRepo: Repository<Expense>,
    @InjectRepository(Payment)
    private readonly paymentRepo: Repository<Payment>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectRepository(AuditLog)
    private readonly auditLogRepo: Repository<AuditLog>,
    @InjectRepository(WebsiteConfig)
    private readonly websiteConfigRepo: Repository<WebsiteConfig>,
    @InjectRepository(PortalRecord)
    private readonly portalRecordRepo: Repository<PortalRecord>,
    private readonly otaService: OtaService,
    private readonly userService: UserService,
  ) {}

  private pickStringFromUnknown(
    input: unknown,
    key: string,
  ): string | undefined {
    if (!input || typeof input !== 'object') {
      return undefined;
    }

    const value = (input as Record<string, unknown>)[key];
    return typeof value === 'string' ? value : undefined;
  }

  private requirePropertyId(propertyId?: string): string {
    if (!propertyId) {
      throw new BadRequestException('propertyId is required');
    }
    return propertyId;
  }

  private pickNumberFromUnknown(
    input: unknown,
    key: string,
  ): number | undefined {
    if (!input || typeof input !== 'object') {
      return undefined;
    }

    const value = (input as Record<string, unknown>)[key];
    if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
    if (typeof value === 'string' && value.trim() !== '') {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
  }

  private async createRecord(params: {
    propertyId: string;
    module: string;
    type: string;
    title?: string;
    status?: string;
    createdBy?: string;
    payload?: Record<string, unknown>;
  }) {
    const record = this.portalRecordRepo.create({
      propertyId: params.propertyId,
      module: params.module,
      type: params.type,
      title: params.title,
      status: params.status,
      createdBy: params.createdBy,
      isActive: true,
      payload: params.payload || {},
    });
    return this.portalRecordRepo.save(record);
  }

  private getRecords(propertyId: string, module: string) {
    return this.portalRecordRepo.find({
      where: {
        propertyId,
        module,
        isActive: true,
      },
      order: { updatedAt: 'DESC' },
    });
  }

  async getMonthlyCalendar(propertyId?: string, year?: number, month?: number) {
    const pid = this.requirePropertyId(propertyId);
    const [currentYear, currentMonth] = vnToday().split('-').map(Number);
    const targetYear = year ?? currentYear;
    const targetMonth = month ?? currentMonth;
    if (!Number.isInteger(targetYear) || targetYear < 2000 || targetYear > 2100) {
      throw new BadRequestException('year must be a valid 4-digit year');
    }
    if (!Number.isInteger(targetMonth) || targetMonth < 1 || targetMonth > 12) {
      throw new BadRequestException('month must be between 1 and 12');
    }

    const mm = String(targetMonth).padStart(2, '0');
    const daysInMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    const start = startOfVnDay(`${targetYear}-${mm}-01`);
    const end = endOfVnDay(`${targetYear}-${mm}-${String(daysInMonth).padStart(2, '0')}`);

    const totalRooms = await this.roomRepo
      .createQueryBuilder('room')
      .innerJoin('room.roomType', 'roomType')
      .where('roomType.propertyId = :propertyId', { propertyId: pid })
      .andWhere('roomType.isActive = true')
      .getCount();

    const validBookings = await this.bookingRepo.find({
      where: {
        propertyId: pid,
        status: Not(In(NON_OCCUPYING_STATUSES)),
        checkIn: LessThanOrEqual(end),
        checkOut: MoreThanOrEqual(start),
      },
      relations: ['rooms'],
      order: { checkIn: 'ASC' },
    });

    const dayKeys = vnDayKeys(start, end);
    // A room is occupied on the nights from check-in up to (not including) check-out day
    const { roomNightsByDay } = buildStayStats(validBookings, dayKeys);
    const checkInsByDay = sumByVnDay(validBookings, (booking) => booking.checkIn);
    const checkOutsByDay = sumByVnDay(validBookings, (booking) => booking.checkOut);

    const days = dayKeys.map((key, index) => {
      const occupied = Math.min(totalRooms, roomNightsByDay.get(key) ?? 0);
      return {
        date: startOfVnDay(key).toISOString(),
        day: index + 1,
        occupied,
        total: totalRooms,
        checkIn: checkInsByDay.get(key) ?? 0,
        checkOut: checkOutsByDay.get(key) ?? 0,
        occupancyRate: Math.round(percent(occupied, totalRooms)),
      };
    });

    const avgOccupancy =
      days.length > 0
        ? Math.round(
            days.reduce((sum, day) => sum + day.occupancyRate, 0) / days.length,
          )
        : 0;

    const peak = days.reduce(
      (best, current) =>
        current.occupancyRate > best.occupancyRate ? current : best,
      days[0] || { day: 1, occupancyRate: 0 },
    );

    return {
      year: targetYear,
      month: targetMonth,
      totalRooms,
      days,
      summary: {
        avgOccupancyRate: avgOccupancy,
        peakOccupancyRate: peak.occupancyRate || 0,
        peakDay: peak.day || 1,
      },
    };
  }

  async exportMonthlyCalendar(
    propertyId: string,
    year: number | undefined,
    month: number | undefined,
    userId: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const data = await this.getMonthlyCalendar(pid, year, month);

    await this.createRecord({
      propertyId: pid,
      module: 'calendar-export',
      type: 'monthly-export',
      title: `Calendar export ${data.month}/${data.year}`,
      status: 'Done',
      createdBy: userId,
      payload: {
        year: data.year,
        month: data.month,
        totalRooms: data.totalRooms,
        days: data.days.length,
      },
    });

    return {
      generatedAt: new Date().toISOString(),
      ...data,
    };
  }

  async getCalendarShares(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);

    const website = await this.websiteConfigRepo.findOne({
      where: { propertyId: pid, isActive: true },
      order: { updatedAt: 'DESC' },
    });

    const channels = await this.otaChannelRepo.find({
      where: { propertyId: pid },
      order: { updatedAt: 'DESC' },
    });
    const customShares = await this.getRecords(pid, 'calendar-share');

    // Website / channel feeds don't expire; only custom links carry an expiry
    const shares = [
      ...(website
        ? [
            {
              id: `website-${website.id}`,
              name: 'Public booking calendar',
              scope: 'Availability',
              audience: website.domain,
              expiresAt: null,
              status: website.isActive ? 'Active' : 'Inactive',
              url: `https://${website.domain}/book`,
            },
          ]
        : []),
      ...channels.map((channel) => ({
        id: `channel-${channel.id}`,
        name: `${channel.name} calendar feed`,
        scope: 'Booking + Inventory',
        audience: channel.type,
        expiresAt: null,
        status: channel.isActive ? 'Active' : 'Pending revoke',
        url: `ota://${channel.type}/${channel.id}`,
      })),
      ...customShares.map((record) => ({
        id: record.id,
        name: record.title || 'Custom share',
        scope:
          this.pickStringFromUnknown(record.payload, 'scope') || 'Availability',
        audience:
          this.pickStringFromUnknown(record.payload, 'audience') || 'Unknown',
        expiresAt:
          this.pickStringFromUnknown(record.payload, 'expiresAt') ||
          new Date(
            record.createdAt.getTime() + 14 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        status: record.status || 'Active',
        url: this.pickStringFromUnknown(record.payload, 'url') || '',
      })),
    ];

    return shares;
  }

  async getChannelRestrictions(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const persisted = await this.getRecords(pid, 'channel-restriction');
    return persisted.map((record) => ({
      id: record.id,
      rule:
        this.pickStringFromUnknown(record.payload, 'rule') ||
        record.title ||
        'Custom rule',
      channel:
        this.pickStringFromUnknown(record.payload, 'channel') ||
        'Unknown channel',
      scope:
        this.pickStringFromUnknown(record.payload, 'scope') ||
        'Unknown scope',
      value: this.pickStringFromUnknown(record.payload, 'value') || '-',
      status: record.status || 'Draft',
      updatedAt: record.updatedAt,
    }));
  }

  async getChannelMessages(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const assigned = await this.getRecords(pid, 'channel-message');

    const logs = await this.syncLogRepo
      .createQueryBuilder('log')
      .innerJoinAndSelect('log.channel', 'channel')
      .where('channel.propertyId = :propertyId', { propertyId: pid })
      .orderBy('log.timestamp', 'DESC')
      .take(50)
      .getMany();

    const systemMessages = logs.map((log) => ({
      id: log.id,
      bookingCode: this.pickStringFromUnknown(
        log.details as unknown,
        'reservationId',
      )
        ? this.pickStringFromUnknown(log.details as unknown, 'reservationId')
        : `SYNC-${log.id.slice(0, 6).toUpperCase()}`,
      channel: log.channel?.name || 'Unknown',
      content: this.pickStringFromUnknown(log.details as unknown, 'error')
        ? this.pickStringFromUnknown(log.details as unknown, 'error')
        : `${log.action} (${log.direction})`,
      status:
        log.status === SyncStatus.SUCCESS
          ? 'Resolved'
          : log.status === SyncStatus.PENDING
            ? 'Waiting'
            : 'New',
      createdAt: log.timestamp,
    }));

    const assignmentMessages = assigned.map((record) => ({
      id: record.id,
      bookingCode:
        this.pickStringFromUnknown(record.payload, 'messageId') || 'MANUAL',
      channel:
        this.pickStringFromUnknown(record.payload, 'channel') ||
        'Manual assignment',
      content:
        this.pickStringFromUnknown(record.payload, 'note') ||
        `Assigned to ${
          this.pickStringFromUnknown(record.payload, 'assignee') || 'team'
        }`,
      status: record.status || 'Waiting',
      createdAt: record.updatedAt,
    }));

    return [...assignmentMessages, ...systemMessages]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .slice(0, 80);
  }

  async getChannelAllocation(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const ruleRecords = await this.getRecords(pid, 'channel-allocation');
    const roomTypes = await this.roomTypeRepo.find({
      where: { propertyId: pid },
      relations: ['rooms'],
      order: { createdAt: 'ASC' },
    });
    const channels = await this.otaChannelRepo.find({
      where: { propertyId: pid },
      relations: ['otaMappings'],
      order: { createdAt: 'ASC' },
    });

    return roomTypes.map((roomType) => {
      const latestRule = ruleRecords.find(
        (record) =>
          this.pickStringFromUnknown(record.payload, 'roomTypeId') ===
          roomType.id,
      );

      if (latestRule) {
        return {
          id: roomType.id,
          roomType: roomType.name,
          allocation:
            this.pickStringFromUnknown(latestRule.payload, 'allocation') ||
            'Direct 100%',
          availableRooms: (roomType.rooms || []).length,
          status: latestRule.status || 'Optimizing',
        };
      }

      // No allocation rule yet: list the channels this room type is mapped to
      const mappedChannels = channels
        .filter((channel) =>
          (channel.otaMappings || []).some(
            (mapping) => mapping.roomTypeId === roomType.id,
          ),
        )
        .map((channel) => channel.name);
      const allocationParts = mappedChannels.length
        ? [...mappedChannels, 'Direct']
        : ['Direct 100%'];

      const availableRooms = (roomType.rooms || []).length;
      const status =
        availableRooms <= 3
          ? 'Tight'
          : availableRooms <= 8
            ? 'Optimizing'
            : 'Balanced';

      return {
        id: roomType.id,
        roomType: roomType.name,
        allocation: allocationParts.join(' | '),
        availableRooms,
        status,
      };
    });
  }

  /**
   * No OTA review API is integrated and guests can't leave ratings, so there are no
   * reviews to show (previously bookings were listed with an invented 5.0 rating).
   */
  async getChannelReviews(propertyId?: string): Promise<
    Array<{
      id: string;
      bookingCode: string;
      channel: string;
      rating: number;
      status: string;
      guestName: string;
    }>
  > {
    this.requirePropertyId(propertyId);
    return [];
  }

  async getDynamicPricing(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const simulations = await this.getRecords(pid, 'dynamic-pricing');
    const simulationPercent = simulations.length
      ? this.pickNumberFromUnknown(simulations[0].payload, 'percent') || 0
      : 0;
    const roomTypes = await this.roomTypeRepo.find({
      where: { propertyId: pid },
      order: { createdAt: 'ASC' },
    });
    const bookings = await this.bookingRepo.find({
      where: { propertyId: pid },
      relations: ['rooms', 'rooms.room', 'rooms.room.roomType'],
      order: { createdAt: 'DESC' },
      take: 200,
    });

    const applied = await this.getRecords(pid, 'dynamic-pricing-apply');

    // adjustmentPercent is a suggestion (demand signal + latest simulation);
    // currentPrice is the price actually in effect.
    return roomTypes.map((roomType) => {
      const relatedBookings = bookings.filter((booking) =>
        (booking.rooms || []).some(
          (bookingRoom) => bookingRoom.room?.roomTypeId === roomType.id,
        ),
      );
      const occupancySignal = Math.min(1, relatedBookings.length / 25);
      const adjustment =
        Math.round((occupancySignal - 0.5) * 20) + simulationPercent;
      const currentPrice = Math.round(toAmount(roomType.basePrice));
      const lastApplied = applied.find(
        (record) =>
          this.pickStringFromUnknown(record.payload, 'roomTypeId') === roomType.id,
      );
      const isApplied =
        !!lastApplied &&
        this.pickNumberFromUnknown(lastApplied.payload, 'newBasePrice') === currentPrice;
      const status = isApplied ? 'Applied' : adjustment < -3 ? 'Review' : 'Suggested';

      return {
        id: roomType.id,
        roomType: roomType.name,
        currentPrice,
        adjustmentPercent: adjustment,
        status,
      };
    });
  }

  async getChannelHistory(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const recordLogs = await this.portalRecordRepo.find({
      where: {
        propertyId: pid,
        module: In([
          'channel-history',
          'dynamic-pricing',
          'dynamic-pricing-apply',
        ]),
      },
      order: { updatedAt: 'DESC' },
      take: 40,
    });

    const logs = await this.syncLogRepo
      .createQueryBuilder('log')
      .innerJoinAndSelect('log.channel', 'channel')
      .where('channel.propertyId = :propertyId', { propertyId: pid })
      .orderBy('log.timestamp', 'DESC')
      .take(80)
      .getMany();

    const syncItems = logs.map((log) => ({
      id: log.id,
      timestamp: log.timestamp,
      event: log.action,
      channel: log.channel?.name || 'Unknown',
      result:
        log.status === SyncStatus.SUCCESS
          ? 'Success'
          : log.status === SyncStatus.PENDING
            ? 'Retrying'
            : 'Failed',
      details:
        log.details && typeof log.details === 'object'
          ? (log.details as Record<string, unknown>)
          : null,
    }));

    const recordItems = recordLogs.map((record) => ({
      id: record.id,
      timestamp: record.updatedAt,
      event: record.title || record.type,
      channel:
        this.pickStringFromUnknown(record.payload, 'channelName') ||
        'Manual action',
      result: record.status || 'Success',
      details: record.payload,
    }));

    return [...recordItems, ...syncItems]
      .sort(
        (a, b) =>
          new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      )
      .slice(0, 120);
  }

  async getRecurringExpenses(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const recurring = await this.expenseRepo.find({
      where: { propertyId: pid, isRecurring: true },
      order: { date: 'DESC' },
      take: 100,
    });

    return recurring.map((expense) => ({
      id: expense.id,
      title: expense.title || expense.category,
      interval: expense.recurringInterval || 'monthly',
      nextDueDate: expense.date,
      amount: toAmount(expense.amount),
      isActive: expense.isActive,
      status: expense.isActive ? 'Auto-pay' : 'Paused',
    }));
  }

  async getEInvoices(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const customInvoices = await this.getRecords(pid, 'e-invoice');
    // Successful payments are invoiceable; no e-invoice provider is integrated, so
    // none of them has actually been issued.
    const payments = await this.paymentRepo.find({
      where: { propertyId: pid, status: PaymentStatus.COMPLETED },
      relations: ['booking', 'booking.guest'],
      order: { createdAt: 'DESC' },
      take: 120,
    });

    const paymentInvoices = payments.map((payment) => {
      const year = toVnDateKey(payment.createdAt).slice(0, 4);
      const bookingCode =
        payment.booking?.bookingCode || payment.id.slice(0, 6).toUpperCase();
      const invoiceNo = `INV-${year}-${bookingCode}`;

      return {
        id: payment.id,
        invoiceNo,
        customerName: payment.booking?.guest?.name || 'Guest',
        total: toAmount(payment.amount),
        status: 'Pending sign',
        source: 'payment' as const,
        createdAt: payment.createdAt,
      };
    });

    const manualInvoices = customInvoices.map((record) => ({
      id: record.id,
      invoiceNo:
        this.pickStringFromUnknown(record.payload, 'invoiceNo') ||
        `INV-MANUAL-${record.id.slice(0, 6)}`,
      customerName:
        this.pickStringFromUnknown(record.payload, 'customerName') || 'Guest',
      total: this.pickNumberFromUnknown(record.payload, 'total') || 0,
      status: record.status || 'Pending sign',
      source: 'manual' as const,
      createdAt: record.createdAt,
    }));

    return [...manualInvoices, ...paymentInvoices]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .slice(0, 200);
  }

  async getAccountSummary(userId: string) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      throw new BadRequestException('User not found');
    }

    const recentLogs = await this.auditLogRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: 10,
    });

    const recentLogin = recentLogs.find(
      (log) => log.action === 'LOGIN_SUCCESS',
    );
    const activeSessionsEstimate = Math.max(
      1,
      recentLogs.filter((log) => log.action === 'LOGIN_SUCCESS').length,
    );

    return {
      user: {
        id: user.id,
        name: user.name,
        phone: user.phone,
        email: user.email,
        role: user.role,
      },
      security: {
        twoFactorEnabled: user.twoFactorEnabled ?? false,
        activeSessionsEstimate,
        lastLoginAt: recentLogin?.createdAt || null,
        lastKnownIp: recentLogin?.ipAddress || null,
      },
    };
  }

  async createCalendarShare(
    propertyId: string,
    userId: string,
    dto: {
      name: string;
      scope: string;
      audience: string;
      expiresAt: string;
      url?: string;
    },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.createRecord({
      propertyId: pid,
      module: 'calendar-share',
      type: 'link',
      title: dto.name,
      status: 'Active',
      createdBy: userId,
      payload: {
        scope: dto.scope,
        audience: dto.audience,
        expiresAt: dto.expiresAt,
        url: dto.url || `share://${pid}/${Date.now()}`,
      },
    });

    return {
      id: record.id,
      name: record.title,
      scope: dto.scope,
      audience: dto.audience,
      expiresAt: dto.expiresAt,
      status: record.status,
      url: this.pickStringFromUnknown(record.payload, 'url') || '',
    };
  }

  async revokeCalendarShare(propertyId: string, id: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);

    if (id.startsWith('channel-')) {
      const channelId = id.replace('channel-', '');
      const channel = await this.otaChannelRepo.findOne({
        where: { id: channelId, propertyId: pid },
      });
      if (!channel) throw new NotFoundException('Channel not found');
      channel.isActive = false;
      await this.otaChannelRepo.save(channel);
      return { success: true };
    }

    if (id.startsWith('website-')) {
      const websiteId = id.replace('website-', '');
      const website = await this.websiteConfigRepo.findOne({
        where: { id: websiteId, propertyId: pid },
      });
      if (!website) throw new NotFoundException('Website config not found');
      website.isActive = false;
      await this.websiteConfigRepo.save(website);
      return { success: true };
    }

    const record = await this.portalRecordRepo.findOne({
      where: { id, propertyId: pid, module: 'calendar-share' },
    });
    if (!record) throw new NotFoundException('Share link not found');
    record.isActive = false;
    record.status = 'Revoked';
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);
    return { success: true };
  }

  async createChannelRestriction(
    propertyId: string,
    userId: string,
    dto: {
      rule: string;
      channel: string;
      scope: string;
      value: string;
      status?: string;
    },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.createRecord({
      propertyId: pid,
      module: 'channel-restriction',
      type: 'rule',
      title: dto.rule,
      status: dto.status || 'Draft',
      createdBy: userId,
      payload: {
        rule: dto.rule,
        channel: dto.channel,
        scope: dto.scope,
        value: dto.value,
      },
    });

    return {
      id: record.id,
      rule: dto.rule,
      channel: dto.channel,
      scope: dto.scope,
      value: dto.value,
      status: record.status,
      updatedAt: record.updatedAt,
    };
  }

  async updateChannelRestriction(
    propertyId: string,
    id: string,
    userId: string,
    dto: {
      rule?: string;
      channel?: string;
      scope?: string;
      value?: string;
      status?: string;
    },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: { id, propertyId: pid, module: 'channel-restriction' },
    });
    if (!record) throw new NotFoundException('Restriction not found');

    const payload = { ...record.payload };
    if (dto.rule) payload.rule = dto.rule;
    if (dto.channel) payload.channel = dto.channel;
    if (dto.scope) payload.scope = dto.scope;
    if (dto.value) payload.value = dto.value;
    record.payload = payload;
    if (dto.rule) record.title = dto.rule;
    if (dto.status) record.status = dto.status;
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);

    return {
      id: record.id,
      rule:
        this.pickStringFromUnknown(record.payload, 'rule') ||
        record.title ||
        'Custom rule',
      channel:
        this.pickStringFromUnknown(record.payload, 'channel') ||
        'Unknown channel',
      scope:
        this.pickStringFromUnknown(record.payload, 'scope') || 'Unknown scope',
      value: this.pickStringFromUnknown(record.payload, 'value') || '-',
      status: record.status || 'Draft',
      updatedAt: record.updatedAt,
    };
  }

  async bulkApplyChannelRestrictions(
    propertyId: string,
    userId: string,
    ids: string[],
    status: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const records = await this.portalRecordRepo.find({
      where:
        ids.length > 0
          ? {
              propertyId: pid,
              module: 'channel-restriction',
              id: In(ids),
              isActive: true,
            }
          : {
              propertyId: pid,
              module: 'channel-restriction',
              isActive: true,
            },
    });

    records.forEach((record) => {
      record.status = status;
      record.createdBy = userId;
    });
    await this.portalRecordRepo.save(records);
    return { updated: records.length };
  }

  async deleteChannelRestriction(
    propertyId: string,
    id: string,
    userId: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: { id, propertyId: pid, module: 'channel-restriction', isActive: true },
    });
    if (!record) throw new NotFoundException('Restriction not found');
    record.isActive = false;
    record.status = 'Deleted';
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);
    return { success: true };
  }

  async connectChannel(
    propertyId: string,
    actor: UserPayload,
    dto: { name: string; type: string; credentials?: Record<string, unknown> },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const saved = await this.otaService.createChannel(
      {
        propertyId: pid,
        name: dto.name,
        type: dto.type,
        credentials: dto.credentials || {},
        isActive: true,
      },
      actor,
    );

    await this.createRecord({
      propertyId: pid,
      module: 'channel-history',
      type: 'connect-channel',
      title: `Connected ${saved.name}`,
      status: 'Success',
      createdBy: actor.id,
      payload: { channelId: saved.id, channelName: saved.name },
    });

    return saved;
  }

  async refreshChannel(
    propertyId: string,
    channelId: string,
    actor: UserPayload,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const channel = await this.otaService.findChannelById(channelId, actor);
    if (channel.propertyId !== pid) throw new NotFoundException('Channel not found');
    return this.otaService.refreshChannel(channelId, actor);
  }

  async assignChannelMessage(
    propertyId: string,
    messageId: string,
    userId: string,
    dto: { assignee: string; note?: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    return this.createRecord({
      propertyId: pid,
      module: 'channel-message',
      type: 'assignment',
      title: `Assign ${messageId}`,
      status: 'Waiting',
      createdBy: userId,
      payload: {
        messageId,
        assignee: dto.assignee,
        note: dto.note || '',
      },
    });
  }

  async createMessageTemplate(
    propertyId: string,
    userId: string,
    dto: { title: string; content: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    return this.createRecord({
      propertyId: pid,
      module: 'channel-message-template',
      type: 'template',
      title: dto.title,
      status: 'Active',
      createdBy: userId,
      payload: { content: dto.content },
    });
  }

  async getMessageTemplates(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const records = await this.getRecords(pid, 'channel-message-template');
    return records.map((record) => ({
      id: record.id,
      title: record.title || 'Mẫu phản hồi',
      content: this.pickStringFromUnknown(record.payload, 'content') || '',
      status: record.status || 'Active',
      updatedAt: record.updatedAt,
    }));
  }

  async deleteMessageTemplate(
    propertyId: string,
    id: string,
    userId: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: {
        id,
        propertyId: pid,
        module: 'channel-message-template',
        isActive: true,
      },
    });
    if (!record) throw new NotFoundException('Message template not found');
    record.isActive = false;
    record.status = 'Deleted';
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);
    return { success: true };
  }

  async recalculateAllocation(propertyId: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);
    const data = await this.getChannelAllocation(pid);
    await this.createRecord({
      propertyId: pid,
      module: 'channel-allocation',
      type: 'recalculate',
      title: 'Allocation recalculated',
      status: 'Success',
      createdBy: userId,
      payload: { affectedRoomTypes: data.length },
    });
    return { affectedRoomTypes: data.length };
  }

  async upsertAllocationRule(
    propertyId: string,
    userId: string,
    dto: { roomTypeId: string; allocation: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const roomType = await this.roomTypeRepo.findOne({
      where: { id: dto.roomTypeId, propertyId: pid },
    });
    if (!roomType) throw new NotFoundException('Room type not found');

    return this.createRecord({
      propertyId: pid,
      module: 'channel-allocation',
      type: 'rule',
      title: `Allocation ${roomType.name}`,
      status: 'Optimizing',
      createdBy: userId,
      payload: {
        roomTypeId: roomType.id,
        roomTypeName: roomType.name,
        allocation: dto.allocation,
      },
    });
  }

  async exportChannelReviews(propertyId: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);
    const data = await this.getChannelReviews(pid);
    await this.createRecord({
      propertyId: pid,
      module: 'channel-review-export',
      type: 'export',
      title: 'Review export',
      status: 'Done',
      createdBy: userId,
      payload: { total: data.length },
    });
    return {
      generatedAt: new Date().toISOString(),
      total: data.length,
      items: data,
    };
  }

  async createReviewTemplate(
    propertyId: string,
    userId: string,
    dto: { title: string; content: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    return this.createRecord({
      propertyId: pid,
      module: 'channel-review-template',
      type: 'template',
      title: dto.title,
      status: 'Active',
      createdBy: userId,
      payload: { content: dto.content },
    });
  }

  async getReviewTemplates(propertyId?: string) {
    const pid = this.requirePropertyId(propertyId);
    const records = await this.getRecords(pid, 'channel-review-template');
    return records.map((record) => ({
      id: record.id,
      title: record.title || 'Mẫu phản hồi đánh giá',
      content: this.pickStringFromUnknown(record.payload, 'content') || '',
      status: record.status || 'Active',
      updatedAt: record.updatedAt,
    }));
  }

  async deleteReviewTemplate(
    propertyId: string,
    id: string,
    userId: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: {
        id,
        propertyId: pid,
        module: 'channel-review-template',
        isActive: true,
      },
    });
    if (!record) throw new NotFoundException('Review template not found');
    record.isActive = false;
    record.status = 'Deleted';
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);
    return { success: true };
  }

  private requirePricingPercent(value: unknown, field: string): number {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < PRICING_PERCENT_MIN ||
      value > PRICING_PERCENT_MAX
    ) {
      throw new BadRequestException(
        `${field} must be a number between ${PRICING_PERCENT_MIN} and ${PRICING_PERCENT_MAX}`,
      );
    }
    return value;
  }

  async simulateDynamicPricing(
    propertyId: string,
    userId: string,
    dto: { percent?: number },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const percent =
      dto.percent === undefined ? 0 : this.requirePricingPercent(dto.percent, 'percent');
    const record = await this.createRecord({
      propertyId: pid,
      module: 'dynamic-pricing',
      type: 'simulation',
      title: 'Pricing simulation',
      status: 'Ready',
      createdBy: userId,
      payload: { percent },
    });
    return { id: record.id, percent, status: record.status };
  }

  async applyDynamicPricing(
    propertyId: string,
    userId: string,
    dto: { roomTypeId: string; adjustmentPercent: number },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const adjustmentPercent = this.requirePricingPercent(
      dto.adjustmentPercent,
      'adjustmentPercent',
    );
    const roomType = await this.roomTypeRepo.findOne({
      where: { id: dto.roomTypeId, propertyId: pid },
    });
    if (!roomType) throw new NotFoundException('Room type not found');

    roomType.basePrice = Math.max(
      0,
      Math.round(toAmount(roomType.basePrice) * (1 + adjustmentPercent / 100)),
    );
    await this.roomTypeRepo.save(roomType);

    await this.createRecord({
      propertyId: pid,
      module: 'dynamic-pricing-apply',
      type: 'apply',
      title: `Apply pricing for ${roomType.name}`,
      status: 'Applied',
      createdBy: userId,
      payload: {
        roomTypeId: roomType.id,
        adjustmentPercent,
        newBasePrice: roomType.basePrice,
      },
    });

    return {
      roomTypeId: roomType.id,
      newBasePrice: roomType.basePrice,
      adjustmentPercent,
    };
  }

  async exportChannelHistory(propertyId: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);
    const items = await this.getChannelHistory(pid);
    await this.createRecord({
      propertyId: pid,
      module: 'channel-history',
      type: 'export',
      title: 'Channel history export',
      status: 'Done',
      createdBy: userId,
      payload: { total: items.length },
    });
    return {
      generatedAt: new Date().toISOString(),
      total: items.length,
      items,
    };
  }

  /**
   * Pulls reservations through the real Channex integration. Other channel types have
   * no sync API here, so they are recorded as "Not synced" instead of a fake success.
   */
  async resyncChannels(
    propertyId: string,
    actor: UserPayload,
    channelId?: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const channels = await this.otaChannelRepo.find({
      where: channelId
        ? { propertyId: pid, id: channelId }
        : { propertyId: pid, isActive: true },
    });
    if (channelId && channels.length === 0) {
      throw new NotFoundException('Channel not found');
    }

    const results: Array<{
      channelId: string;
      channelName: string;
      status: 'SUCCESS' | 'FAILED' | 'NOT_SUPPORTED';
      message?: string;
    }> = [];

    for (const channel of channels) {
      if (channel.type !== 'channex') {
        const message = `Manual re-sync is not supported for "${channel.type}" channels`;
        await this.createRecord({
          propertyId: pid,
          module: 'channel-history',
          type: 'resync',
          title: `Re-sync not performed: ${channel.name}`,
          status: 'Not synced',
          createdBy: actor.id,
          payload: { channelId: channel.id, channelName: channel.name, reason: message },
        });
        results.push({
          channelId: channel.id,
          channelName: channel.name,
          status: 'NOT_SUPPORTED',
          message,
        });
        continue;
      }

      try {
        // Writes its own PENDING → SUCCESS/FAILED sync log and updates lastSyncAt
        const outcome = await this.otaService.pullAndSyncReservations(channel.id, actor);
        const failedPart = outcome.failed > 0 ? `, ${outcome.failed} failed` : '';
        results.push({
          channelId: channel.id,
          channelName: channel.name,
          status: outcome.success ? 'SUCCESS' : 'FAILED',
          message: `${outcome.total} reservations (${outcome.created} created, ${outcome.updated} updated${failedPart})`,
        });
      } catch (error: unknown) {
        results.push({
          channelId: channel.id,
          channelName: channel.name,
          status: 'FAILED',
          message: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return {
      synced: results.filter((r) => r.status === 'SUCCESS').length,
      failed: results.filter((r) => r.status === 'FAILED').length,
      notSupported: results.filter((r) => r.status === 'NOT_SUPPORTED').length,
      results,
    };
  }

  async createRecurringExpense(
    propertyId: string,
    userId: string,
    dto: {
      title: string;
      amount: number;
      interval: string;
      nextDueDate: string;
      category?: string;
      description?: string;
    },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const expense = this.expenseRepo.create({
      propertyId: pid,
      title: dto.title,
      category: dto.category || 'Recurring',
      amount: dto.amount,
      description: dto.description || '',
      date: new Date(dto.nextDueDate),
      isRecurring: true,
      recurringInterval: dto.interval,
      isActive: true,
      code: `REC-${Date.now()}`,
    });
    const saved = await this.expenseRepo.save(expense);

    await this.createRecord({
      propertyId: pid,
      module: 'finance-recurring',
      type: 'create',
      title: saved.title || saved.category,
      status: 'Created',
      createdBy: userId,
      payload: { expenseId: saved.id },
    });

    return saved;
  }

  async updateRecurringExpense(
    propertyId: string,
    id: string,
    userId: string,
    dto: {
      title?: string;
      amount?: number;
      interval?: string;
      nextDueDate?: string;
      category?: string;
      description?: string;
      isActive?: boolean;
    },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const expense = await this.expenseRepo.findOne({
      where: { id, propertyId: pid, isRecurring: true },
    });
    if (!expense) throw new NotFoundException('Recurring expense not found');

    if (dto.title !== undefined) expense.title = dto.title.trim();
    if (dto.amount !== undefined) expense.amount = dto.amount;
    if (dto.interval !== undefined) expense.recurringInterval = dto.interval;
    if (dto.nextDueDate !== undefined) expense.date = new Date(dto.nextDueDate);
    if (dto.category !== undefined) expense.category = dto.category;
    if (dto.description !== undefined) expense.description = dto.description;
    if (dto.isActive !== undefined) expense.isActive = dto.isActive;

    const saved = await this.expenseRepo.save(expense);
    await this.createRecord({
      propertyId: pid,
      module: 'finance-recurring',
      type: 'update',
      title: saved.title || saved.category,
      status: saved.isActive ? 'Auto-pay' : 'Paused',
      createdBy: userId,
      payload: { expenseId: saved.id, isActive: saved.isActive },
    });

    return {
      id: saved.id,
      title: saved.title || saved.category,
      interval: saved.recurringInterval || 'monthly',
      nextDueDate: saved.date,
      amount: toAmount(saved.amount),
      isActive: saved.isActive,
      status: saved.isActive ? 'Auto-pay' : 'Paused',
    };
  }

  async deleteRecurringExpense(
    propertyId: string,
    id: string,
    userId: string,
  ) {
    const pid = this.requirePropertyId(propertyId);
    const result = await this.expenseRepo.delete({
      id,
      propertyId: pid,
      isRecurring: true,
    });
    if (!result.affected) {
      throw new NotFoundException('Recurring expense not found');
    }

    await this.createRecord({
      propertyId: pid,
      module: 'finance-recurring',
      type: 'delete',
      title: `Deleted ${id}`,
      status: 'Deleted',
      createdBy: userId,
      payload: { expenseId: id },
    });

    return { success: true };
  }

  async createEInvoice(
    propertyId: string,
    userId: string,
    dto: { customerName: string; total: number; bookingCode?: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const year = new Date().getFullYear();
    const bookingCode = dto.bookingCode || `${Date.now()}`.slice(-6);
    const invoiceNo = `INV-${year}-${bookingCode}`;

    const record = await this.createRecord({
      propertyId: pid,
      module: 'e-invoice',
      type: 'manual-invoice',
      title: invoiceNo,
      status: 'Pending sign',
      createdBy: userId,
      payload: {
        invoiceNo,
        customerName: dto.customerName,
        total: dto.total,
      },
    });

    return {
      id: record.id,
      invoiceNo,
      customerName: dto.customerName,
      total: dto.total,
      status: record.status,
      source: 'manual' as const,
      createdAt: record.createdAt,
    };
  }

  async updateEInvoice(
    propertyId: string,
    id: string,
    userId: string,
    dto: { status?: string; customerName?: string; total?: number },
  ) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: { id, propertyId: pid, module: 'e-invoice', isActive: true },
    });
    if (!record) throw new NotFoundException('E-invoice draft not found');

    const payload = { ...record.payload };
    if (dto.customerName !== undefined) payload.customerName = dto.customerName.trim();
    if (dto.total !== undefined) payload.total = dto.total;
    if (dto.status === 'Issued') {
      payload.issuedAt = new Date().toISOString();
      payload.issuedBy = userId;
    }
    record.payload = payload;
    if (dto.status !== undefined) record.status = dto.status;
    record.createdBy = userId;
    const saved = await this.portalRecordRepo.save(record);

    return {
      id: saved.id,
      invoiceNo:
        this.pickStringFromUnknown(saved.payload, 'invoiceNo') ||
        `INV-MANUAL-${saved.id.slice(0, 6)}`,
      customerName:
        this.pickStringFromUnknown(saved.payload, 'customerName') || 'Guest',
      total: this.pickNumberFromUnknown(saved.payload, 'total') || 0,
      status: saved.status || 'Pending sign',
      source: 'manual' as const,
      createdAt: saved.createdAt,
    };
  }

  async deleteEInvoice(propertyId: string, id: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);
    const record = await this.portalRecordRepo.findOne({
      where: { id, propertyId: pid, module: 'e-invoice', isActive: true },
    });
    if (!record) throw new NotFoundException('E-invoice draft not found');
    record.isActive = false;
    record.status = 'Deleted';
    record.createdBy = userId;
    await this.portalRecordRepo.save(record);
    return { success: true };
  }

  /** No e-invoice provider is integrated: report what is pending instead of faking a submit. */
  async syncEInvoices(propertyId: string, userId: string) {
    const pid = this.requirePropertyId(propertyId);
    const pending = await this.portalRecordRepo.count({
      where: {
        propertyId: pid,
        module: 'e-invoice',
        isActive: true,
        status: 'Pending sign',
      },
    });
    const pendingPayments = await this.paymentRepo.count({
      where: { propertyId: pid, status: PaymentStatus.COMPLETED },
    });
    const queuedTotal = pending + pendingPayments;

    await this.createRecord({
      propertyId: pid,
      module: 'e-invoice-sync',
      type: 'sync',
      title: 'E-invoice sync queued report',
      status: 'Not synced',
      createdBy: userId,
      payload: {
        pending,
        pendingPayments,
        queuedTotal,
        reason: 'No e-invoice provider configured',
      },
    });

    return {
      synced: 0,
      pending,
      pendingPayments,
      queuedTotal,
      message:
        queuedTotal > 0
          ? `Chưa tích hợp NCC HĐĐT: ghi nhận ${queuedTotal} hóa đơn đang chờ (${pending} hóa đơn nháp, ${pendingPayments} giao dịch thanh toán).`
          : 'Chưa tích hợp NCC HĐĐT; hiện không có hóa đơn nào đang chờ đồng bộ.',
    };
  }

  async updateAccountProfile(
    userId: string,
    dto: { name?: string; phone?: string; email?: string },
  ) {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    // phone/email are unique & nullable: an empty string clears the value
    const phone = dto.phone === undefined ? undefined : dto.phone.trim() || null;
    const email =
      dto.email === undefined ? undefined : dto.email.trim().toLowerCase() || null;
    for (const [field, value] of [
      ['phone', phone],
      ['email', email],
    ] as const) {
      if (!value || value === user[field]) continue;
      const taken = await this.userRepo.exists({
        where: { [field]: value, id: Not(userId) },
      });
      if (taken) throw new ConflictException(`This ${field} is already in use`);
    }

    if (dto.name !== undefined) user.name = dto.name.trim();
    if (phone !== undefined) user.phone = phone as string;
    if (email !== undefined) user.email = email;
    const saved = await this.userRepo.save(user);
    return {
      id: saved.id,
      name: saved.name,
      phone: saved.phone,
      email: saved.email,
      role: saved.role,
    };
  }

  /** UserService verifies the current password (incl. Google-only accounts) and history. */
  async updateAccountPassword(
    userId: string,
    dto: { currentPassword: string; newPassword: string },
  ) {
    await this.userService.changePassword(
      userId,
      dto.currentPassword,
      dto.newPassword,
    );
    return { success: true };
  }

  async logoutAllSessions(userId: string) {
    await this.userRepo.update(userId, { hashedRefreshToken: null });
    return { success: true };
  }

  async trackHelpSearch(
    propertyId: string | undefined,
    userId: string,
    dto: { query: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    return this.createRecord({
      propertyId: pid,
      module: 'help-search',
      type: 'search',
      title: dto.query,
      status: 'Done',
      createdBy: userId,
      payload: { query: dto.query },
    });
  }

  async trackGuideOpen(
    propertyId: string | undefined,
    userId: string,
    dto: { topic: string },
  ) {
    const pid = this.requirePropertyId(propertyId);
    return this.createRecord({
      propertyId: pid,
      module: 'help-guide',
      type: 'open-guide',
      title: dto.topic,
      status: 'Done',
      createdBy: userId,
      payload: { topic: dto.topic },
    });
  }

  async getHelpFaq(propertyId?: string) {
    const pid = propertyId || undefined;

    const failedSyncCount = pid
      ? await this.syncLogRepo
          .createQueryBuilder('log')
          .innerJoin('log.channel', 'channel')
          .where('channel.propertyId = :propertyId', { propertyId: pid })
          .andWhere('log.status = :status', { status: SyncStatus.FAILED })
          .getCount()
      : 0;

    const pendingBookings = pid
      ? await this.bookingRepo.count({
          where: { propertyId: pid, status: BookingStatus.PENDING },
        })
      : 0;

    return {
      faqs: [
        {
          question: 'Làm sao đồng bộ giá lên OTA?',
          answer:
            'Vào Channel Manager > Giá linh hoạt, chọn hạng phòng và bấm Áp dụng ngay để cập nhật giá cơ sở và đồng bộ kênh.',
        },
        {
          question: 'Vì sao booking mới không vào lịch?',
          answer:
            'Kiểm tra trạng thái kết nối kênh OTA trong Channel Manager > Danh sách kênh và bộ lọc property trên Dashboard.',
        },
        {
          question: 'Tạo tài khoản nhân viên ở đâu?',
          answer:
            'Vào Cài đặt > Người dùng (Settings > Users) để tạo tài khoản mới và phân quyền vai trò phù hợp.',
        },
        {
          question: 'Làm thế nào để phát hành hoặc xuất hóa đơn điện tử?',
          answer:
            'Vào Tài chính > Hóa đơn điện tử để tạo nháp hóa đơn, ký số phát hành nội bộ hoặc kiểm tra hàng chờ đồng bộ NCC.',
        },
      ],
      liveStats: {
        failedSyncCount,
        pendingBookings,
      },
    };
  }
}
