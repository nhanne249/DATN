import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OtaChannel } from '../entities/ota-channel.entity';
import {
  SyncLog,
  SyncDirection,
  SyncStatus,
} from '../entities/sync-log.entity';
import { ChannexBooking } from '../dto/ota.dto';

/** `POST /availability` value: number of rooms to sell for a room type over a date range. */
export interface ChannexAvailabilityValue {
  property_id: string;
  room_type_id: string;
  date_from: string;
  date_to: string;
  availability: number;
}

/** `POST /restrictions` value: rate / restrictions of a rate plan over a date range. */
export interface ChannexRestrictionValue {
  property_id: string;
  rate_plan_id: string;
  date_from: string;
  date_to: string;
  /** Decimal string ("200.00"), must be > 0 */
  rate?: string;
  min_stay_through?: number;
  closed_to_arrival?: boolean;
  closed_to_departure?: boolean;
  stop_sell?: boolean;
}

export interface ChannexPushResult {
  /** false when Channex rejected some values (HTTP 200 with `meta.warnings`) */
  success: boolean;
  values: number;
  warnings?: unknown[];
}

export const CHANNEX_PRODUCTION_URL = 'https://app.channex.io/api/v1';
export const CHANNEX_STAGING_URL = 'https://staging.channex.io/api/v1';

const REQUEST_TIMEOUT_MS = 15_000;
/** Channex caps pagination[limit] at 100 */
const PAGE_SIZE = 100;
const MAX_PAGES = 50;

type ChannexListResponse = {
  data?: unknown[];
  meta?: { page?: number; total?: number; limit?: number };
};
type ChannexSingleResponse = { data?: unknown };
type ChannexAriResponse = {
  data?: unknown;
  meta?: { message?: string; warnings?: unknown[] };
};

/** JSON:API resources ({ id, attributes }) → flat objects; flat objects are returned as-is. */
const flattenResource = (item: unknown): Record<string, unknown> => {
  const record = (item ?? {}) as Record<string, unknown>;
  const attributes = record.attributes;
  return attributes && typeof attributes === 'object'
    ? { ...(attributes as Record<string, unknown>), id: record.id }
    : record;
};

const parseBoolean = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
};

@Injectable()
export class ChannexService {
  private readonly logger = new Logger(ChannexService.name);
  private readonly globalApiKey: string;
  private readonly isSandbox: boolean;

  constructor(
    private readonly config: ConfigService,
    @InjectRepository(SyncLog)
    private readonly syncLogRepo: Repository<SyncLog>,
  ) {
    this.globalApiKey = this.config.get<string>('CHANNEX_API_KEY') ?? '';
    this.isSandbox = this.config.get<string>('CHANNEX_SANDBOX') === 'true';
  }

  // ============================================================
  // Private Helpers
  // ============================================================

  private credentialsOf(channel?: OtaChannel): Record<string, unknown> {
    const credentials = channel?.credentials as unknown;
    return credentials && typeof credentials === 'object'
      ? (credentials as Record<string, unknown>)
      : {};
  }

  /** Per-channel `credentials.sandbox` wins over CHANNEX_SANDBOX (staging vs production). */
  private usesSandbox(channel?: OtaChannel): boolean {
    return parseBoolean(this.credentialsOf(channel).sandbox) ?? this.isSandbox;
  }

  apiUrl(channel?: OtaChannel): string {
    return this.usesSandbox(channel)
      ? CHANNEX_STAGING_URL
      : CHANNEX_PRODUCTION_URL;
  }

  private resolveApiKey(channel: OtaChannel): string {
    const apiKey = this.credentialsOf(channel).apiKey;
    const key =
      (typeof apiKey === 'string' && apiKey.trim()) || this.globalApiKey;
    if (!key)
      throw new Error('Channex API Key not configured for this channel');
    return key;
  }

  resolveChannexPropertyId(channel: OtaChannel): string {
    const id = this.credentialsOf(channel).channexPropertyId;
    return typeof id === 'string' ? id.trim() : '';
  }

  private requireChannexPropertyId(channel: OtaChannel): string {
    const id = this.resolveChannexPropertyId(channel);
    if (!id)
      throw new Error('channexPropertyId is not configured for this channel');
    return id;
  }

