import { BadRequestException } from '@nestjs/common';
import { PublicService } from './public.service';
import { pickFreeRooms } from '../booking/room-availability';
import { addDaysToKey } from '../booking/booking-helpers';
import { vnToday } from '../common/utils/date.util';
import { Guest } from '../guest/entities/guest.entity';

jest.mock('../booking/room-availability', () => ({
  ...jest.requireActual('../booking/room-availability'),
  pickFreeRooms: jest.fn(),
}));

describe('PublicService.createPublicBooking', () => {
  const property = {
    id: 'property-1',
    checkInTime: '14:00',
    checkOutTime: '12:00',
  };
  const roomType = {
    id: 'rt-1',
    name: 'Deluxe',
    basePrice: 1000000,
    maxAdults: 2,
    maxChildren: 1,
  };
  const manager = {
    findOne: jest.fn(),
    create: jest.fn((_entity: unknown, value: object) => ({ ...value })),
    save: jest.fn((value: object) =>
      Promise.resolve({ id: 'guest-new', ...value }),
    ),
  };
  const dataSource = {
    transaction: jest.fn((work: (m: typeof manager) => unknown) =>
      Promise.resolve(work(manager)),
    ),
  };
  const bookingService = {
    insertBooking: jest.fn((_m: unknown, input: { bookingCode: string }) =>
      Promise.resolve({
        id: 'booking-1',
        bookingCode: input.bookingCode,
        status: 'PENDING',
      }),
    ),
  };
  const roomTypeRepo = { findOne: jest.fn(() => Promise.resolve(roomType)) };
  const service = new PublicService(
    bookingService as any,
    dataSource as any,
    {} as any,
    roomTypeRepo as any,
    {} as any,
  );

  const checkIn = addDaysToKey(vnToday(), 10);
  const dto = {
    roomTypeId: 'rt-1',
    checkIn,
    checkOut: addDaysToKey(checkIn, 2),
    guestName: 'Nguyen Van Y',
    guestPhone: '0909 000 111',
    guestEmail: 'x@a.vn',
    adults: 2,
  };

  const insertedInput = () =>
    bookingService.insertBooking.mock.calls[0][1] as unknown as {
      guestId: string;
      notes?: string;
      adults: number;
    };

  beforeEach(() => {
    jest.clearAllMocks();
    jest
      .spyOn(service as any, 'resolvePropertyBySlug')
      .mockResolvedValue({ property, config: null });
    (pickFreeRooms as jest.Mock).mockResolvedValue([
      { id: 'room-101', roomNumber: '101' },
    ]);
  });

  it('refuses more guests than the room type fits', async () => {
    await expect(
      service.createPublicBooking('hotel', { ...dto, adults: 3 }),
    ).rejects.toThrow('Deluxe fits at most 2 adult(s) and 1 child(ren)');
    await expect(
      service.createPublicBooking('hotel', { ...dto, children: 2 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('creates a new guest when only the e-mail matches someone else', async () => {
    manager.findOne.mockResolvedValue(null); // no guest with this phone
    await service.createPublicBooking('hotel', dto);

    expect(manager.findOne).toHaveBeenCalledTimes(1);
    expect(manager.findOne).toHaveBeenCalledWith(Guest, {
      where: { propertyId: 'property-1', phone: '0909000111' },
    });
    expect(manager.create).toHaveBeenCalledWith(Guest, {
      propertyId: 'property-1',
      name: 'Nguyen Van Y',
      phone: '0909000111',
      email: 'x@a.vn',
    });
    expect(insertedInput()).toMatchObject({ guestId: 'guest-new', adults: 2 });
  });

  it('reuses the guest matched by phone and keeps the booker details in the notes', async () => {
    manager.findOne.mockResolvedValue({
      id: 'guest-x',
      name: 'Tran Thi X',
      phone: '0909000111',
      email: 'x@a.vn',
    });
    await service.createPublicBooking('hotel', {
      ...dto,
      notes: 'Late arrival',
    });

    expect(manager.save).not.toHaveBeenCalled();
    expect(insertedInput().guestId).toBe('guest-x');
    expect(insertedInput().notes).toBe(
      'Late arrival\n[Website] Người đặt: Nguyen Van Y · x@a.vn',
    );
  });

  it('adds no note when the booker is the matched guest', async () => {
    manager.findOne.mockResolvedValue({
      id: 'guest-y',
      name: 'nguyen van y',
      phone: '0909000111',
      email: 'X@A.vn',
    });
    await service.createPublicBooking('hotel', dto);
    expect(insertedInput().notes).toBeUndefined();
  });
});

describe('PublicService.getPublicConfig', () => {
  const roomTypeRepo = { find: jest.fn() };
  const service = new PublicService(
    {} as any,
    {} as any,
    {} as any,
    roomTypeRepo as any,
    {} as any,
  );

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns filtered promotions, contact/social fields, and real room/amenity stats', async () => {
    jest.spyOn(service as any, 'resolvePropertyBySlug').mockResolvedValue({
      property: {
        id: 'property-1',
        name: 'Phuong Nam',
        slug: 'phuong-nam',
        phone: '0281111222',
        email: 'prop@hotel.vn',
        address: '100 Nguyen Hue',
        logo: '/prop-logo.png',
        checkInTime: '14:00',
        checkOutTime: '12:00',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
      },
      config: {
        id: 'cfg-1',
        propertyId: 'property-1',
        isActive: true,
        heroSection: {
          title: 'Khach San Phuong Nam',
          subtitle: 'Nghi duong',
          address: '123 Nguyen Hue',
          logoUrl: '/custom-logo.png',
          bannerUrl: '/banner.jpg',
          promotions: [
            { title: 'Valid Promo', description: 'Save 20%', discount: '20', validUntil: '2026-12-31' },
            { title: '   ', description: 'Invalid empty title' },
            { title: 'Bad Date Promo', validUntil: 'not-a-date' },
            null,
          ],
        },
        features: ['Wifi', { title: 'Pool' }, ''],
        socialLinks: {
          facebookUrl: 'https://fb.com/pn',
          instagram: 'https://ig.com/pn',
        },
      },
    });

    roomTypeRepo.find.mockResolvedValue([
      {
        id: 'rt-1',
        rooms: [
          { id: 'r1', status: 'AVAILABLE' },
          { id: 'r2', status: 'OCCUPIED' },
          { id: 'r3', status: 'MAINTENANCE' },
        ],
      },
      {
        id: 'rt-2',
        rooms: [
          { id: 'r4', status: 'CLEANING' },
          { id: 'r5', status: 'BLOCKED' },
        ],
      },
    ]);

    const result = await service.getPublicConfig('phuong-nam');

    expect(result.promotions).toEqual([
      { title: 'Valid Promo', description: 'Save 20%', discount: 20, validUntil: '2026-12-31' },
      { title: 'Bad Date Promo' },
    ]);
    expect(result.address).toBe('123 Nguyen Hue');
    expect(result.phone).toBe('0281111222');
    expect(result.email).toBe('prop@hotel.vn');
    expect(result.logoUrl).toBe('/custom-logo.png');
    expect(result.amenities).toEqual(['Wifi', 'Pool']);
    expect(result.socialLinks).toEqual({
      facebookUrl: 'https://fb.com/pn',
      instagramUrl: 'https://ig.com/pn',
    });
    expect(result.stats).toEqual({
      totalRooms: 3,
      roomTypesCount: 2,
      amenitiesCount: 2,
    });
  });
});
