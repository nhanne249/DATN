import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Property } from './property/entities/property.entity';
import { User } from './user/entities/user.entity';
import { RoomType, RoomTypeKind } from './room/entities/room-type.entity';
import { Room, RoomStatus } from './room/entities/room.entity';
import { Service, PricingMode } from './booking/entities/service.entity';
import { Guest } from './guest/entities/guest.entity';
import { Booking, BookingStatus } from './booking/entities/booking.entity';
import { BookingRoom } from './booking/entities/booking-room.entity';
import { Payment, PaymentMethod, PaymentStatus } from './booking/entities/payment.entity';
import { ServiceUsage } from './booking/entities/service-usage.entity';
import { Expense } from './finance/entities/expense.entity';
import { Task, TaskType, TaskStatus } from './task/entities/task.entity';
import { BookingSource } from './settings/entities/booking-source.entity';
import { PaymentMethod as PaymentMethodEntity } from './settings/entities/payment-method.entity';
import { BankAccount } from './settings/entities/bank-account.entity';
import { Label } from './settings/entities/label.entity';
import { Category } from './settings/entities/category.entity';
import { OtaChannel } from './ota/entities/ota-channel.entity';
import { OtaMapping } from './ota/entities/ota-mapping.entity';
import { SyncLog, SyncDirection, SyncStatus } from './ota/entities/sync-log.entity';
import { MinibarItem } from './minibar/entities/minibar-item.entity';
import { LaundryOrder, LaundryStatus } from './laundry/entities/laundry-order.entity';
import { LaundryOrderItem } from './laundry/entities/laundry-order-item.entity';
import { InventoryItem } from './inventory/entities/inventory-item.entity';
import { Vehicle, VehicleType, VehicleStatus } from './rental/entities/vehicle.entity';
import { VehicleRental, RentalStatus } from './rental/entities/vehicle-rental.entity';
import { WebsiteConfig } from './website/entities/website-config.entity';
import { PrintTemplate } from './settings/entities/print-template.entity';
import { ROLE } from './user/enum/role';
import * as bcrypt from 'bcrypt';
import { addDays, subDays, format } from 'date-fns';

function rnd<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
}

@Injectable()
export class SeedService implements OnApplicationBootstrap {
    private readonly logger = new Logger(SeedService.name);

    constructor(private readonly dataSource: DataSource) { }

    async onApplicationBootstrap() {
        this.logger.log('🌱 [SEED] onApplicationBootstrap triggered');
        const skipSeed = process.env.SEED_SKIP === 'true';
        if (skipSeed) {
            this.logger.log('[SEED] Skipped (SEED_SKIP=true)');
            return;
        }

        try {
            this.logger.log('[SEED] Calling seed()...');
            await this.seed();
            this.logger.log('[SEED] seed() completed successfully');
        } catch (err) {
            this.logger.error('[SEED] seed() FAILED:', err);
        }
    }

