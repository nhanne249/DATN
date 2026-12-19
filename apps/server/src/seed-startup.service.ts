import { randomUUID } from 'crypto';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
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
import { AssetSchema } from './asset/entities/asset-schema.entity';
import { RoomAsset } from './asset/entities/room-asset.entity';
import { ROLE } from './user/enum/role';
import * as bcrypt from 'bcrypt';
import { addDays, subDays, format } from 'date-fns';
import { resolveInitialAdminPassword } from './auth/initial-admin-password';
import { demoUserPassword, demoSeedRefusal } from './seed-guard';
import { PermissionService } from './permission/permission.service';
import { PropertyCustomRole } from './permission/entities/property-custom-role.entity';

function rnd<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
}

@Injectable()
export class SeedService implements OnApplicationBootstrap {
    private readonly logger = new Logger(SeedService.name);
    constructor(
        private readonly dataSource: DataSource,
        private readonly permissionService: PermissionService,
    ) { }

    async onApplicationBootstrap() {
        this.logger.log('🌱 [SEED] onApplicationBootstrap triggered');
        // Only seed when explicitly enabled — never auto-seed in production
        if (process.env.SEED_ON_START !== 'true') {
            this.logger.log('[SEED] Skipped (SEED_ON_START is not "true")');
            return;
        }
        const refusal = demoSeedRefusal();
        if (refusal) {
            this.logger.warn(`[SEED] ${refusal}`);
            return;
        }
        try {
            await this.seed();
            this.logger.log('[SEED] seed() completed successfully');
        } catch (err) {
            this.logger.error('[SEED] seed() FAILED:', err);
        }
    }

