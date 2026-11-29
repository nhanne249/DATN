import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from '../property/entities/property.entity';
import { WebsiteConfig } from './entities/website-config.entity';
import { PromotionDto, UpdateWebsiteConfigDto } from './dto/website.dto';

export interface WebsiteConfigResponse extends WebsiteConfig {
  slug: string;
  isPublished: boolean;
  hotelName: string;
  tagline: string;
  description: string;
  address: string;
  phone: string;
  email: string;
  logoUrl: string;
  bannerUrl: string;
  primaryColor: string;
  accentColor: string;
  amenities: string[];
  promotions: PromotionDto[];
  googleMapsUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  metaTitle: string;
  metaDescription: string;
}

const SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const HERO_FLAT_FIELDS = [
  'hotelName',
  'tagline',
  'description',
  'address',
  'phone',
  'email',
  'logoUrl',
  'bannerUrl',
  'primaryColor',
  'accentColor',
  'promotions',
  'metaTitle',
  'metaDescription',
] as const;

const SOCIAL_FLAT_FIELDS = [
  'googleMapsUrl',
  'facebookUrl',
  'instagramUrl',
] as const;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function pickString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function hasString(record: Record<string, unknown>, key: string): boolean {
  return typeof record[key] === 'string';
}

export function normalizeAmenities(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object' && 'title' in item) {
        const title = (item as { title?: unknown }).title;
        return typeof title === 'string' ? title.trim() : '';
      }
      return '';
    })
    .filter(Boolean);
}

export function sanitizePromotions(raw: unknown): PromotionDto[] {
  if (!Array.isArray(raw)) return [];
  const result: PromotionDto[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    const promo: PromotionDto = { title };
    if (typeof rec.description === 'string' && rec.description.trim()) {
      promo.description = rec.description.trim();
    }
    if (
      rec.discount !== undefined &&
      rec.discount !== null &&
      String(rec.discount).trim() !== ''
    ) {
      promo.discount = String(rec.discount).trim();
    }
    if (typeof rec.validUntil === 'string' && rec.validUntil.trim()) {
      promo.validUntil = rec.validUntil.trim();
    }
    result.push(promo);
  }
  return result;
}