    private async seed() {
        this.logger.log('[SEED] Starting seed process...');
        const propertyRepo = this.dataSource.getRepository(Property);
        const userRepo = this.dataSource.getRepository(User);
        this.logger.log('[SEED] Repositories initialized');
        const roomTypeRepo = this.dataSource.getRepository(RoomType);
        const roomRepo = this.dataSource.getRepository(Room);
        const serviceRepo = this.dataSource.getRepository(Service);
        const guestRepo = this.dataSource.getRepository(Guest);
        const bookingRepo = this.dataSource.getRepository(Booking);
        const bookingRoomRepo = this.dataSource.getRepository(BookingRoom);
        const paymentRepo = this.dataSource.getRepository(Payment);
        const serviceUsageRepo = this.dataSource.getRepository(ServiceUsage);
        const expenseRepo = this.dataSource.getRepository(Expense);
        const taskRepo = this.dataSource.getRepository(Task);
        const sourceRepo = this.dataSource.getRepository(BookingSource);
        const paymentMethodRepo = this.dataSource.getRepository(PaymentMethodEntity);
        const bankAccountRepo = this.dataSource.getRepository(BankAccount);
        const labelRepo = this.dataSource.getRepository(Label);
        const categoryRepo = this.dataSource.getRepository(Category);

        this.logger.log('Seeding/updating demo data...');

        // ── Property (upsert) ──
        let property = await propertyRepo.findOne({ where: { slug: 'phuong-nam' } });
        if (property) {
            property = await propertyRepo.save({ ...property, name: 'Khách sạn Phương Nam', phone: '0283456789', email: 'info@phuongnam.vn', address: '123 Nguyễn Huệ, Quận 1, TP.HCM', status: 'active' });
        } else {
            property = await propertyRepo.save(propertyRepo.create({ name: 'Khách sạn Phương Nam', slug: 'phuong-nam', phone: '0283456789', email: 'info@phuongnam.vn', address: '123 Nguyễn Huệ, Quận 1, TP.HCM', checkInTime: '14:00', checkOutTime: '12:00', timezone: 'Asia/Ho_Chi_Minh', currency: 'VND', status: 'active' }));
        }
        const pid = property.id;
        this.logger.log(`  ✓ Property: ${property.name} (${pid})`);

        // ── Admin user (upsert) ──
        const adminHash = await bcrypt.hash('Admin123@', 10);
        let adminUser = await userRepo.findOne({ where: { username: 'admin', role: ROLE.ADMIN } });
        if (adminUser) {
            adminUser = await userRepo.save({ ...adminUser, password: adminHash, name: 'Super Admin', phone: '+84999999999' });
        } else {
            adminUser = await userRepo.save(userRepo.create({ username: 'admin', phone: '+84999999999', name: 'Super Admin', password: adminHash, role: ROLE.ADMIN }));
        }
        this.logger.log(`  ✓ Admin user: ${adminUser.username}`);
        propertyId: pid,
        }));
        this.logger.log(`  ✓ Admin user assigned to property`);

// ── Manager, FrontDesk, Housekeeping (upsert) ──
const staffUsers = [
    { username: 'manager', phone: '+84900000001', name: 'Nguyễn Văn Quản', hash: await bcrypt.hash('Manager123@', 10) },
    { username: 'frontdesk', phone: '+84900000002', name: 'Trần Thị Lễ Tân', hash: await bcrypt.hash('Front123@', 10) },
    { username: 'housekeeping', phone: '+84900000003', name: 'Lê Minh Dọn Phòng', hash: await bcrypt.hash('House123@', 10) },
];
for (const s of staffUsers) {
    let existing = await userRepo.findOne({ where: { username: s.username, propertyId: pid } });
    if (existing) {
        await userRepo.save({ ...existing, password: s.hash, name: s.name, phone: s.phone });
    } else {
        await userRepo.save(userRepo.create({ ...s, password: s.hash, role: ROLE.INTERNAL_USER, propertyId: pid }));
    }
}
this.logger.log('  ✓ Staff users upserted');

// ── Room Types ──
const roomTypesData = [
    { name: 'Phòng Standard', code: 'STD', kind: RoomTypeKind.ROOM },
    { name: 'Phòng Deluxe', code: 'DLX', kind: RoomTypeKind.ROOM },
    { name: 'Phòng Suite', code: 'SUT', kind: RoomTypeKind.ROOM },
    { name: 'Phòng Family', code: 'FAM', kind: RoomTypeKind.ROOM },
    { name: 'Phòng VIP', code: 'VIP', kind: RoomTypeKind.ROOM },
];

const roomTypes: RoomType[] = [];
for (const rt of roomTypesData) {
    let existing = await roomTypeRepo.findOne({ where: { code: rt.code, propertyId: pid } });
    if (existing) {
        existing = await roomTypeRepo.save({ ...existing, name: rt.name, kind: rt.kind });
        roomTypes.push(existing);
    } else {
        const saved = await roomTypeRepo.save(roomTypeRepo.create({ ...rt, propertyId: pid }));
        roomTypes.push(saved);
    }
}
this.logger.log(`  ✓ ${roomTypes.length} room types upserted`);

