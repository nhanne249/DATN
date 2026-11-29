import { FinanceService } from './finance.service';
import { BookingStatus } from '../booking/entities/booking.entity';
import { PaymentStatus } from '../booking/entities/payment.entity';

describe('FinanceService.findReceivables', () => {
  const makeQb = (rows: unknown[]) => {
    const qb: any = {};
    for (const method of [
      'leftJoin',
      'select',
      'addSelect',
      'where',
      'andWhere',
      'groupBy',
      'having',
    ]) {
      qb[method] = jest.fn(() => qb);
    }
    qb.getRawMany = jest.fn().mockResolvedValue(rows);
    return qb;
  };

  it('aggregates successful payments in SQL and excludes cancelled / no-show bookings', async () => {
    const qb = makeQb([{ id: 'b1', paid: 300 }]);
    const bookingRepo = {
      createQueryBuilder: jest.fn(() => qb),
      find: jest
        .fn()
        .mockResolvedValue([
          { id: 'b1', bookingCode: 'BK1', totalAmount: 1000, rooms: [] },
        ]),
    };
    const service = new FinanceService(
      {} as any,
      {} as any,
      bookingRepo as any,
    );

    const result = await service.findReceivables('prop-1');

    expect(qb.leftJoin).toHaveBeenCalledWith(
      'booking.payments',
      'payment',
      'payment.status = :completed',
      { completed: PaymentStatus.COMPLETED },
    );
    expect(qb.andWhere).toHaveBeenCalledWith(
      'booking.status NOT IN (:...excluded)',
      {
        excluded: [BookingStatus.CANCELLED, BookingStatus.NO_SHOW],
      },
    );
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
    const bookingRepo = {
      createQueryBuilder: jest.fn(() => makeQb([])),
      find: jest.fn(),
    };
    const service = new FinanceService(
      {} as any,
      {} as any,
      bookingRepo as any,
    );

    await expect(service.findReceivables('prop-1')).resolves.toEqual([]);
    expect(bookingRepo.find).not.toHaveBeenCalled();
  });
});

describe('FinanceService expenses — property scope', () => {
  const expenseRepo = {
    findOne: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const service = new FinanceService(expenseRepo as any, {} as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('only finds an expense inside the caller property', async () => {
    expenseRepo.findOne.mockResolvedValue(null);
    await expect(service.findOneExpense('exp-1', 'prop-1')).rejects.toThrow(
      'not found',
    );
    expect(expenseRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'exp-1', propertyId: 'prop-1' },
    });
  });

  it('does not update an expense of another property, nor move one across properties', async () => {
    expenseRepo.findOne.mockResolvedValueOnce(null);
    await expect(
      service.updateExpense('exp-b', { amount: 1 }, 'prop-1'),
    ).rejects.toThrow('not found');
    expect(expenseRepo.update).not.toHaveBeenCalled();

    expenseRepo.findOne.mockResolvedValue({
      id: 'exp-1',
      propertyId: 'prop-1',
    });
    await service.updateExpense(
      'exp-1',
      { amount: 5, propertyId: 'prop-2' },
      'prop-1',
    );
    expect(expenseRepo.update).toHaveBeenCalledWith('exp-1', { amount: 5 });
  });

  it('deletes within the caller property only', async () => {
    expenseRepo.delete.mockResolvedValue({ affected: 0 });
    await expect(service.removeExpense('exp-b', 'prop-1')).rejects.toThrow(
      'not found',
    );
    expect(expenseRepo.delete).toHaveBeenCalledWith({
      id: 'exp-b',
      propertyId: 'prop-1',
    });
  });
});
