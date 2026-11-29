import { TaskService } from './task.service';
import { Task, TaskStatus, TaskType } from './entities/task.entity';
import { markRoomCleaned } from '../booking/room-availability';

jest.mock('../booking/room-availability', () => ({
  markRoomCleaned: jest.fn(),
}));

describe('TaskService', () => {
  const manager = {
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const taskRepo = {
    create: jest.fn((value: unknown) => value),
    save: jest.fn((value: unknown) => Promise.resolve(value)),
    findOne: jest.fn(() => Promise.resolve({ id: 't1' })),
    update: jest.fn(),
    manager: {
      transaction: jest.fn((cb: (m: typeof manager) => unknown) =>
        Promise.resolve(cb(manager)),
      ),
    },
  };
  const service = new TaskService(taskRepo as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  const current = (overrides: Partial<Task> = {}) => ({
    id: 't1',
    status: TaskStatus.IN_PROGRESS,
    completedAt: null,
    type: TaskType.HOUSEKEEPING,
    roomId: 'room-1',
    propertyId: 'prop-1',
    ...overrides,
  });

  it('sets completedAt when a task becomes completed', async () => {
    manager.findOne.mockResolvedValue(current());
    await service.update('t1', { status: TaskStatus.COMPLETED });
    expect(manager.update).toHaveBeenCalledWith(
      Task,
      't1',
      expect.objectContaining({
        status: TaskStatus.COMPLETED,
        completedAt: expect.any(Date),
      }),
    );
  });

  it('clears completedAt when a completed task is reopened', async () => {
    manager.findOne.mockResolvedValue(
      current({ status: TaskStatus.COMPLETED, completedAt: new Date() }),
    );
    await service.update('t1', { status: TaskStatus.PENDING });
    expect(manager.update).toHaveBeenCalledWith(
      Task,
      't1',
      expect.objectContaining({
        status: TaskStatus.PENDING,
        completedAt: null,
      }),
    );
  });

  it('leaves completedAt alone when the status is not part of the update', async () => {
    manager.findOne.mockResolvedValue(
      current({ status: TaskStatus.COMPLETED, completedAt: new Date() }),
    );
    await service.update('t1', { title: 'Renamed' });
    expect(manager.update).toHaveBeenCalledWith(Task, 't1', {
      title: 'Renamed',
    });
  });

  it('frees the room when a housekeeping task is completed', async () => {
    manager.findOne.mockResolvedValue(current());
    await service.update('t1', { status: TaskStatus.COMPLETED });
    expect(markRoomCleaned).toHaveBeenCalledWith(manager, 'prop-1', 'room-1');
  });

  it('does not touch the room for non-housekeeping or already completed tasks', async () => {
    manager.findOne.mockResolvedValue(current({ type: TaskType.MAINTENANCE }));
    await service.update('t1', { status: TaskStatus.COMPLETED });
    manager.findOne.mockResolvedValue(
      current({ status: TaskStatus.COMPLETED, completedAt: new Date() }),
    );
    await service.update('t1', { status: TaskStatus.COMPLETED });
    manager.findOne.mockResolvedValue(current({ roomId: undefined }));
    await service.update('t1', { status: TaskStatus.COMPLETED });
    expect(markRoomCleaned).not.toHaveBeenCalled();
  });

  it('stamps completedAt on tasks created as completed', async () => {
    const task: any = await service.create({
      title: 'Done already',
      status: TaskStatus.COMPLETED,
      propertyId: 'prop-1',
    });
    expect(task.completedAt).toBeInstanceOf(Date);
  });
});
