import { ReportsService } from './reports.service';
import { BookingStatus } from '../booking/entities/booking.entity';
import { PaymentMethod, PaymentStatus } from '../booking/entities/payment.entity';

describe('ReportsService', () => {
    let service: ReportsService;
    let bookingRepo: any;
    let paymentRepo: any;
    let expenseRepo: any;
    let serviceUsageRepo: any;
    let roomRepo: any;

    beforeEach(() => {
        bookingRepo = {
            find: jest.fn(),
        };
        paymentRepo = {
            find: jest.fn(),
        };
        expenseRepo = {
            find: jest.fn(),
        };
        serviceUsageRepo = {
            find: jest.fn(),
        };
        roomRepo = {
            count: jest.fn(),
        };

        service = new ReportsService(
            bookingRepo,
            paymentRepo,
            expenseRepo,
            serviceUsageRepo,
            roomRepo,
        );
    });

    it('computes performance KPIs from actual bookings and room inventory', async () => {
        bookingRepo.find.mockResolvedValue([
            {
                id: 'b1',
                totalAmount: 400,
                checkIn: new Date('2026-01-10T00:00:00.000Z'),
                checkOut: new Date('2026-01-12T00:00:00.000Z'),
                status: BookingStatus.CONFIRMED,
            },
        ]);
        roomRepo.count.mockResolvedValue(4);

        const result = await service.getPerformanceReport(
            'prop-1',
            new Date('2026-01-01T00:00:00.000Z'),
            new Date('2026-01-31T23:59:59.999Z'),
        );

        expect(result.kpi.adr).toBe(400);
        expect(result.kpi.occ).toBe(25);
        expect(result.kpi.revpar).toBe(100);
    });

    it('builds a report summary and export rows for revenue', async () => {
        jest.spyOn(service, 'getRevenueReport').mockResolvedValue({
            kpi: { totalRevenue: 100 },
            data: [{ date: '01/01', total: 100 }],
        } as any);
        jest.spyOn(service, 'getPaymentsReport').mockResolvedValue({
            kpi: { cash: 40, card: 60, bank: 0, debt: 0 },
        } as any);
        jest.spyOn(service, 'getOperationsReport').mockResolvedValue({
            kpi: { avgOcc: 70, totalCheckIn: 2, totalCheckOut: 1, cleanPercent: 90 },
        } as any);

        const summary = await service.getReportSummary('prop-1', new Date('2026-01-01'), new Date('2026-01-31'));
        const exportData = await service.exportRevenueReport('prop-1', new Date('2026-01-01'), new Date('2026-01-31'));

        expect(summary.revenue.totalRevenue).toBe(100);
        expect(summary.payments.cash).toBe(40);
        expect(summary.operations.avgOcc).toBe(70);
        expect(exportData.rows[0].amount).toBe(100);
        expect(exportData.filename).toContain('revenue-prop-1');
    });
});