// ── Rooms ──
const rooms: Room[] = [];
for (let floor = 1; floor <= 5; floor++) {
    for (let i = 1; i <= 10; i++) {
        const roomNum = `${floor}${String(i).padStart(2, '0')}`;
        const rt = roomTypes[(i - 1) % roomTypes.length];
        const statuses = [RoomStatus.AVAILABLE, RoomStatus.AVAILABLE, RoomStatus.AVAILABLE, RoomStatus.OCCUPIED, RoomStatus.CLEANING];
        const saved = await roomRepo.save(roomRepo.create({
            roomNumber: roomNum,
            roomTypeId: rt.id,
            floor: String(floor),
            status: rnd(statuses),
        }));
        rooms.push(saved as any);
    }
}
this.logger.log(`  ✓ ${rooms.length} rooms`);

// ── Services ──
const servicesData = [
    { name: 'Giặt ủi', price: 50000 },
    { name: 'Mini Bar', price: 120000 },
    { name: 'Spa & Massage', price: 500000 },
    { name: 'Đưa đón sân bay', price: 350000 },
    { name: 'Bữa sáng buffet', price: 250000 },
    { name: 'Thuê xe máy', price: 150000 },
    { name: 'Bãi đậu xe', price: 80000 },
    { name: 'Giữ hành lý', price: 30000 },
];

const services: Service[] = [];
for (const s of servicesData) {
    let existing = await serviceRepo.findOne({ where: { name: s.name, propertyId: pid } });
    if (existing) {
        existing = await serviceRepo.save({ ...existing, price: s.price });
        services.push(existing);
    } else {
        const saved = await serviceRepo.save(serviceRepo.create({
            ...s,
            pricingMode: PricingMode.FIXED,
            isActive: true,
            propertyId: pid,
        }));
        services.push(saved);
    }
}
this.logger.log(`  ✓ ${services.length} services`);

// ── Guests ──
const guestNames = [
    'Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng Chương', 'Phạm Đức Dũng',
    'Hoàng Thị Em', 'Vũ Minh Phát', 'Đặng Thanh Hà', 'Bùi Văn Ích',
    'Ngô Thị Kim', 'Lý Đức Long', 'Mai Văn Nam', 'Đỗ Thị Oanh',
    'Cao Minh Phúc', 'Tạ Thanh Quyên', 'Dương Văn Rạng', 'Lương Thị Sương',
    'Phan Đức Tùng', 'Châu Thị Uyên', 'Hồ Văn Vũ', 'Trịnh Thị Xuân',
];

const guests: Guest[] = [];
for (const name of guestNames) {
    let existing = await guestRepo.findOne({ where: { name, propertyId: pid } });
    if (existing) {
        guests.push(existing);
    } else {
        const saved = await guestRepo.save(guestRepo.create({
            name,
            phone: `09${String(Math.floor(10000000 + Math.random() * 90000000))}`,
            email: `${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}@email.com`,
            nationality: 'Việt Nam',
            propertyId: pid,
        }));
        guests.push(saved);
    }
}
this.logger.log(`  ✓ ${guests.length} guests`);

// ── Bookings (last 60 days) ──
const now = new Date();
let bookingCount = 0;
const roomTypeRates: Record<string, number> = {};
for (const rt of roomTypes) {
    roomTypeRates[rt.id] = 800000 + Math.floor(Math.random() * 2700000);
}

// ── Bookings (last 60 days) — delete and recreate for freshness ──
const now = new Date();
let bookingCount = 0;
const roomTypeRates: Record<string, number> = {};
for (const rt of roomTypes) {
    roomTypeRates[rt.id] = 800000 + Math.floor(Math.random() * 2700000);
}

// Clear old bookings and related data
await serviceUsageRepo.delete({ propertyId: pid });
await paymentRepo.delete({ propertyId: pid });
await bookingRoomRepo.delete({});
await bookingRepo.delete({ propertyId: pid });

