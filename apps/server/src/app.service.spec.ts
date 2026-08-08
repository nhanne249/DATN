import { AppService } from './app.service';
import { KeepAliveSignal } from './keepalive/keepalive-signal.entity';

describe('AppService keepalive cron', () => {
    it('inserts a keepalive row when none exists', async () => {
        const repo = {
            findOneBy: jest.fn().mockResolvedValue(null),
            create: jest.fn((value: Partial<KeepAliveSignal>) => value),
            save: jest.fn().mockResolvedValue({ id: 1, value: 1 }),
            delete: jest.fn().mockResolvedValue({}),
        };

        const dataSource = {
            getRepository: jest.fn().mockReturnValue(repo),
        } as any;

        const service = new AppService(dataSource);

        await service.toggleKeepAliveSignal();

        expect(repo.findOneBy).toHaveBeenCalledWith({ id: 1 });
        expect(repo.create).toHaveBeenCalledWith({ id: 1, value: 1 });
        expect(repo.save).toHaveBeenCalled();
        expect(repo.delete).not.toHaveBeenCalled();
    });

    it('deletes the keepalive row when it already exists', async () => {
        const repo = {
            findOneBy: jest.fn().mockResolvedValue({ id: 1, value: 1 }),
            create: jest.fn(),
            save: jest.fn(),
            delete: jest.fn().mockResolvedValue({}),
        };

        const dataSource = {
            getRepository: jest.fn().mockReturnValue(repo),
        } as any;

        const service = new AppService(dataSource);

        await service.toggleKeepAliveSignal();

        expect(repo.delete).toHaveBeenCalledWith({ id: 1 });
        expect(repo.save).not.toHaveBeenCalled();
    });
});
