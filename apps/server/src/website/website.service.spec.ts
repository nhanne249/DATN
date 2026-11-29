import { BadRequestException, ConflictException, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Property } from '../property/entities/property.entity';
import { UpdateWebsiteConfigDto } from './dto/website.dto';
import { normalizeDomain, WebsiteService } from './website.service';
import { WebsiteConfig } from './entities/website-config.entity';

describe('WebsiteService', () => {
  let service: WebsiteService;
  const configRepo = {
    findOne: jest.fn(),
    create: jest.fn((value: unknown) => value),
    save: jest.fn((value: unknown) => Promise.resolve(value)),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const propertyRepo = {
    findOne: jest.fn(),
    update: jest.fn(),
    createQueryBuilder: jest.fn(),
  };
  const domainTaken = (taken: boolean) => {
    const qb = {
      where: jest.fn(() => qb),
      andWhere: jest.fn(() => qb),
      getExists: jest.fn(() => Promise.resolve(taken)),
    };
    configRepo.createQueryBuilder.mockReturnValue(qb);
    return qb;
  };
  const slugTaken = (taken: boolean) => {
    const qb = {
      where: jest.fn(() => qb),
      andWhere: jest.fn(() => qb),
      getExists: jest.fn(() => Promise.resolve(taken)),
    };
    propertyRepo.createQueryBuilder.mockReturnValue(qb);
    return qb;
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    propertyRepo.findOne.mockResolvedValue({
      id: 'property-1',
      name: 'Hotel A',
      slug: 'hotel-a',
      address: '123 Le Loi',
      phone: '0909000111',
      email: 'a@hotel.vn',
      logo: '/logo.png',
    });
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebsiteService,
        { provide: getRepositoryToken(WebsiteConfig), useValue: configRepo },
        { provide: getRepositoryToken(Property), useValue: propertyRepo },
      ],
    }).compile();

    service = module.get<WebsiteService>(WebsiteService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('creates a default config the first time a property asks for it', async () => {
    configRepo.findOne.mockResolvedValue(null);

    const config = await service.getConfig('property-1');

    expect(configRepo.save).toHaveBeenCalledTimes(1);
    expect(config).toMatchObject({
      propertyId: 'property-1',
      theme: 'default',
      slug: 'hotel-a',
      isPublished: true,
    });
  });

  it('returns the stored config flattened with property fallbacks when it exists', async () => {
    configRepo.findOne.mockResolvedValue({
      id: 'cfg-1',
      propertyId: 'property-1',
      isActive: false,
      heroSection: {
        title: 'Sunset Resort',
        subtitle: 'Beachfront stay',
        description: 'Great view',
        bannerUrl: '/banner.jpg',
        primaryColor: '#111111',
        accentColor: '#222222',
        promotions: [{ title: 'Summer Sale', discount: '20', validUntil: '2026-12-31' }],
        metaTitle: 'Sunset Meta',
        metaDescription: 'Best resort',
      },
      features: ['Wifi', { title: 'Pool' }],
      socialLinks: {
        facebookUrl: 'https://fb.com/sunset',
        instagram: 'https://ig.com/sunset',
        googleMapsUrl: 'https://maps.google.com/?q=sunset',
      },
    });

    await expect(service.getConfig('property-1')).resolves.toMatchObject({
      id: 'cfg-1',
      propertyId: 'property-1',
      slug: 'hotel-a',
      isPublished: false,
      hotelName: 'Sunset Resort',
      tagline: 'Beachfront stay',
      description: 'Great view',
      address: '123 Le Loi',
      phone: '0909000111',
      email: 'a@hotel.vn',
      logoUrl: '/logo.png',
      bannerUrl: '/banner.jpg',
      primaryColor: '#111111',
      accentColor: '#222222',
      amenities: ['Wifi', 'Pool'],
      promotions: [{ title: 'Summer Sale', discount: '20', validUntil: '2026-12-31' }],
      facebookUrl: 'https://fb.com/sunset',
      instagramUrl: 'https://ig.com/sunset',
      googleMapsUrl: 'https://maps.google.com/?q=sunset',
      metaTitle: 'Sunset Meta',
      metaDescription: 'Best resort',
    });
    expect(configRepo.save).not.toHaveBeenCalled();
  });

  describe('flat config updates and slug', () => {
    beforeEach(() =>
      configRepo.findOne.mockResolvedValue({
        id: 'cfg-1',
        propertyId: 'property-1',
        isActive: false,
        heroSection: { title: 'Old' },
        features: [],
        socialLinks: {},
      }),
    );

    it('stores flat WebsitePage fields in WebsiteConfig columns and updates Property.slug', async () => {
      slugTaken(false);
      await service.updateConfig('property-1', {
        slug: 'new-hotel-slug',
        isPublished: true,
        hotelName: 'New Hotel',
        tagline: 'Luxury',
        description: 'Desc',
        address: '456 Nguyen Hue',
        phone: '0281234567',
        email: 'hi@newhotel.vn',
        logoUrl: '/api/uploads/logo.png',
        bannerUrl: '/api/uploads/banner.png',
        primaryColor: '#2563eb',
        accentColor: '#10b981',
        amenities: ['Wifi', 'Spa'],
        promotions: [{ title: 'Early Bird', description: 'Book early', discount: '15', validUntil: '2027-01-01' }],
        googleMapsUrl: 'https://maps.google.com/?q=1',
        facebookUrl: 'https://fb.com/newhotel',
        instagramUrl: 'https://ig.com/newhotel',
        metaTitle: 'New Hotel SEO',
        metaDescription: 'SEO Desc',
      });

      expect(propertyRepo.update).toHaveBeenCalledWith('property-1', {
        slug: 'new-hotel-slug',
      });
      expect(configRepo.update).toHaveBeenCalledWith('cfg-1', {
        isActive: true,
        features: ['Wifi', 'Spa'],
        heroSection: {
          title: 'New Hotel',
          subtitle: 'Luxury',
          description: 'Desc',
          address: '456 Nguyen Hue',
          phone: '0281234567',
          email: 'hi@newhotel.vn',
          logoUrl: '/api/uploads/logo.png',
          bannerUrl: '/api/uploads/banner.png',
          primaryColor: '#2563eb',
          accentColor: '#10b981',
          promotions: [{ title: 'Early Bird', description: 'Book early', discount: '15', validUntil: '2027-01-01' }],
          metaTitle: 'New Hotel SEO',
          metaDescription: 'SEO Desc',
        },
        socialLinks: {
          googleMapsUrl: 'https://maps.google.com/?q=1',
          facebookUrl: 'https://fb.com/newhotel',
          instagramUrl: 'https://ig.com/newhotel',
        },
      });
    });

    it('rejects invalid or duplicate slugs', async () => {
      await expect(
        service.updateConfig('property-1', { slug: 'bad slug!' }),
      ).rejects.toBeInstanceOf(BadRequestException);

      slugTaken(true);
      await expect(
        service.updateConfig('property-1', { slug: 'taken-slug' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(propertyRepo.update).not.toHaveBeenCalled();
    });

    it('keeps all flat fields through ValidationPipe whitelist', async () => {
      const pipe = new ValidationPipe({ transform: true, whitelist: true });
      const payload = {
        slug: 'my-hotel',
        isPublished: true,
        hotelName: 'Hotel',
        tagline: 'Tag',
        description: 'Desc',
        address: 'Addr',
        phone: '0123',
        email: '',
        logoUrl: '/api/uploads/logo.png',
        bannerUrl: '/api/uploads/banner.png',
        primaryColor: '#2563eb',
        accentColor: '#10b981',
        amenities: ['Wifi'],
        promotions: [{ title: 'Promo', description: '', discount: '', validUntil: '' }],
        googleMapsUrl: '',
        facebookUrl: '',
        instagramUrl: '',
        metaTitle: 'Meta',
        metaDescription: 'Meta desc',
      };

      const transformed = (await pipe.transform(payload, {
        type: 'body',
        metatype: UpdateWebsiteConfigDto,
      })) as UpdateWebsiteConfigDto;

      for (const key of Object.keys(payload) as Array<keyof typeof payload>) {
        if (key === 'promotions') continue;
        expect(transformed[key]).toEqual(payload[key]);
      }
      expect(transformed.promotions?.[0].title).toBe('Promo');
      expect(transformed.promotions?.[0].discount).toBeUndefined();
    });
  });

  describe('custom domain', () => {
    beforeEach(() =>
      configRepo.findOne.mockResolvedValue({
        id: 'cfg-1',
        propertyId: 'property-1',
      }),
    );

    it('normalises the domain before saving it', async () => {
      domainTaken(false);
      await service.updateConfig('property-1', {
        domain: ' https://Hotel-A.vn/booking ',
      });
      expect(configRepo.update).toHaveBeenCalledWith('cfg-1', {
        domain: 'hotel-a.vn',
      });
    });

    it('refuses a domain another property already uses', async () => {
      const qb = domainTaken(true);
      await expect(
        service.updateConfig('property-1', { domain: 'hotel-b.vn' }),
      ).rejects.toThrow('already used by another property');
      expect(qb.andWhere).toHaveBeenCalledWith(
        'config.propertyId <> :propertyId',
        { propertyId: 'property-1' },
      );
      expect(configRepo.update).not.toHaveBeenCalled();
    });

    it('rejects garbage and lets the domain be cleared', async () => {
      await expect(
        service.updateConfig('property-1', { domain: 'not a domain' }),
      ).rejects.toThrow('is not a valid domain name');
      await service.updateConfig('property-1', { domain: '  ' });
      expect(configRepo.update).toHaveBeenCalledWith('cfg-1', { domain: '' });
      expect(configRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('keeps ports and strips trailing dots', () => {
      expect(normalizeDomain('LOCALHOST:3002')).toBe('localhost:3002');
      expect(normalizeDomain('hotel.vn.')).toBe('hotel.vn');
    });
  });
});