for (let dayOffset = -60; dayOffset <= 10; dayOffset++) {
    const checkIn = addDays(now, dayOffset);
    const nights = 1 + Math.floor(Math.random() * 4);
    const checkOut = addDays(checkIn, nights);
    const guest = rnd(guests);
    const room = rnd(rooms);
    const rate = roomTypeRates[room.roomType?.id] || 1000000;
    const totalAmount = rate * nights;
    const status = dayOffset < -1 ? BookingStatus.CHECKED_OUT
        : dayOffset <= 0 ? BookingStatus.CHECKED_IN
            : BookingStatus.CONFIRMED;

    const booking = await bookingRepo.save(bookingRepo.create({
        bookingCode: 'BK' + Date.now().toString().slice(-6) + Math.random().toString(36).slice(2, 5).toUpperCase(),
        guestId: guest.id,
        propertyId: pid,
        checkIn,
        checkOut,
        totalAmount,
        status,
        source: rnd(['Walk-in', 'Điện thoại', 'Website', 'Booking.com', 'Agoda']),
    }));

    await bookingRoomRepo.save(bookingRoomRepo.create({
        bookingId: booking.id,
        roomId: room.id,
        priceAtBooking: rate,
    }));

    if (status === BookingStatus.CHECKED_OUT) {
        await paymentRepo.save(paymentRepo.create({
            bookingId: booking.id,
            propertyId: pid,
            amount: totalAmount + Math.floor(Math.random() * 200000),
            method: rnd([PaymentMethod.CASH, PaymentMethod.TRANSFER, PaymentMethod.CREDIT_CARD]),
            status: PaymentStatus.COMPLETED,
            notes: 'Thanh toán khi trả phòng',
        }));
    }

    if (status !== BookingStatus.CONFIRMED && Math.random() > 0.3) {
        const numServices = 1 + Math.floor(Math.random() * 3);
        for (let s = 0; s < numServices; s++) {
            const svc = rnd(services);
            const qty = 1 + Math.floor(Math.random() * 3);
            await serviceUsageRepo.save(serviceUsageRepo.create({
                bookingId: booking.id,
                serviceId: svc.id,
                quantity: qty,
                unitPrice: svc.price,
                amount: svc.price * qty,
            }));
        }
    }

    bookingCount++;
}
this.logger.log(`  ✓ ${bookingCount} bookings`);

// ── Expenses (delete and recreate) ──
await expenseRepo.delete({ propertyId: pid });
const expenseCategories = ['Điện nước', 'Nhân sự', 'Vệ sinh', 'Sửa chữa', 'Mua sắm', 'Marketing', 'Thuế phí'];
for (let i = 0; i < 80; i++) {
    const date = subDays(now, Math.floor(Math.random() * 60));
    await expenseRepo.save(expenseRepo.create({
        description: `${rnd(expenseCategories)} - ${format(date, 'MM/yyyy')}`,
        amount: 500000 + Math.floor(Math.random() * 10000000),
        category: rnd(expenseCategories),
        date,
        isActive: true,
        propertyId: pid,
    }));
}
this.logger.log('  ✓ 80 expenses');

// ── Tasks (delete and recreate) ──
await taskRepo.delete({ propertyId: pid });
for (let i = 0; i < 40; i++) {
    const room = rnd(rooms);
    await taskRepo.save(taskRepo.create({
        title: `${rnd(['Dọn phòng', 'Vệ sinh', 'Sửa chữa', 'Kiểm tra'])} ${room.roomNumber}`,
        type: rnd([TaskType.HOUSEKEEPING, TaskType.MAINTENANCE]),
        status: rnd([TaskStatus.COMPLETED, TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS, TaskStatus.PENDING]),
        roomId: room.id,
        propertyId: pid,
    }));
}
this.logger.log('  ✓ 40 tasks');

// ── Settings: Booking Sources (upsert by name+propertyId) ──
const sourcesData = [
    { name: 'Walk-in', type: 'direct' },
    { name: 'Điện thoại', type: 'direct' },
    { name: 'Website', type: 'direct' },
    { name: 'Booking.com', type: 'ota' },
    { name: 'Agoda', type: 'ota' },
    { name: 'Traveloka', type: 'ota' },
    { name: 'Airbnb', type: 'ota' },
    { name: 'Đại lý du lịch', type: 'agent' },
];
for (const s of sourcesData) {
    const existing = await sourceRepo.findOne({ where: { name: s.name, propertyId: pid } });
    if (!existing) await sourceRepo.save(sourceRepo.create({ ...s, propertyId: pid }));
}