@Injectable()
export class WebsiteService {
  constructor(
    @InjectRepository(WebsiteConfig)
    private readonly configRepo: Repository<WebsiteConfig>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  private async findOrCreateConfig(propertyId: string): Promise<WebsiteConfig> {
    let config = await this.configRepo.findOne({ where: { propertyId } });
    if (!config) {
      // Create default config if not exists
      config = this.configRepo.create({
        propertyId,
        domain: '',
        theme: 'default',
        heroSection: { title: 'Welcome', subtitle: 'Book your stay' },
        features: [],
        socialLinks: {},
      });
      await this.configRepo.save(config);
    }
    return config;
  }

  private toWebsiteConfigResponse(
    config: WebsiteConfig,
    property: Property | null,
  ): WebsiteConfigResponse {
    const hero = asRecord(config.heroSection);
    const social = asRecord(config.socialLinks);

    return {
      ...config,
      slug: property?.slug ?? '',
      isPublished: config.isActive ?? true,
      hotelName: hasString(hero, 'title')
        ? pickString(hero, 'title')
        : (property?.name ?? ''),
      tagline: pickString(hero, 'subtitle'),
      description: pickString(hero, 'description'),
      address: hasString(hero, 'address')
        ? pickString(hero, 'address')
        : (property?.address ?? ''),
      phone: hasString(hero, 'phone')
        ? pickString(hero, 'phone')
        : (property?.phone ?? ''),
      email: hasString(hero, 'email')
        ? pickString(hero, 'email')
        : (property?.email ?? ''),
      logoUrl: hasString(hero, 'logoUrl')
        ? pickString(hero, 'logoUrl')
        : (property?.logo ?? ''),
      bannerUrl:
        pickString(hero, 'bannerUrl') || pickString(hero, 'imageUrl'),
      primaryColor: pickString(hero, 'primaryColor') || '#2563eb',
      accentColor: pickString(hero, 'accentColor') || '#10b981',
      amenities: normalizeAmenities(config.features),
      promotions: sanitizePromotions(hero.promotions),
      googleMapsUrl:
        pickString(social, 'googleMapsUrl') || pickString(social, 'googleMaps'),
      facebookUrl:
        pickString(social, 'facebookUrl') || pickString(social, 'facebook'),
      instagramUrl:
        pickString(social, 'instagramUrl') || pickString(social, 'instagram'),
      metaTitle: pickString(hero, 'metaTitle'),
      metaDescription: pickString(hero, 'metaDescription'),
    };
  }

  async getConfig(propertyId: string): Promise<WebsiteConfigResponse> {
    const [config, property] = await Promise.all([
      this.findOrCreateConfig(propertyId),
      this.propertyRepo.findOne({ where: { id: propertyId } }),
    ]);
    return this.toWebsiteConfigResponse(config, property);
  }

  async updateConfig(
    propertyId: string,
    dto: UpdateWebsiteConfigDto,
  ): Promise<WebsiteConfigResponse> {
    const config = await this.findOrCreateConfig(propertyId);
    const changes: Partial<WebsiteConfig> = {};

    if (dto.domain !== undefined) {
      changes.domain = await this.assertDomainAvailable(propertyId, dto.domain);
    }
    if (dto.theme !== undefined) {
      changes.theme = dto.theme;
    }
    if (dto.isPublished !== undefined) {
      changes.isActive = dto.isPublished;
    } else if (dto.isActive !== undefined) {
      changes.isActive = dto.isActive;
    }

    const hasHeroFlatFields = HERO_FLAT_FIELDS.some(
      (field) => dto[field] !== undefined,
    );
    if (dto.heroSection !== undefined || hasHeroFlatFields) {
      const nextHero: Record<string, unknown> = {
        ...asRecord(config.heroSection),
        ...(dto.heroSection !== undefined ? asRecord(dto.heroSection) : {}),
      };
      if (dto.hotelName !== undefined) nextHero.title = dto.hotelName;
      if (dto.tagline !== undefined) nextHero.subtitle = dto.tagline;
      if (dto.description !== undefined) nextHero.description = dto.description;
      if (dto.address !== undefined) nextHero.address = dto.address;
      if (dto.phone !== undefined) nextHero.phone = dto.phone;
      if (dto.email !== undefined) nextHero.email = dto.email;
      if (dto.logoUrl !== undefined) nextHero.logoUrl = dto.logoUrl;
      if (dto.bannerUrl !== undefined) nextHero.bannerUrl = dto.bannerUrl;
      if (dto.primaryColor !== undefined) {
        nextHero.primaryColor = dto.primaryColor;
      }
      if (dto.accentColor !== undefined) nextHero.accentColor = dto.accentColor;
      if (dto.promotions !== undefined) {
        nextHero.promotions = sanitizePromotions(dto.promotions);
      }
      if (dto.metaTitle !== undefined) nextHero.metaTitle = dto.metaTitle;
      if (dto.metaDescription !== undefined) {
        nextHero.metaDescription = dto.metaDescription;
      }
      changes.heroSection = nextHero;
    }

    if (dto.amenities !== undefined) {
      changes.features = dto.amenities.map((a) => a.trim()).filter(Boolean);
    } else if (dto.features !== undefined) {
      changes.features = dto.features;
    }

    const hasSocialFlatFields = SOCIAL_FLAT_FIELDS.some(
      (field) => dto[field] !== undefined,
    );
    if (dto.socialLinks !== undefined || hasSocialFlatFields) {
      const nextSocial: Record<string, unknown> = {
        ...asRecord(config.socialLinks),
        ...(dto.socialLinks !== undefined ? asRecord(dto.socialLinks) : {}),
      };
      if (dto.googleMapsUrl !== undefined) {
        nextSocial.googleMapsUrl = dto.googleMapsUrl;
      }
      if (dto.facebookUrl !== undefined) {
        nextSocial.facebookUrl = dto.facebookUrl;
      }
      if (dto.instagramUrl !== undefined) {
        nextSocial.instagramUrl = dto.instagramUrl;
      }
      changes.socialLinks = nextSocial;
    }

    if (dto.slug !== undefined) {
      await this.updatePropertySlugIfChanged(propertyId, dto.slug);
    }

    if (Object.keys(changes).length > 0) {
      await this.configRepo.update(config.id, changes);
    }
    return this.getConfig(propertyId);
  }

  private async updatePropertySlugIfChanged(
    propertyId: string,
    rawSlug: string,
  ): Promise<void> {
    const normalizedSlug = rawSlug.trim().toLowerCase();
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property || normalizedSlug === (property.slug ?? '')) {
      return;
    }
    if (
      !normalizedSlug ||
      normalizedSlug.length > 100 ||
      !SLUG_REGEX.test(normalizedSlug)
    ) {
      throw new BadRequestException(
        'Slug chỉ được chứa chữ cái thường, số và dấu gạch ngang (ví dụ: my-hotel)',
      );
    }
    const taken = await this.propertyRepo
      .createQueryBuilder('property')
      .where('LOWER(property.slug) = :slug', { slug: normalizedSlug })
      .andWhere('property.id <> :propertyId', { propertyId })
      .getExists();
    if (taken) {
      throw new ConflictException(
        `Slug "${normalizedSlug}" đã được sử dụng bởi cơ sở khác`,
      );
    }
    await this.propertyRepo.update(property.id, { slug: normalizedSlug });
  }

  /**
   * Normalises a custom domain ('https://Hotel.vn/' → 'hotel.vn') and refuses one that another
   * property already uses — the public site resolves a domain to a single property.
   */
  private async assertDomainAvailable(
    propertyId: string,
    raw: string,
  ): Promise<string> {
    const domain = normalizeDomain(raw);
    if (!domain) return '';
    if (domain.length > 253 || !HOSTNAME.test(domain)) {
      throw new BadRequestException(`"${raw}" is not a valid domain name`);
    }
    const taken = await this.configRepo
      .createQueryBuilder('config')
      .where('LOWER(config.domain) = :domain', { domain })
      .andWhere('config.propertyId <> :propertyId', { propertyId })
      .getExists();
    if (taken) {
      throw new ConflictException(
        `The domain ${domain} is already used by another property`,
      );
    }
    return domain;
  }
}

/** host[:port] made of letters, digits, dots and hyphens. */
const HOSTNAME =
  /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;

export function normalizeDomain(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/\.$/, '');
}
