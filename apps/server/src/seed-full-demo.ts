import { randomUUID } from 'crypto';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { DataSource } from 'typeorm';
import { Property } from './property/entities/property.entity';
import { User } from './user/entities/user.entity';
import { RoomType, RoomTypeKind } from './room/entities/room-type.entity';
import { Room, RoomStatus } from './room/entities/room.entity';
import { Service, PricingMode, ServiceType } from './booking/entities/service.entity';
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
import { ROLE } from './user/enum/role';
import { PermissionService } from './permission/permission.service';
import * as bcrypt from 'bcrypt';
import { addDays, subDays, format } from 'date-fns';
import { resolveInitialAdminPassword } from './auth/initial-admin-password';
import { assertDemoSeedAllowed, demoUserPassword, resolveSeedProperty } from './seed-guard';

function rnd<T>(arr: T[]): T {
    return arr[Math.floor(Math.random() * arr.length)];
}
function bookingCode() {
    return 'BK-' + randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
}

export async function seedFullDemoData(ds: DataSource, permissionService: PermissionService) {
    assertDemoSeedAllowed();
    const passwords = {
        manager: demoUserPassword('Manager123@'),
        frontDesk: demoUserPassword('Front123@'),
        housekeeping: demoUserPassword('House123@'),
    };
    const propertyRepo = ds.getRepository(Property);
    const userRepo = ds.getRepository(User);
    const roomTypeRepo = ds.getRepository(RoomType);
    const roomRepo = ds.getRepository(Room);
    const serviceRepo = ds.getRepository(Service);
    const guestRepo = ds.getRepository(Guest);
    const bookingRepo = ds.getRepository(Booking);
    const bookingRoomRepo = ds.getRepository(BookingRoom);
    const paymentRepo = ds.getRepository(Payment);
    const serviceUsageRepo = ds.getRepository(ServiceUsage);
    const expenseRepo = ds.getRepository(Expense);
    const taskRepo = ds.getRepository(Task);
    const sourceRepo = ds.getRepository(BookingSource);
    const paymentMethodRepo = ds.getRepository(PaymentMethodEntity);
    const bankAccountRepo = ds.getRepository(BankAccount);
    const labelRepo = ds.getRepository(Label);
    const categoryRepo = ds.getRepository(Category);

    // ── Property ── SEED_PROPERTY_ID, else the demo property by slug (never "the first property")
    const { property, created } = await resolveSeedProperty(propertyRepo, {
        name: 'Khách sạn Phương Nam',
        phone: '0283456789',
        email: 'info@phuongnam.vn',
        address: '123 Nguyễn Huệ, Quận 1, TP.HCM',
        checkInTime: '14:00',
        checkOutTime: '12:00',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        status: 'active',
    });
    if (created) console.log('✓ Property created');
    const pid = property.id;

    // ── Admin user ──
    const adminExists = await userRepo.findOne({ where: { username: 'admin', role: ROLE.ADMIN } });
    if (!adminExists) {
        const { password, generated } = resolveInitialAdminPassword(process.env.SEED_ADMIN_PASSWORD);
        if (generated) console.warn(`⚠️ Generated admin password (shown once): ${password}`);
        const hash = await bcrypt.hash(password, 10);
        await userRepo.save(userRepo.create({
            username: 'admin',
            phone: '+84999999999',
            name: 'Super Admin',
            password: hash,
            role: ROLE.ADMIN,
        }));
        console.log('✓ Admin user created');
    }

    // ── Manager user ──
    const managerExists = await userRepo.findOne({ where: { username: 'manager', role: ROLE.HOTEL_MANAGER, propertyId: pid } });
    if (!managerExists) {
        const hash = await bcrypt.hash(passwords.manager, 10);
        await userRepo.save(userRepo.create({
            username: 'manager',
            phone: '+84900000001',
            name: 'Nguyễn Văn Quản',
            password: hash,
            role: ROLE.HOTEL_MANAGER,
            propertyId: pid,
        }));
        console.log('✓ Manager user created');
    }

    // ── Front desk user ──
    const frontDeskExists = await userRepo.findOne({ where: { username: 'frontdesk', role: ROLE.FRONT_DESK, propertyId: pid } });
    if (!frontDeskExists) {
        const hash = await bcrypt.hash(passwords.frontDesk, 10);
        await userRepo.save(userRepo.create({
            username: 'frontdesk',
            phone: '+84900000002',
            name: 'Trần Thị Lễ Tân',
            password: hash,
            role: ROLE.FRONT_DESK,
            propertyId: pid,
        }));
        console.log('✓ Front desk user created');
    }

    // ── Housekeeping user ──
    const hkExists = await userRepo.findOne({ where: { username: 'housekeeping', role: ROLE.HOUSEKEEPING, propertyId: pid } });
    if (!hkExists) {
        const hash = await bcrypt.hash(passwords.housekeeping, 10);
        await userRepo.save(userRepo.create({
            username: 'housekeeping',
            phone: '+84900000003',
            name: 'Lê Minh Dọn Phòng',
            password: hash,
            role: ROLE.HOUSEKEEPING,
            propertyId: pid,
        }));
        console.log('✓ Housekeeping user created');
    }

    // ── Room Types ──
    const roomTypesData = [
        { name: 'Phòng Standard', code: 'STD', kind: RoomTypeKind.ROOM, basePrice: 800000, maxAdults: 2, maxChildren: 1 },
        { name: 'Phòng Deluxe', code: 'DLX', kind: RoomTypeKind.ROOM, basePrice: 1200000, maxAdults: 2, maxChildren: 1 },
        { name: 'Phòng Suite', code: 'SUT', kind: RoomTypeKind.ROOM, basePrice: 2000000, maxAdults: 3, maxChildren: 1 },
        { name: 'Phòng Family', code: 'FAM', kind: RoomTypeKind.ROOM, basePrice: 1800000, maxAdults: 4, maxChildren: 2 },
        { name: 'Phòng VIP', code: 'VIP', kind: RoomTypeKind.ROOM, basePrice: 3500000, maxAdults: 2, maxChildren: 1 },
    ];

    const roomTypes: RoomType[] = [];
    for (const rt of roomTypesData) {
        let existing = await roomTypeRepo.findOne({ where: { name: rt.name, propertyId: pid } });
        if (!existing) {
            existing = await roomTypeRepo.save(roomTypeRepo.create({ ...rt, propertyId: pid }));
        }
        roomTypes.push(existing);
    }
    console.log(`✓ ${roomTypes.length} room types ready`);

    // ── Rooms ──
    const floors = [1, 2, 3, 4, 5];
    const roomsData: Array<{ roomNumber: string; roomTypeId: string; floor: string; status: RoomStatus }> = [];
    for (const floor of floors) {
        for (let i = 1; i <= 10; i++) {
            const roomNum = `${floor}${String(i).padStart(2, '0')}`;
            const rt = roomTypes[(i - 1) % roomTypes.length];
            const statuses = [RoomStatus.AVAILABLE, RoomStatus.AVAILABLE, RoomStatus.AVAILABLE, RoomStatus.OCCUPIED, RoomStatus.CLEANING, RoomStatus.MAINTENANCE];
            roomsData.push({ roomNumber: roomNum, roomTypeId: rt.id, floor: String(floor), status: rnd(statuses) });
        }
    }

    const rooms: Room[] = [];
    for (const r of roomsData) {
        let existing = await roomRepo.findOne({ where: { roomNumber: r.roomNumber, roomTypeId: r.roomTypeId } });
        if (!existing) {
            existing = await roomRepo.save(roomRepo.create(r));
        }
        rooms.push(existing);
    }
    console.log(`✓ ${rooms.length} rooms created`);

    // ── Services ──
    const servicesData = [
        { name: 'Giặt ủi', price: 50000, group: 'laundry' },
        { name: 'Mini Bar', price: 120000, group: 'minibar' },
        { name: 'Spa & Massage', price: 500000, group: 'spa' },
        { name: 'Đưa đón sân bay', price: 350000, group: 'transport' },
        { name: 'Bữa sáng buffet', price: 250000, group: 'food' },
        { name: 'Thuê xe máy', price: 150000, group: 'transport' },
        { name: 'Bãi đậu xe', price: 80000, group: 'parking' },
        { name: 'Giữ hành lý', price: 30000, group: 'other' },
    ];

    const services: Service[] = [];
    for (const s of servicesData) {
        let existing = await serviceRepo.findOne({ where: { name: s.name, propertyId: pid } });
        if (!existing) {
            existing = await serviceRepo.save(serviceRepo.create({
                ...s,
                type: ServiceType.SERVICE,
                pricingMode: PricingMode.FIXED,
                isActive: true,
                propertyId: pid,
            }));
        }
        services.push(existing);
    }
    console.log(`✓ ${services.length} services created`);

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
        if (!existing) {
            existing = await guestRepo.save(guestRepo.create({
                name,
                phone: `09${String(Math.floor(10000000 + Math.random() * 90000000))}`,
                email: `${name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '.')}@email.com`,
                idNumber: `${100 + Math.floor(Math.random() * 900)}${Math.floor(100000 + Math.random() * 900000)}${Math.floor(10000 + Math.random() * 90000)}`,
                nationality: 'Việt Nam',
                propertyId: pid,
            }));
        }
        guests.push(existing);
    }
    console.log(`✓ ${guests.length} guests created`);

    // ── Bookings (last 60 days) ──
    const bookingStatuses = [
        BookingStatus.CONFIRMED,
        BookingStatus.CHECKED_IN,
        BookingStatus.CHECKED_OUT,
        BookingStatus.CHECKED_OUT,
        BookingStatus.CHECKED_OUT,
    ];

    const now = new Date();
    const bookings: Booking[] = [];

    for (let dayOffset = -60; dayOffset <= 10; dayOffset++) {
        const checkIn = addDays(now, dayOffset);
        const nights = 1 + Math.floor(Math.random() * 4);
        const checkOut = addDays(checkIn, nights);
        const guest = rnd(guests);
        const room = rnd(rooms);
        const roomType = roomTypes.find((rt) => rt.id === room.roomTypeId) || roomTypes[0];
        const totalAmount = roomType.basePrice * nights;
        const status = dayOffset < -1 ? BookingStatus.CHECKED_OUT
            : dayOffset === -1 ? rnd([BookingStatus.CHECKED_IN, BookingStatus.CHECKED_OUT])
                : dayOffset <= 0 ? BookingStatus.CHECKED_IN
                    : BookingStatus.CONFIRMED;

        const notesVal = rnd([undefined, 'Yêu cầu phòng tầng cao', 'Khách VIP', 'Có trẻ em', undefined]);

        const booking = await bookingRepo.save(bookingRepo.create({
            bookingCode: bookingCode(),
            guestId: guest.id,
            propertyId: pid,
            checkIn,
            checkOut,
            totalAmount,
            status,
            source: rnd(['Walk-in', 'Điện thoại', 'Website', 'Booking.com', 'Agoda']),
            notes: notesVal,
            adults: 1 + Math.floor(Math.random() * 2),
            children: Math.floor(Math.random() * 2),
        }));

        await bookingRoomRepo.save(bookingRoomRepo.create({
            bookingId: booking.id,
            roomId: room.id,
            priceAtBooking: roomType.basePrice,
        }));

        // Create payment for checked-out bookings
        if (status === BookingStatus.CHECKED_OUT) {
            const paidAmount = totalAmount + Math.floor(Math.random() * 200000);
            await paymentRepo.save(paymentRepo.create({
                bookingId: booking.id,
                propertyId: pid,
                amount: paidAmount,
                method: rnd([PaymentMethod.CASH, PaymentMethod.TRANSFER, PaymentMethod.CREDIT_CARD]),
                status: PaymentStatus.COMPLETED,
            }));
        }

        // Create service usages for some bookings
        if (status !== BookingStatus.CONFIRMED && Math.random() > 0.3) {
            const numServices = 1 + Math.floor(Math.random() * 3);
            for (let s = 0; s < numServices; s++) {
                const svc = rnd(services);
                const qty = 1 + Math.floor(Math.random() * 2);
                await serviceUsageRepo.save(serviceUsageRepo.create({
                    bookingId: booking.id,
                    serviceId: svc.id,
                    quantity: qty,
                    unitPrice: svc.price,
                    amount: svc.price * qty,
                }));
            }
        }

        bookings.push(booking);
    }
    console.log(`✓ ${bookings.length} bookings created`);

    // ── Expenses (last 60 days) ──
    const expenseCategories = ['Điện nước', 'Nhân sự', 'Vệ sinh', 'Sửa chữa', 'Mua sắm', 'Marketing', 'Thuế phí'];
    const expenseCount = 80;
    for (let i = 0; i < expenseCount; i++) {
        const date = subDays(now, Math.floor(Math.random() * 60));
        await expenseRepo.save(expenseRepo.create({
            description: `${rnd(expenseCategories)} - ${rnd(['Tháng', 'Tuần', 'Đợt'])} ${format(date, 'MM/yyyy')}`,
            amount: 500000 + Math.floor(Math.random() * 10000000),
            category: rnd(expenseCategories),
            date,
            isActive: true,
            propertyId: pid,
        }));
    }
    console.log(`✓ ${expenseCount} expenses created`);

    // ── Tasks ──
    const taskTypes = [TaskType.HOUSEKEEPING, TaskType.MAINTENANCE, TaskType.HOUSEKEEPING, TaskType.HOUSEKEEPING];
    const taskStatuses = [TaskStatus.COMPLETED, TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS, TaskStatus.PENDING];
    const taskTitles = [
        'Dọn phòng {room} sau check-out',
        'Vệ sinh phòng {room} (đang ở)',
        'Chuẩn bị phòng {room} cho khách mới',
        'Sửa đèn phòng {room}',
        'Thay ga giường phòng {room}',
        'Kiểm tra minibar phòng {room}',
        'Lau sàn phòng {room}',
        'Đổ rác phòng {room}',
    ];

    const tasks: Task[] = [];
    for (let i = 0; i < 40; i++) {
        const room = rnd(rooms);
        const title = rnd(taskTitles).replace('{room}', room.roomNumber);
        const task = await taskRepo.save(taskRepo.create({
            title,
            type: rnd(taskTypes),
            status: rnd(taskStatuses),
            roomId: room.id,
            propertyId: pid,
        }));
        tasks.push(task);
    }
    console.log(`✓ ${tasks.length} tasks created`);

    // ── Settings: Booking Sources ──
    const sourcesData = [
        { name: 'Walk-in', type: 'direct' },
        { name: 'Điện thoại', type: 'direct' },
        { name: 'Website', type: 'direct' },
        { name: 'Booking.com', type: 'ota' },
        { name: 'Agoda', type: 'ota' },
        { name: 'Traveloka', type: 'ota' },
        { name: 'Airbnb', type: 'ota' },
        { name: 'Ký túc xá', type: 'direct' },
        { name: 'Đại lý du lịch', type: 'agent' },
    ];

    for (const s of sourcesData) {
        const exists = await sourceRepo.findOne({ where: { name: s.name, propertyId: pid } });
        if (!exists) {
            await sourceRepo.save(sourceRepo.create({ ...s, propertyId: pid }));
        }
    }
    console.log('✓ Booking sources seeded');

    // ── Settings: Payment Methods ──
    const pmData = [
        { name: 'Tiền mặt' },
        { name: 'Chuyển khoản ngân hàng' },
        { name: 'Thẻ tín dụng/ghi nợ' },
        { name: 'MoMo' },
        { name: 'VNPay' },
        { name: 'ZaloPay' },
    ];

    for (const pm of pmData) {
        const exists = await paymentMethodRepo.findOne({ where: { name: pm.name, propertyId: pid } });
        if (!exists) {
            await paymentMethodRepo.save(paymentMethodRepo.create({ ...pm, propertyId: pid }));
        }
    }
    console.log('✓ Payment methods seeded');

    // ── Settings: Bank Accounts ──
    const bankData = [
        { bankName: 'Vietcombank', accountNumber: '1234567890', accountName: 'KHÁCH SẠN PHƯƠNG NAM', branch: 'Chi nhánh TP.HCM', isDefault: true },
        { bankName: 'Techcombank', accountNumber: '0987654321', accountName: 'CÔNG TY TNHH PHƯƠNG NAM', branch: 'Chi nhánh Quận 1', isDefault: false },
        { bankName: 'BIDV', accountNumber: '5555666677', accountName: 'KHÁCH SẠN PHƯƠNG NAM', branch: 'Chi nhánh Phú Nhuận', isDefault: false },
    ];

    // Never take over the default account a property already has (it is printed on invoices)
    const hasDefaultAccount = await bankAccountRepo.exists({ where: { propertyId: pid, isDefault: true } });
    for (const b of bankData) {
        const exists = await bankAccountRepo.findOne({ where: { accountNumber: b.accountNumber, propertyId: pid } });
        if (!exists) {
            await bankAccountRepo.save(
                bankAccountRepo.create({ ...b, isDefault: b.isDefault && !hasDefaultAccount, propertyId: pid }),
            );
        }
    }
    console.log('✓ Bank accounts seeded');

    // ── Settings: Labels ──
    const labelsData = [
        { name: 'VIP', color: '#EAB308' },
        { name: 'Khách quen', color: '#3B82F6' },
        { name: 'Đoàn khách', color: '#8B5CF6' },
        { name: 'Cần chú ý', color: '#EF4444' },
        { name: 'Doanh nghiệp', color: '#10B981' },
        { name: 'Gia đình', color: '#F97316' },
    ];

    for (const l of labelsData) {
        const exists = await labelRepo.findOne({ where: { name: l.name, propertyId: pid } });
        if (!exists) {
            await labelRepo.save(labelRepo.create({ ...l, propertyId: pid }));
        }
    }
    console.log('✓ Labels seeded');

    // ── Settings: Categories ──
    const catsData = [
        { name: 'Khách lẻ', type: 'guest' },
        { name: 'Đại lý du lịch', type: 'guest' },
        { name: 'Doanh nghiệp', type: 'guest' },
        { name: 'OTA', type: 'guest' },
        { name: 'Đoàn khách', type: 'guest' },
        { name: 'Đặt phòng trực tiếp', type: 'booking' },
        { name: 'Đặt phòng qua đại lý', type: 'booking' },
        { name: 'Đặt phòng OTA', type: 'booking' },
    ];

    for (const c of catsData) {
        const exists = await categoryRepo.findOne({ where: { name: c.name, propertyId: pid } });
        if (!exists) {
            await categoryRepo.save(categoryRepo.create({ ...c, propertyId: pid }));
        }
    }
    console.log('✓ Categories seeded');

    console.log('\n════════════════════════════════════════');
    console.log('  ✅ SEED DATA COMPLETE');
    console.log('════════════════════════════════════════');
    console.log(`  Property : ${property.name}`);
    console.log(`  Rooms    : ${rooms.length}`);
    console.log(`  Bookings : ${bookings.length}`);
    console.log(`  Guests   : ${guests.length}`);
    console.log(`  Services : ${services.length}`);
    console.log(`  Tasks    : ${tasks.length}`);
    console.log(`  Expenses : ${expenseCount}`);
    console.log('════════════════════════════════════════');
}

async function bootstrap() {
    console.log('🌱 Starting full demo seed...');
    const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
    const ds = app.get(DataSource);
    const permissionService = app.get(PermissionService);
    await seedFullDemoData(ds, permissionService);
    await app.close();
    console.log('🎉 Done!');
}

// Only seed when run directly (npm run seed:demo); db-init imports this module too
if (require.main === module) {
  bootstrap().catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
  });
}