// ── Settings: Payment Methods (upsert) ──
const pmData = ['Tiền mặt', 'Chuyển khoản ngân hàng', 'Thẻ tín dụng/ghi nợ', 'MoMo', 'VNPay', 'ZaloPay'];
for (const name of pmData) {
    const existing = await paymentMethodRepo.findOne({ where: { name, propertyId: pid } });
    if (!existing) await paymentMethodRepo.save(paymentMethodRepo.create({ name, propertyId: pid }));
}

// ── Settings: Bank Accounts (upsert by accountNumber) ──
const bankData = [
    { bankName: 'Vietcombank', accountNumber: '1234567890', accountName: 'KHÁCH SẠN PHƯƠNG NAM', branch: 'Chi nhánh TP.HCM', isDefault: true },
    { bankName: 'Techcombank', accountNumber: '0987654321', accountName: 'CÔNG TY TNHH PHƯƠNG NAM', branch: 'Chi nhánh Quận 1', isDefault: false },
];
for (const b of bankData) {
    const existing = await bankAccountRepo.findOne({ where: { accountNumber: b.accountNumber, propertyId: pid } });
    if (!existing) await bankAccountRepo.save(bankAccountRepo.create({ ...b, propertyId: pid }));
}

// ── Settings: Labels (upsert by name) ──
const labelsData = [
    { name: 'VIP', color: '#EAB308' },
    { name: 'Khách quen', color: '#3B82F6' },
    { name: 'Đoàn khách', color: '#8B5CF6' },
    { name: 'Cần chú ý', color: '#EF4444' },
    { name: 'Doanh nghiệp', color: '#10B981' },
    { name: 'Gia đình', color: '#F97316' },
];
for (const l of labelsData) {
    const existing = await labelRepo.findOne({ where: { name: l.name, propertyId: pid } });
    if (!existing) await labelRepo.save(labelRepo.create({ ...l, propertyId: pid }));
}

// ── Settings: Categories ──
const catsData = [
    { name: 'Khách lẻ', type: 'guest' },
    { name: 'Đại lý du lịch', type: 'guest' },
    { name: 'Doanh nghiệp', type: 'guest' },
    { name: 'Đặt phòng trực tiếp', type: 'booking' },
    { name: 'Đặt phòng OTA', type: 'booking' },
];
for (const c of catsData) {
    const existing = await categoryRepo.findOne({ where: { name: c.name, propertyId: pid } });
    if (!existing) await categoryRepo.save(categoryRepo.create({ ...c, propertyId: pid }));
}

this.logger.log('  ✓ Settings data upserted');

// ── OTA Channels ──
const otaChannelRepo = this.dataSource.getRepository(OtaChannel);
const otaMappingRepo = this.dataSource.getRepository(OtaMapping);
const syncLogRepo = this.dataSource.getRepository(SyncLog);

const channelsData = [
    { name: 'Booking.com', type: 'booking_com', isActive: true },
    { name: 'Agoda', type: 'agoda', isActive: true },
    { name: 'Traveloka', type: 'traveloka', isActive: false },
    { name: 'Airbnb', type: 'airbnb', isActive: true },
];

const channels: OtaChannel[] = [];
for (const ch of channelsData) {
    let existing = await otaChannelRepo.findOne({ where: { name: ch.name, propertyId: pid } });
    if (existing) {
        existing = await otaChannelRepo.save({ ...existing, type: ch.type, isActive: ch.isActive });
        channels.push(existing);
    } else {
        const saved = await otaChannelRepo.save(otaChannelRepo.create({ ...ch, propertyId: pid }));
        channels.push(saved);
    }
}

// OTA Mappings (upsert by channel+roomType)
for (const ch of channels) {
    for (const rt of roomTypes.slice(0, 3)) {
        const existing = await otaMappingRepo.findOne({ where: { channelId: ch.id, roomTypeId: rt.id } });
        if (!existing) {
            await otaMappingRepo.save(otaMappingRepo.create({
                channelId: ch.id,
                roomTypeId: rt.id,
                externalRoomId: `ext_${ch.type}_${rt.name.replace(/\s/g, '_').toLowerCase()}`,
                externalRateId: `rate_standard`,
            }));
        }
    }
}

