import { FinanceService } from './finance.service';
import { BookingStatus } from '../booking/entities/booking.entity';
import { PaymentStatus } from '../booking/entities/payment.entity';

describe('FinanceService.findReceivables', () => {
  const makeQb = (rows: unknown[]) => {
    const qb: any = {};
    for (const method of ['leftJoin', 'select', 'addSelect', 'where', 'andWhere', 'groupBy', 'having']) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getRawMany = jest.fn().mockResolvedValue(rows);
    return qb;
  };

  it('aggregates successful payments in SQL and excludes cancelled / no-show bookings', async () => {
    const qb = makeQb([{ id: 'b1', paid: 300 }]);
    const bookingRepo = {
      createQueryBuilder: jest.fn(() => qb),
      find: jest.fn().mockResolvedValue([
        { id: 'b1', bookingCode: 'BK1', totalAmount: 1000, rooms: [] },
      ]),
    };
    const service = new FinanceService({} as any, {} as any, bookingRepo as any);

    const result = await service.findReceivables('prop-1');

    expect(qb.leftJoin).toHaveBeenCalledWith(
      'booking.payments',
      'payment',
      'payment.status = :completed',
      { completed: PaymentStatus.COMPLETED },
    );
    expect(qb.andWhere).toHaveBeenCalledWith('booking.status NOT IN (:...excluded)', {
      excluded: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
    });
    expect(result).toEqual([
      expect.objectContaining({
        id: 'b1',
        code: 'BK1',
        paidAmount: 300,
        remainingAmount: 700,
        paymentStatus: 'PARTIAL',
      }),
    ]);
  });

  it('skips loading bookings when nothing is owed', async () => {
    const bookingRepo = { createQueryBuilder: jest.fn(() => makeQb([])), find: jest.fn() };
    const service = new FinanceService({} as any, {} as any, bookingRepo as any);

    await expect(service.findReceivables('prop-1')).resolves.toEqual([]);
    expect(bookingRepo.find).not.toHaveBeenCalled();
  });
});