    private async seed() {
        const propertyRepo = this.dataSource.getRepository(Property);
        const userRepo = this.dataSource.getRepository(User);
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
        const otaChannelRepo = this.dataSource.getRepository(OtaChannel);
        const otaMappingRepo = this.dataSource.getRepository(OtaMapping);
        const syncLogRepo = this.dataSource.getRepository(SyncLog);
        const minibarRepo = this.dataSource.getRepository(MinibarItem);
        const laundryRepo = this.dataSource.getRepository(LaundryOrder);
        const laundryItemRepo = this.dataSource.getRepository(LaundryOrderItem);
        const inventoryRepo = this.dataSource.getRepository(InventoryItem);
        const vehicleRepo = this.dataSource.getRepository(Vehicle);
        const vehicleRentalRepo = this.dataSource.getRepository(VehicleRental);
        const websiteRepo = this.dataSource.getRepository(WebsiteConfig);
        const printRepo = this.dataSource.getRepository(PrintTemplate);
        this.logger.log('[SEED] All repositories initialized');

        // ── Property (upsert by slug) ──
        let property = await propertyRepo.findOne({ where: { slug: 'phuong-nam' } });
        if (property) {
            property = await propertyRepo.save({ ...property, name: 'Khách sạn Phương Nam', phone: '0283456789', email: 'info@phuongnam.vn', address: '123 Nguyễn Huệ, Quận 1, TP.HCM', status: 'active' });
        } else {
            property = await propertyRepo.save(propertyRepo.create({ name: 'Khách sạn Phương Nam', slug: 'phuong-nam', phone: '0283456789', email: 'info@phuongnam.vn', address: '123 Nguyễn Huệ, Quận 1, TP.HCM', checkInTime: '14:00', checkOutTime: '12:00', timezone: 'Asia/Ho_Chi_Minh', currency: 'VND', status: 'active' }));
        }
        const pid = property.id;
        this.logger.log(`✓ Property: ${property.name} (${pid})`);

        // ── Admin user: created when missing, never overwritten (an existing password is kept) ──
        const adminUser = await userRepo.findOne({ where: { username: 'admin', role: ROLE.ADMIN } });
        if (!adminUser) {
            const { password } = resolveInitialAdminPassword(process.env.SEED_ADMIN_PASSWORD);
            await userRepo.save(userRepo.create({ username: 'admin', phone: '+84999999999', name: 'Super Admin', password: await bcrypt.hash(password, 10), role: ROLE.ADMIN }));
            this.logger.log('✓ Admin user created');
        }

        // ── Default custom roles (Quản lý, Lễ tân, Buồng phòng...) — same as a newly registered hotel ──
        // INTERNAL_USER accounts get their permissions only through customRoleId.
        await this.permissionService.seedDefaultRolesForProperty(pid);
        const customRoles = await this.dataSource.getRepository(PropertyCustomRole).find({ where: { propertyId: pid } });
        const roleIdByName = new Map(customRoles.map((r) => [r.name, r.id]));

        // ── Staff users: created when missing; existing accounts keep their password ──
        const staffUsers = [
            { username: 'manager', phone: '+84900000001', name: 'Nguyễn Văn Quản', password: 'Manager123@', customRole: 'Quản lý' },
            { username: 'frontdesk', phone: '+84900000002', name: 'Trần Thị Lễ Tân', password: 'Front123@', customRole: 'Lễ tân' },
            { username: 'housekeeping', phone: '+84900000003', name: 'Lê Minh Dọn Phòng', password: 'House123@', customRole: 'Buồng phòng' },
        ];
        for (const s of staffUsers) {
            const customRoleId = roleIdByName.get(s.customRole) ?? null;
            const existing = await userRepo.findOne({ where: { username: s.username, propertyId: pid } });
            if (existing) {
                // Only fill a missing role, so a role changed by hand is kept
                await userRepo.update(existing.id, { name: s.name, phone: s.phone, ...(existing.customRoleId ? {} : { customRoleId }) });
            } else {
                const password = await bcrypt.hash(demoUserPassword(s.password), 10);
                await userRepo.save(userRepo.create({ username: s.username, phone: s.phone, name: s.name, password, role: ROLE.INTERNAL_USER, propertyId: pid, customRoleId }));
            }
        }
        this.logger.log('✓ Staff users ensured');

        // ── Room Types (upsert by code) ──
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
        this.logger.log(`✓ ${roomTypes.length} room types`);

        // ── Rooms (upsert by roomNumber+roomTypeId) ──
        const rooms: Room[] = [];
        for (let floor = 1; floor <= 5; floor++) {
            for (let i = 1; i <= 10; i++) {
                const roomNum = `${floor}${String(i).padStart(2, '0')}`;
                const rt = roomTypes[(i - 1) % roomTypes.length];
                let existing = await roomRepo.findOne({ where: { roomNumber: roomNum, roomTypeId: rt.id } });
                if (existing) {
                    existing = await roomRepo.save({ ...existing, floor: String(floor), status: rnd([RoomStatus.AVAILABLE, RoomStatus.OCCUPIED, RoomStatus.CLEANING]) });
                    rooms.push(existing);
                } else {
                    const saved = await roomRepo.save(roomRepo.create({ roomNumber: roomNum, roomTypeId: rt.id, floor: String(floor), status: rnd([RoomStatus.AVAILABLE, RoomStatus.AVAILABLE, RoomStatus.OCCUPIED]) }));
                    rooms.push(saved);
                }
            }
        }
        this.logger.log(`✓ ${rooms.length} rooms`);

        // ── Services (upsert by name) ──
        const servicesData = [
            { name: 'Giặt ủi', price: 50000 }, { name: 'Mini Bar', price: 120000 },
            { name: 'Spa & Massage', price: 500000 }, { name: 'Đưa đón sân bay', price: 350000 },
            { name: 'Bữa sáng buffet', price: 250000 }, { name: 'Thuê xe máy', price: 150000 },
            { name: 'Bãi đậu xe', price: 80000 }, { name: 'Giữ hành lý', price: 30000 },
        ];
        const services: Service[] = [];
        for (const s of servicesData) {
            let existing = await serviceRepo.findOne({ where: { name: s.name, propertyId: pid } });
            if (existing) {
                existing = await serviceRepo.save({ ...existing, price: s.price });
                services.push(existing);
            } else {
                const saved = await serviceRepo.save(serviceRepo.create({ ...s, pricingMode: PricingMode.FIXED, isActive: true, propertyId: pid }));
                services.push(saved);
            }
        }
        this.logger.log(`✓ ${services.length} services`);

        // ── Guests (upsert by name) ──
        const guestNames = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Hoàng Chương', 'Phạm Đức Dũng', 'Hoàng Thị Em', 'Vũ Minh Phát', 'Đặng Thanh Hà', 'Bùi Văn Ích', 'Ngô Thị Kim', 'Lý Đức Long', 'Mai Văn Nam', 'Đỗ Thị Oanh', 'Cao Minh Phúc', 'Tạ Thanh Quyên', 'Dương Văn Rạng', 'Lương Thị Sương', 'Phan Đức Tùng', 'Châu Thị Uyên', 'Hồ Văn Vũ', 'Trịnh Thị Xuân'];
        const guests: Guest[] = [];
        for (const name of guestNames) {
            let existing = await guestRepo.findOne({ where: { name, propertyId: pid } });
            if (existing) {
                guests.push(existing);
            } else {
                const saved = await guestRepo.save(guestRepo.create({ name, phone: `09${String(Math.floor(10000000 + Math.random() * 90000000))}`, email: `${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}@email.com`, nationality: 'Việt Nam', propertyId: pid }));
                guests.push(saved);
            }
        }
        this.logger.log(`✓ ${guests.length} guests`);

        // ── Bookings (delete & recreate for freshness) ──
        const now = new Date();
        // Get booking IDs first, then delete children in FK order
        const existingBookings = await bookingRepo.find({ where: { propertyId: pid }, select: ['id'] });
        const existingBookingIds = existingBookings.map(b => b.id);
        if (existingBookingIds.length > 0) {
            await vehicleRentalRepo.delete({ propertyId: pid });
            await serviceUsageRepo.delete({ bookingId: In(existingBookingIds) });
            await paymentRepo.delete({ propertyId: pid });
            // booking_rooms auto-deleted via onDelete: CASCADE on booking relation
            await bookingRepo.delete({ propertyId: pid });
        }
        let bookingCount = 0;
        const roomTypeRates: Record<string, number> = {};
        for (const rt of roomTypes) { roomTypeRates[rt.id] = 800000 + Math.floor(Math.random() * 2700000); }
        for (let dayOffset = -60; dayOffset <= 10; dayOffset++) {
            const checkIn = addDays(now, dayOffset);
            const nights = 1 + Math.floor(Math.random() * 4);
            const checkOut = addDays(checkIn, nights);
            const guest = rnd(guests);
            const room = rnd(rooms);
            const rate = roomTypeRates[room.roomType?.id] || 1000000;
            const totalAmount = rate * nights;
            const status = dayOffset < -1 ? BookingStatus.CHECKED_OUT : dayOffset <= 0 ? BookingStatus.CHECKED_IN : BookingStatus.CONFIRMED;
            const isPaid = status === BookingStatus.CHECKED_OUT;
            // Booked 1–14 days before arrival (never in the future), so the dashboard — which counts
            // bookings by the day they were made — spreads them over the period instead of "today".
            const bookedAt = new Date(Math.min(subDays(checkIn, 1 + Math.floor(Math.random() * 14)).getTime(), now.getTime()));
            const booking = await bookingRepo.save(bookingRepo.create({ bookingCode: 'BK-' + randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase(), guestId: guest.id, propertyId: pid, checkIn, checkOut, totalAmount, paidAmount: isPaid ? totalAmount : 0, remainingAmount: isPaid ? 0 : totalAmount, status, source: rnd(['Walk-in', 'Điện thoại', 'Website', 'Booking.com', 'Agoda']), createdAt: bookedAt }));
            await bookingRoomRepo.save(bookingRoomRepo.create({ bookingId: booking.id, roomId: room.id, priceAtBooking: rate }));
            if (isPaid) {
                // Paid in full at check-out; kept equal to the booking's paidAmount
                const paidAt = new Date(Math.min(checkOut.getTime(), now.getTime()));
                await paymentRepo.save(paymentRepo.create({ bookingId: booking.id, propertyId: pid, amount: totalAmount, method: rnd([PaymentMethod.CASH, PaymentMethod.TRANSFER, PaymentMethod.CREDIT_CARD]), status: PaymentStatus.COMPLETED, notes: 'Thanh toán khi trả phòng', createdAt: paidAt }));
            }
            if (status !== BookingStatus.CONFIRMED && Math.random() > 0.3) {
                for (let s = 0; s < 1 + Math.floor(Math.random() * 3); s++) {
                    const svc = rnd(services);
                    const qty = 1 + Math.floor(Math.random() * 3);
                    await serviceUsageRepo.save(serviceUsageRepo.create({ bookingId: booking.id, serviceId: svc.id, quantity: qty, unitPrice: svc.price, amount: svc.price * qty }));
                }
            }
            bookingCount++;
        }
        this.logger.log(`✓ ${bookingCount} bookings`);

        // ── Expenses (delete & recreate) ──
        await expenseRepo.delete({ propertyId: pid });
        const expenseCategories = ['Điện nước', 'Nhân sự', 'Vệ sinh', 'Sửa chữa', 'Mua sắm', 'Marketing', 'Thuế phí'];
        for (let i = 0; i < 80; i++) {
            const date = subDays(now, Math.floor(Math.random() * 60));
            await expenseRepo.save(expenseRepo.create({ description: `${rnd(expenseCategories)} - ${format(date, 'MM/yyyy')}`, amount: 500000 + Math.floor(Math.random() * 10000000), category: rnd(expenseCategories), date, isActive: true, propertyId: pid }));
        }
        this.logger.log('✓ 80 expenses');

        // ── Tasks (delete & recreate) ──
        await taskRepo.delete({ propertyId: pid });
        for (let i = 0; i < 40; i++) {
            const room = rnd(rooms);
            await taskRepo.save(taskRepo.create({ title: `${rnd(['Dọn phòng', 'Vệ sinh', 'Sửa chữa', 'Kiểm tra'])} ${room.roomNumber}`, type: rnd([TaskType.HOUSEKEEPING, TaskType.MAINTENANCE]), status: rnd([TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS, TaskStatus.PENDING]), roomId: room.id, propertyId: pid }));
        }
        this.logger.log('✓ 40 tasks');

        // ── Settings: Booking Sources (upsert) ──
        const sourcesData = [{ name: 'Walk-in', type: 'direct' }, { name: 'Điện thoại', type: 'direct' }, { name: 'Website', type: 'direct' }, { name: 'Booking.com', type: 'ota' }, { name: 'Agoda', type: 'ota' }, { name: 'Traveloka', type: 'ota' }, { name: 'Airbnb', type: 'ota' }, { name: 'Đại lý du lịch', type: 'agent' }];
        for (const s of sourcesData) {
            if (!(await sourceRepo.findOne({ where: { name: s.name, propertyId: pid } }))) await sourceRepo.save(sourceRepo.create({ ...s, propertyId: pid }));
        }

        // ── Settings: Payment Methods (upsert) ──
        for (const name of ['Tiền mặt', 'Chuyển khoản ngân hàng', 'Thẻ tín dụng/ghi nợ', 'MoMo', 'VNPay', 'ZaloPay']) {
            if (!(await paymentMethodRepo.findOne({ where: { name, propertyId: pid } }))) await paymentMethodRepo.save(paymentMethodRepo.create({ name, propertyId: pid }));
        }

        // ── Settings: Bank Accounts (upsert) ──
        if (!(await bankAccountRepo.findOne({ where: { accountNumber: '1234567890', propertyId: pid } }))) await bankAccountRepo.save(bankAccountRepo.create({ bankName: 'Vietcombank', accountNumber: '1234567890', accountName: 'KHÁCH SẠN PHƯƠNG NAM', branch: 'Chi nhánh TP.HCM', isDefault: true, propertyId: pid }));
        if (!(await bankAccountRepo.findOne({ where: { accountNumber: '0987654321', propertyId: pid } }))) await bankAccountRepo.save(bankAccountRepo.create({ bankName: 'Techcombank', accountNumber: '0987654321', accountName: 'CÔNG TY TNHH PHƯƠNG NAM', branch: 'Chi nhánh Quận 1', isDefault: false, propertyId: pid }));

        // ── Settings: Labels (upsert) ──
        const labelsData = [{ name: 'VIP', color: '#EAB308' }, { name: 'Khách quen', color: '#3B82F6' }, { name: 'Đoàn khách', color: '#8B5CF6' }, { name: 'Cần chú ý', color: '#EF4444' }, { name: 'Doanh nghiệp', color: '#10B981' }, { name: 'Gia đình', color: '#F97316' }];
        for (const l of labelsData) {
            if (!(await labelRepo.findOne({ where: { name: l.name, propertyId: pid } }))) await labelRepo.save(labelRepo.create({ ...l, propertyId: pid }));
        }

        // ── Settings: Categories (upsert) ──
        const catsData = [{ name: 'Khách lẻ', type: 'guest' }, { name: 'Đại lý du lịch', type: 'guest' }, { name: 'Doanh nghiệp', type: 'guest' }, { name: 'Đặt phòng trực tiếp', type: 'booking' }, { name: 'Đặt phòng OTA', type: 'booking' }];
        for (const c of catsData) {
            if (!(await categoryRepo.findOne({ where: { name: c.name, propertyId: pid } }))) await categoryRepo.save(categoryRepo.create({ ...c, propertyId: pid }));
        }
        this.logger.log('✓ Settings data');

        // ── OTA Channels (upsert) ──
        const channelsData = [{ name: 'Booking.com', type: 'booking_com', isActive: true }, { name: 'Agoda', type: 'agoda', isActive: true }, { name: 'Traveloka', type: 'traveloka', isActive: false }, { name: 'Airbnb', type: 'airbnb', isActive: true }];
        const channels: OtaChannel[] = [];
        for (const ch of channelsData) {
            let existing = await otaChannelRepo.findOne({ where: { name: ch.name, propertyId: pid } });
            if (existing) { existing = await otaChannelRepo.save({ ...existing, type: ch.type, isActive: ch.isActive }); channels.push(existing); }
            else { channels.push(await otaChannelRepo.save(otaChannelRepo.create({ ...ch, propertyId: pid }))); }
        }
        for (const ch of channels) {
            for (const rt of roomTypes.slice(0, 3)) {
                if (!(await otaMappingRepo.findOne({ where: { channelId: ch.id, roomTypeId: rt.id } }))) await otaMappingRepo.save(otaMappingRepo.create({ channelId: ch.id, roomTypeId: rt.id, externalRoomId: `ext_${ch.type}_${rt.name.toLowerCase()}`, externalRateId: 'rate_standard' }));
            }
            await syncLogRepo.delete({ channelId: ch.id });
            for (let i = 0; i < 5; i++) await syncLogRepo.save(syncLogRepo.create({ channelId: ch.id, action: rnd(['push_rates', 'pull_bookings', 'push_availability']), direction: rnd([SyncDirection.PUSH, SyncDirection.PULL]), status: rnd([SyncStatus.SUCCESS, SyncStatus.SUCCESS, SyncStatus.FAILED]), duration: 200 + Math.floor(Math.random() * 2000) }));
        }
        this.logger.log(`✓ ${channels.length} OTA channels`);

        // ── Minibar Items (upsert) ──
        const minibarData = [{ name: 'Nước Aquafina 500ml', price: 15000, unit: 'chai' }, { name: 'Coca Cola 330ml', price: 20000, unit: 'lon' }, { name: 'Bia Saigon 330ml', price: 25000, unit: 'lon' }, { name: 'Mì xào sẵn Oishi', price: 18000, unit: 'gói' }, { name: 'Snack khoai tây', price: 22000, unit: 'gói' }, { name: 'Rượu vang đỏ mini', price: 85000, unit: 'chai' }, { name: 'Kẹo sô cô la', price: 30000, unit: 'hộp' }, { name: 'Nước cam ép', price: 35000, unit: 'chai' }];
        for (const item of minibarData) {
            if (!(await minibarRepo.findOne({ where: { name: item.name, propertyId: pid } }))) await minibarRepo.save(minibarRepo.create({ ...item, propertyId: pid }));
        }
        this.logger.log('✓ Minibar items');

        // ── Laundry Orders (delete & recreate) ──
        // items auto-deleted via onDelete: CASCADE on order relation
        await laundryRepo.delete({ propertyId: pid });
        for (let i = 0; i < 15; i++) {
            const room = rnd(rooms);
            const order = await laundryRepo.save(laundryRepo.create({ propertyId: pid, guestName: rnd(guestNames), roomNumber: room.roomNumber, status: rnd([LaundryStatus.PENDING, LaundryStatus.DONE, LaundryStatus.DELIVERED]), notes: rnd([undefined, 'Giặt khô', 'Có vết bẩn']) }));
            const items = rnd(['Áo sơ mi', 'Quần jean', 'Váy', 'Áo khoác']);
            const price = 15000 + Math.floor(Math.random() * 40000);
            const qty = 1 + Math.floor(Math.random() * 3);
            await laundryItemRepo.save(laundryItemRepo.create({ orderId: order.id, description: items, quantity: qty, pricePerUnit: price }));
            await laundryRepo.update(order.id, { totalAmount: price * qty });
        }
        this.logger.log('✓ 15 laundry orders');

        // ── Inventory Items (upsert) ──
        const inventoryData = [{ name: 'Khăn tắm trắng', unit: 'cái', category: 'Vải', currentStock: 200, minStock: 50, unitCost: 45000 }, { name: 'Ga giường Queen', unit: 'bộ', category: 'Vải', currentStock: 80, minStock: 20, unitCost: 180000 }, { name: 'Gối ngủ', unit: 'cái', category: 'Vải', currentStock: 120, minStock: 30, unitCost: 95000 }, { name: 'Shampoo mini', unit: 'chai', category: 'Vệ sinh', currentStock: 300, minStock: 100, unitCost: 8000 }, { name: 'Xà phòng mini', unit: 'cái', category: 'Vệ sinh', currentStock: 400, minStock: 150, unitCost: 3000 }, { name: 'Bông tai', unit: 'cái', category: 'Vệ sinh', currentStock: 500, minStock: 200, unitCost: 1500 }, { name: 'Kem đánh răng', unit: 'tuýp', category: 'Vệ sinh', currentStock: 250, minStock: 80, unitCost: 5000 }, { name: 'Dép đi trong nhà', unit: 'đôi', category: 'Tiện ích', currentStock: 150, minStock: 40, unitCost: 12000 }, { name: 'Ly giấy', unit: 'cái', category: 'Tiện ích', currentStock: 600, minStock: 200, unitCost: 2000 }, { name: 'Bút bi', unit: 'cái', category: 'Văn phòng', currentStock: 100, minStock: 30, unitCost: 3000 }];
        for (const item of inventoryData) {
            const existing = await inventoryRepo.findOne({ where: { name: item.name, propertyId: pid } });
            if (existing) await inventoryRepo.save({ ...existing, currentStock: item.currentStock, unitCost: item.unitCost });
            else await inventoryRepo.save(inventoryRepo.create({ ...item, propertyId: pid }));
        }
        this.logger.log('✓ Inventory items');

        // ── Vehicles (upsert) ──
        const vehiclesData = [{ plateNumber: '51A-12345', name: 'Honda Wave Alpha', type: VehicleType.SCOOTER, dailyPrice: 120000, status: VehicleStatus.AVAILABLE }, { plateNumber: '51B-67890', name: 'Honda Vision', type: VehicleType.SCOOTER, dailyPrice: 150000, status: VehicleStatus.RENTED }, { plateNumber: '51C-11111', name: 'Yamaha Exciter', type: VehicleType.MANUAL, dailyPrice: 180000, status: VehicleStatus.AVAILABLE }, { plateNumber: '51D-22222', name: 'Honda PCX', type: VehicleType.SCOOTER, dailyPrice: 200000, status: VehicleStatus.AVAILABLE }, { plateNumber: '51E-33333', name: 'SYM Elite', type: VehicleType.SCOOTER, dailyPrice: 100000, status: VehicleStatus.MAINTENANCE }];
        const vehicles: Vehicle[] = [];
        for (const v of vehiclesData) {
            let existing = await vehicleRepo.findOne({ where: { plateNumber: v.plateNumber, propertyId: pid } });
            if (existing) { existing = await vehicleRepo.save({ ...existing, name: v.name, type: v.type, dailyPrice: v.dailyPrice, status: v.status }); vehicles.push(existing); }
            else { vehicles.push(await vehicleRepo.save(vehicleRepo.create({ ...v, propertyId: pid }))); }
        }
        await vehicleRentalRepo.delete({ propertyId: pid });
        for (let i = 0; i < 8; i++) {
            const v = rnd(vehicles);
            const start = subDays(now, Math.floor(Math.random() * 30));
            const days = 1 + Math.floor(Math.random() * 5);
            await vehicleRentalRepo.save(vehicleRentalRepo.create({ vehicleId: v.id, vehicleName: v.name, plateNumber: v.plateNumber, type: v.type, guestName: rnd(guestNames), guestPhone: `09${String(Math.floor(10000000 + Math.random() * 90000000))}`, startTime: start, endTime: addDays(start, days), pricePerDay: v.dailyPrice, totalAmount: v.dailyPrice * days, status: rnd([RentalStatus.ACTIVE, RentalStatus.COMPLETED]), propertyId: pid }));
        }
        this.logger.log('✓ Vehicles + rentals');

        // ── Website Config (upsert) ──
        let websiteConfig = await websiteRepo.findOne({ where: { propertyId: pid } });
        if (websiteConfig) {
            await websiteRepo.save({ ...websiteConfig, domain: 'phuongnam-hotel.vn', theme: 'modern' });
        } else {
            await websiteRepo.save(websiteRepo.create({ domain: 'phuongnam-hotel.vn', theme: 'modern', isActive: true, propertyId: pid, heroSection: { title: 'Khách Sạn Phương Nam', subtitle: 'Trải nghiệm nghỉ dưỡng đẳng cấp', imageUrl: '/images/hero.jpg' }, features: [{ icon: 'wifi', title: 'WiFi miễn phí', description: 'Internet tốc độ cao toàn khách sạn' }, { icon: 'pool', title: 'Hồ bơi vô cực', description: 'Tầng 15 với tầm nhìn toàn cảnh' }, { icon: 'spa', title: 'Spa & Massage', description: 'Dịch vụ thư giãn cao cấp' }], socialLinks: { facebook: 'https://facebook.com/phuongnamhotel' } }));
        }
        this.logger.log('✓ Website config');

        // ── Print Templates (upsert) ──
        const templates = [{ name: 'Hóa đơn thanh toán', type: 'invoice', content: '<h1>HÓA ĐƠN</h1>' }, { name: 'Phiếu đặt phòng', type: 'booking', content: '<h1>PHIẾU ĐẶT PHÒNG</h1>' }, { name: 'Phiếu thu', type: 'receipt', content: '<h1>PHIẾU THU</h1>' }];
        for (const t of templates) {
            const existing = await printRepo.findOne({ where: { type: t.type, propertyId: pid } });
            if (existing) await printRepo.save({ ...existing, name: t.name, content: t.content });
            else await printRepo.save(printRepo.create({ ...t, isActive: true, propertyId: pid }));
        }
        this.logger.log('✓ Print templates');

        // ── Asset Schemas & Room Assets ──
        const schemaRepo = this.dataSource.getRepository(AssetSchema);
        const roomAssetRepo = this.dataSource.getRepository(RoomAsset);

        // Check if already seeded
        const existingSchemas = await schemaRepo.find({ where: { propertyId: pid } });
        if (existingSchemas.length === 0) {
            // Schema: Đồ điện tử
            const electronicsSchema = await schemaRepo.save(schemaRepo.create({
                propertyId: pid,
                name: 'Đồ điện tử',
                description: 'Các thiết bị điện tử trong phòng',
                attributes: [
                    { key: 'brand', label: 'Thương hiệu', type: 'text', required: true, suggestions: ['Samsung', 'LG', 'Panasonic', 'Sony'] },
                    { key: 'model', label: 'Model', type: 'text', required: false, suggestions: [] },
                    { key: 'warranty_months', label: 'Bảo hành (tháng)', type: 'number', required: false, suggestions: [] },
                    { key: 'condition', label: 'Tình trạng', type: 'select', required: true, suggestions: ['Mới', 'Tốt', 'Cần sửa chữa', 'Hư hỏng'] },
                ],
            }));

            // Schema: Đồ nội thất
            const furnitureSchema = await schemaRepo.save(schemaRepo.create({
                propertyId: pid,
                name: 'Đồ nội thất',
                description: 'Nội thất trong phòng',
                attributes: [
                    { key: 'material', label: 'Chất liệu', type: 'select', required: true, suggestions: ['Gỗ tự nhiên', 'Gỗ công nghiệp', 'Kim loại', 'Vải', 'Da'] },
                    { key: 'color', label: 'Màu sắc', type: 'text', required: false, suggestions: [] },
                    { key: 'condition', label: 'Tình trạng', type: 'select', required: true, suggestions: ['Mới', 'Tốt', 'Cần sửa chữa'] },
                ],
            }));

            // Schema: Vệ sinh
            const hygieneSchema = await schemaRepo.save(schemaRepo.create({
                propertyId: pid,
                name: 'Vệ sinh & Tiện nghi',
                description: 'Đồ dùng vệ sinh và tiện nghi',
                attributes: [
                    { key: 'brand', label: 'Thương hiệu', type: 'text', required: false, suggestions: ['White Sonata', 'Essentials', "L'Occitane"] },
                    { key: 'is_consumable', label: 'Tiêu hao', type: 'select', required: true, suggestions: ['Có', 'Không'] },
                ],
            }));

            // Assign assets to rooms
            const allRooms = await roomRepo.find({ where: { roomType: { propertyId: pid } }, relations: ['roomType'] });
            let assetCount = 0;

            for (const room of allRooms) {
                const roomNum = parseInt(room.roomNumber);
                const isHighFloor = roomNum >= 700;
                const isSuite = roomNum >= 900;

                // Electronics
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: electronicsSchema.id,
                    name: isSuite ? 'Tivi Samsung 65 inch QLED' : isHighFloor ? 'Tivi Samsung 55 inch' : 'Tivi Samsung 43 inch',
                    quantity: 1,
                    attributeValues: { brand: 'Samsung', warranty_months: isSuite ? 36 : 24, condition: 'Tốt' },
                }));
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: electronicsSchema.id,
                    name: isSuite ? 'Điều hòa Panasonic 2.5HP' : isHighFloor ? 'Điều hòa Panasonic 1.5HP' : 'Điều hòa Panasonic 1HP',
                    quantity: 1,
                    attributeValues: { brand: 'Panasonic', warranty_months: isSuite ? 36 : 24, condition: 'Tốt' },
                }));
                if (isHighFloor) {
                    await roomAssetRepo.save(roomAssetRepo.create({
                        propertyId: pid, roomId: room.id, schemaId: electronicsSchema.id,
                        name: 'Két sắt', quantity: 1,
                        attributeValues: { brand: 'Samsung', warranty_months: 36, condition: 'Mới' },
                    }));
                }
                assetCount += isHighFloor ? 3 : 2;

                // Furniture
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: furnitureSchema.id,
                    name: isSuite ? 'Giường King Supreme' : 'Giường đôi',
                    quantity: 1,
                    attributeValues: { material: 'Gỗ tự nhiên', condition: 'Tốt' },
                }));
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: furnitureSchema.id,
                    name: 'Bàn làm việc', quantity: 1,
                    attributeValues: { material: 'Gỗ công nghiệp', condition: 'Tốt' },
                }));
                assetCount += 2;

                // Hygiene
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: hygieneSchema.id,
                    name: 'Bộ khăn tắm', quantity: isSuite ? 4 : 2,
                    attributeValues: { brand: "White Sonata", is_consumable: 'Không' },
                }));
                await roomAssetRepo.save(roomAssetRepo.create({
                    propertyId: pid, roomId: room.id, schemaId: hygieneSchema.id,
                    name: 'Bộ dầu gội & sữa tắm', quantity: 1,
                    attributeValues: { brand: 'Essentials', is_consumable: 'Có' },
                }));
                assetCount += 2;
            }

            this.logger.log(`✓ Asset schemas (3) + ${assetCount} room assets`);
        }

        this.logger.log('════════════════════════════════════════');
        this.logger.log('✅ SEED COMPLETE');
        this.logger.log(`  Property : ${property.name}`);
        this.logger.log(`  Rooms    : ${rooms.length}`);
        this.logger.log(`  Bookings : ${bookingCount}`);
        this.logger.log(`  Guests   : ${guests.length}`);
        this.logger.log(`  Services : ${services.length}`);
        this.logger.log('════════════════════════════════════════');
    }
}