// Sync Logs (delete and recreate for freshness)
for (const ch of channels) {
    await syncLogRepo.delete({ channelId: ch.id });
    for (let i = 0; i < 5; i++) {
        await syncLogRepo.save(syncLogRepo.create({
            channelId: ch.id,
            action: rnd(['push_rates', 'pull_bookings', 'push_availability']),
            direction: rnd([SyncDirection.PUSH, SyncDirection.PULL]),
            status: rnd([SyncStatus.SUCCESS, SyncStatus.SUCCESS, SyncStatus.FAILED]),
            duration: 200 + Math.floor(Math.random() * 2000),
        }));
    }
}
this.logger.log(`  ✓ ${channels.length} OTA channels + mappings + sync logs`);

// ── Minibar Items ──
const minibarRepo = this.dataSource.getRepository(MinibarItem);
const minibarItemsData = [
    { name: 'Nước Aquafina 500ml', price: 15000, unit: 'chai' },
    { name: 'Coca Cola 330ml', price: 20000, unit: 'lon' },
    { name: 'Bia Saigon 330ml', price: 25000, unit: 'lon' },
    { name: 'Mì xào sẵn Oishi', price: 18000, unit: 'gói' },
    { name: 'Snack khoai tây', price: 22000, unit: 'gói' },
    { name: 'Rượu vang đỏ mini', price: 85000, unit: 'chai' },
    { name: 'Kẹo sô cô la', price: 30000, unit: 'hộp' },
    { name: 'Nước cam ép', price: 35000, unit: 'chai' },
];
for (const item of minibarItemsData) {
    const existing = await minibarRepo.findOne({ where: { name: item.name, propertyId: pid } });
    if (!existing) await minibarRepo.save(minibarRepo.create({ ...item, propertyId: pid }));
}
this.logger.log(`  ✓ ${minibarItemsData.length} minibar items`);

// ── Laundry Orders ──
const laundryRepo = this.dataSource.getRepository(LaundryOrder);
const laundryItemRepo = this.dataSource.getRepository(LaundryOrderItem);
const laundryDescriptions = ['Áo sơ mi', 'Quần jean', 'Váy', 'Áo khoác', 'Đầm', 'Khăn tắm', 'Ga giường'];
const laundryStatuses = [LaundryStatus.PENDING, LaundryStatus.PROCESSING, LaundryStatus.DONE, LaundryStatus.DELIVERED];
for (let i = 0; i < 15; i++) {
    const room = rnd(rooms);
    const order = await laundryRepo.save(laundryRepo.create({
        propertyId: pid,
        guestName: rnd(guestNames),
        roomNumber: room.roomNumber,
        status: rnd(laundryStatuses),
        notes: rnd([undefined, 'Giặt khô', 'Có vết bẩn', undefined]),
    }));
    const numItems = 1 + Math.floor(Math.random() * 3);
    let total = 0;
    for (let j = 0; j < numItems; j++) {
        const price = 15000 + Math.floor(Math.random() * 40000);
        const qty = 1 + Math.floor(Math.random() * 3);
        await laundryItemRepo.save(laundryItemRepo.create({
            orderId: order.id,
            description: rnd(laundryDescriptions),
            quantity: qty,
            pricePerUnit: price,
        }));
        total += price * qty;
    }
    await laundryRepo.update(order.id, { totalAmount: total });
}
this.logger.log('  ✓ 15 laundry orders');