  private buildHeaders(apiKey: string): Record<string, string> {
    return {
      'user-api-key': apiKey,
      'Content-Type': 'application/json',
    };
  }

  async request<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    endpoint: string,
    options: { apiKey: string; body?: unknown; channel?: OtaChannel },
  ): Promise<T> {
    const url = `${this.apiUrl(options.channel)}${endpoint}`;
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: this.buildHeaders(options.apiKey),
        body:
          options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new Error(
          `Channex API timed out after ${REQUEST_TIMEOUT_MS / 1000}s on ${method} ${endpoint}`,
        );
      }
      throw error;
    }

    if (!response.ok) {
      const text = await response.text();
      throw new Error(
        `Channex API error ${response.status} on ${method} ${endpoint}: ${text}`,
      );
    }

    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  /** GET a paginated list (pagination[page] from 1, pagination[limit] ≤ 100), flattened. */
  private async getAllPages(
    channel: OtaChannel,
    endpoint: string,
    filters: Record<string, string>,
  ): Promise<Record<string, unknown>[]> {
    const apiKey = this.resolveApiKey(channel);
    const items: Record<string, unknown>[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = new URLSearchParams({
        ...filters,
        'pagination[page]': String(page),
        'pagination[limit]': String(PAGE_SIZE),
      });
      const response = await this.request<ChannexListResponse>(
        'GET',
        `${endpoint}?${query.toString()}`,
        { apiKey, channel },
      );
      const pageItems = (response.data ?? []).map(flattenResource);
      items.push(...pageItems);

      const total = response.meta?.total;
      if (
        pageItems.length < PAGE_SIZE ||
        (typeof total === 'number' && page * PAGE_SIZE >= total)
      ) {
        break;
      }
      if (page === MAX_PAGES) {
        this.logger.warn(
          `Stopped paging ${endpoint} for channel ${channel.id} after ${page} pages`,
        );
      }
    }
    return items;
  }

  // ============================================================
  // ARI (Availability / Rates / Restrictions)
  // ============================================================

  /**
   * POSTs ARI values and records a sync log. Channex answers validation problems with HTTP 200
   * and the rejected values in `meta.warnings` — that is logged as FAILED, not SUCCESS.
   */
  private async pushAriValues(
    channel: OtaChannel,
    endpoint: '/availability' | '/restrictions',
    action: string,
    values: (ChannexAvailabilityValue | ChannexRestrictionValue)[],
    logDetails: Record<string, unknown> = {},
  ): Promise<ChannexPushResult> {
    const apiKey = this.resolveApiKey(channel);

    this.logger.log(
      `Pushing ${values.length} value(s) to Channex ${endpoint} for channel ${channel.id} (${this.usesSandbox(channel) ? 'staging' : 'production'})`,
    );

    const syncLog = await this.syncLogRepo.save(
      this.syncLogRepo.create({
        channelId: channel.id,
        action,
        direction: SyncDirection.PUSH,
        status: SyncStatus.PENDING,
        details: { ...logDetails, values },
      }),
    );

    const startTime = Date.now();
    try {
      const response = await this.request<ChannexAriResponse>(
        'POST',
        endpoint,
        {
          apiKey,
          channel,
          body: { values },
        },
      );
      const warnings = Array.isArray(response?.meta?.warnings)
        ? response.meta.warnings
        : [];

      syncLog.duration = Date.now() - startTime;
      if (warnings.length > 0) {
        syncLog.status = SyncStatus.FAILED;
        syncLog.details = {
          ...syncLog.details,
          error: `Channex rejected ${warnings.length} value(s)`,
          warnings,
        };
        this.logger.warn(
          `Channex ${endpoint} returned ${warnings.length} warning(s) for channel ${channel.id}: ${JSON.stringify(warnings).slice(0, 500)}`,
        );
      } else {
        syncLog.status = SyncStatus.SUCCESS;
      }
      await this.syncLogRepo.save(syncLog);

      return warnings.length > 0
        ? { success: false, values: values.length, warnings }
        : { success: true, values: values.length };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      syncLog.status = SyncStatus.FAILED;
      syncLog.details = { ...syncLog.details, error: message };
      syncLog.duration = Date.now() - startTime;
      await this.syncLogRepo.save(syncLog);
      this.logger.error(`Failed to push ${endpoint}: ${message}`);
      throw error;
    }
  }

  /** `POST /availability` — rooms to sell per room type and date range. */
  async pushAvailability(
    channel: OtaChannel,
    values: ChannexAvailabilityValue[],
    logDetails?: Record<string, unknown>,
  ): Promise<ChannexPushResult> {
    return this.pushAriValues(
      channel,
      '/availability',
      'PUSH_AVAILABILITY',
      values,
      logDetails,
    );
  }

  /** `POST /restrictions` — rates (and restrictions) per rate plan and date range. */
  async pushRestrictions(
    channel: OtaChannel,
    values: ChannexRestrictionValue[],
    logDetails?: Record<string, unknown>,
  ): Promise<ChannexPushResult> {
    return this.pushAriValues(
      channel,
      '/restrictions',
      'PUSH_RATES',
      values,
      logDetails,
    );
  }

  // ============================================================
  // Bookings
  // ============================================================

  /**
   * Bookings (latest revision of each) of the channel's Channex property, following pagination.
   * `filters` are extra Channex filters, e.g. { 'filter[departure_date][gte]': '2026-01-01' }.
   */
  async pullBookings(
    channel: OtaChannel,
    filters: Record<string, string> = {},
  ): Promise<ChannexBooking[]> {
    const channexPropertyId = this.requireChannexPropertyId(channel);
    this.logger.log(`Pulling bookings from Channex for channel ${channel.id}`);

    const items = await this.getAllPages(channel, '/bookings', {
      ...filters,
      'filter[property_id]': channexPropertyId,
    });
    // Defensive: never import another property's bookings even if the filter is ignored
    return items.filter(
      (item) => !item.property_id || item.property_id === channexPropertyId,
    );
  }

  /** `GET /bookings/:id` — current state (latest revision) of a booking. */
  async getBooking(
    channel: OtaChannel,
    bookingId: string,
  ): Promise<ChannexBooking> {
    const apiKey = this.resolveApiKey(channel);
    const response = await this.request<ChannexSingleResponse>(
      'GET',
      `/bookings/${encodeURIComponent(bookingId)}`,
      { apiKey, channel },
    );
    return flattenResource(response.data);
  }

  /** `GET /booking_revisions/:id` — a booking as of one revision (`booking_id` set). */
  async getBookingRevision(
    channel: OtaChannel,
    revisionId: string,
  ): Promise<ChannexBooking> {
    const apiKey = this.resolveApiKey(channel);
    const response = await this.request<ChannexSingleResponse>(
      'GET',
      `/booking_revisions/${encodeURIComponent(revisionId)}`,
      { apiKey, channel },
    );
    return flattenResource(response.data);
  }

  /** `GET /booking_revisions/feed` — unacknowledged revisions of the property, oldest first. */
  async pullBookingRevisionFeed(
    channel: OtaChannel,
  ): Promise<ChannexBooking[]> {
    const channexPropertyId = this.requireChannexPropertyId(channel);
    const items = await this.getAllPages(channel, '/booking_revisions/feed', {
      'filter[property_id]': channexPropertyId,
      'order[inserted_at]': 'asc',
    });
    return items.filter(
      (item) => !item.property_id || item.property_id === channexPropertyId,
    );
  }

  /** `POST /booking_revisions/:id/ack` — tells Channex the revision was imported. */
  async ackBookingRevision(
    channel: OtaChannel,
    revisionId: string,
  ): Promise<void> {
    const apiKey = this.resolveApiKey(channel);
    await this.request(
      'POST',
      `/booking_revisions/${encodeURIComponent(revisionId)}/ack`,
      {
        apiKey,
        channel,
      },
    );
  }

  // ============================================================
  // Properties
  // ============================================================

  async getProperties(): Promise<unknown> {
    if (!this.globalApiKey)
      throw new Error('CHANNEX_API_KEY is not set in environment');
    return this.request('GET', '/properties', { apiKey: this.globalApiKey });
  }
}