// ── Inventory Items ──
const inventoryRepo = this.dataSource.getRepository(InventoryItem);
const inventoryData = [
    { name: 'Khăn tắm trắng', unit: 'cái', category: 'Vải', currentStock: 200, minStock: 50, unitCost: 45000 },
    { name: 'Ga giường Queen', unit: 'bộ', category: 'Vải', currentStock: 80, minStock: 20, unitCost: 180000 },
    { name: 'Gối ngủ', unit: 'cái', category: 'Vải', currentStock: 120, minStock: 30, unitCost: 95000 },
    { name: 'Shampoo mini', unit: 'chai', category: 'Vệ sinh', currentStock: 300, minStock: 100, unitCost: 8000 },
    { name: 'Xà phòng mini', unit: 'cái', category: 'Vệ sinh', currentStock: 400, minStock: 150, unitCost: 3000 },
    { name: 'Bông tai', unit: 'cái', category: 'Vệ sinh', currentStock: 500, minStock: 200, unitCost: 1500 },
    { name: 'Kem đánh răng', unit: 'tuýp', category: 'Vệ sinh', currentStock: 250, minStock: 80, unitCost: 5000 },
    { name: 'Dép đi trong nhà', unit: 'đôi', category: 'Tiện ích', currentStock: 150, minStock: 40, unitCost: 12000 },
    { name: 'Ly giấy', unit: 'cái', category: 'Tiện ích', currentStock: 600, minStock: 200, unitCost: 2000 },
    { name: 'Bút bi', unit: 'cái', category: 'Văn phòng', currentStock: 100, minStock: 30, unitCost: 3000 },
];
for (const item of inventoryData) {
    const existing = await inventoryRepo.findOne({ where: { name: item.name, propertyId: pid } });
    if (existing) {
        await inventoryRepo.save({ ...existing, currentStock: item.currentStock, unitCost: item.unitCost });
    } else {
        await inventoryRepo.save(inventoryRepo.create({ ...item, propertyId: pid }));
    }
}
this.logger.log(`  ✓ ${inventoryData.length} inventory items`);

// ── Vehicles ──
const vehicleRepo = this.dataSource.getRepository(Vehicle);
const vehicleRentalRepo = this.dataSource.getRepository(VehicleRental);
const vehiclesData = [
    { plateNumber: '51A-12345', name: 'Honda Wave Alpha', type: VehicleType.SCOOTER, dailyPrice: 120000, status: VehicleStatus.AVAILABLE },
    { plateNumber: '51B-67890', name: 'Honda Vision', type: VehicleType.SCOOTER, dailyPrice: 150000, status: VehicleStatus.RENTED },
    { plateNumber: '51C-11111', name: 'Yamaha Exciter', type: VehicleType.MANUAL, dailyPrice: 180000, status: VehicleStatus.AVAILABLE },
    { plateNumber: '51D-22222', name: 'Honda PCX', type: VehicleType.SCOOTER, dailyPrice: 200000, status: VehicleStatus.AVAILABLE },
    { plateNumber: '51E-33333', name: 'SYM Elite', type: VehicleType.SCOOTER, dailyPrice: 100000, status: VehicleStatus.MAINTENANCE },
];
const vehicles: Vehicle[] = [];
for (const v of vehiclesData) {
    let existing = await vehicleRepo.findOne({ where: { plateNumber: v.plateNumber, propertyId: pid } });
    if (existing) {
        existing = await vehicleRepo.save({ ...existing, name: v.name, type: v.type, dailyPrice: v.dailyPrice, status: v.status });
        vehicles.push(existing);
    } else {
        const saved = await vehicleRepo.save(vehicleRepo.create({ ...v, propertyId: pid }));
        vehicles.push(saved);
    }
}

// Vehicle Rentals (delete and recreate)
await vehicleRentalRepo.delete({ propertyId: pid });
for (let i = 0; i < 8; i++) {
    const v = rnd(vehicles);
    const start = subDays(now, Math.floor(Math.random() * 30));
    const days = 1 + Math.floor(Math.random() * 5);
    await vehicleRentalRepo.save(vehicleRentalRepo.create({
        vehicleId: v.id,
        vehicleName: v.name,
        plateNumber: v.plateNumber,
        type: v.type,
        guestName: rnd(guestNames),
        guestPhone: `09${String(Math.floor(10000000 + Math.random() * 90000000))}`,
        startTime: start,
        endTime: addDays(start, days),
        pricePerDay: v.dailyPrice,
        totalAmount: v.dailyPrice * days,
        status: rnd([RentalStatus.ACTIVE, RentalStatus.COMPLETED, RentalStatus.COMPLETED]),
        propertyId: pid,
    }));
}
this.logger.log(`  ✓ ${vehicles.length} vehicles + 8 rentals`);

// ── Website Config (upsert) ──
const websiteRepo = this.dataSource.getRepository(WebsiteConfig);
let websiteConfig = await websiteRepo.findOne({ where: { propertyId: pid } });
if (websiteConfig) {
    websiteConfig = await websiteRepo.save({
        ...websiteConfig, domain: 'phuongnam-hotel.vn', theme: 'modern',
        heroSection: { title: 'Khách Sạn Phương Nam', subtitle: 'Trải nghiệm nghỉ dưỡng đẳng cấp giữa lòng Sài Gòn', imageUrl: '/images/hero.jpg' },
        features: [
            { icon: 'wifi', title: 'WiFi miễn phí', description: 'Internet tốc độ cao toàn khách sạn' },
            { icon: 'pool', title: 'Hồ bơi vô cực', description: 'Tầng 15 với tầm nhìn toàn cảnh' },
            { icon: 'spa', title: 'Spa & Massage', description: 'Dịch vụ thư giãn cao cấp' },
            { icon: 'restaurant', title: 'Nhà hàng ẩm thực', description: 'Buffet sáng và thực đơn đa dạng' },
        ],
        socialLinks: { facebook: 'https://facebook.com/phuongnamhotel', instagram: 'https://instagram.com/phuongnamhotel' },
    });
} else {
    await websiteRepo.save(websiteRepo.create({
        domain: 'phuongnam-hotel.vn', theme: 'modern',
        heroSection: { title: 'Khách Sạn Phương Nam', subtitle: 'Trải nghiệm nghỉ dưỡng đẳng cấp giữa lòng Sài Gòn', imageUrl: '/images/hero.jpg' },
        features: [
            { icon: 'wifi', title: 'WiFi miễn phí', description: 'Internet tốc độ cao toàn khách sạn' },
            { icon: 'pool', title: 'Hồ bơi vô cực', description: 'Tầng 15 với tầm nhìn toàn cảnh' },
            { icon: 'spa', title: 'Spa & Massage', description: 'Dịch vụ thư giãn cao cấp' },
            { icon: 'restaurant', title: 'Nhà hàng ẩm thực', description: 'Buffet sáng và thực đơn đa dạng' },
        ],
        socialLinks: { facebook: 'https://facebook.com/phuongnamhotel', instagram: 'https://instagram.com/phuongnamhotel' },
        isActive: true, propertyId: pid,
    }));
}
this.logger.log('  ✓ Website config');

// ── Print Templates (upsert by type) ──
const printRepo = this.dataSource.getRepository(PrintTemplate);
const templates = [
    { name: 'Hóa đơn thanh toán', type: 'invoice', content: '<h1>HÓA ĐƠN</h1><p>Khách sạn Phương Nam</p>' },
    { name: 'Phiếu đặt phòng', type: 'booking', content: '<h1>PHIẾU ĐẶT PHÒNG</h1>' },
    { name: 'Phiếu thu', type: 'receipt', content: '<h1>PHIẾU THU</h1>' },
];
for (const t of templates) {
    const existing = await printRepo.findOne({ where: { type: t.type, propertyId: pid } });
    if (existing) {
        await printRepo.save({ ...existing, name: t.name, content: t.content });
    } else {
        await printRepo.save(printRepo.create({ ...t, isActive: true, propertyId: pid }));
    }
}
this.logger.log('  ✓ Print templates');
this.logger.log('════════════════════════════════════════');
this.logger.log('  ✅ SEED COMPLETE');
this.logger.log(`  Property : ${property.name}`);
this.logger.log(`  Rooms    : ${rooms.length}`);
this.logger.log(`  Bookings : ${bookingCount}`);
this.logger.log(`  Guests   : ${guests.length}`);
this.logger.log(`  Services : ${services.length}`);
this.logger.log('════════════════════════════════════════');
    }
}
