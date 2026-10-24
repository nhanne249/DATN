import { TaskService } from './task.service';
import { TaskStatus } from './entities/task.entity';

describe('TaskService', () => {
  const taskRepo = {
    create: jest.fn((value: unknown) => value),
    save: jest.fn(async (value: unknown) => value),
    findOne: jest.fn(),
    update: jest.fn(),
  };
  const service = new TaskService(taskRepo as any, {} as any);

  beforeEach(() => jest.clearAllMocks());

  it('sets completedAt when a task becomes completed', async () => {
    taskRepo.findOne.mockResolvedValue({ id: 't1', status: TaskStatus.IN_PROGRESS, completedAt: null });
    await service.update('t1', { status: TaskStatus.COMPLETED });
    expect(taskRepo.update).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ status: TaskStatus.COMPLETED, completedAt: expect.any(Date) }),
    );
  });

  it('clears completedAt when a completed task is reopened', async () => {
    taskRepo.findOne.mockResolvedValue({ id: 't1', status: TaskStatus.COMPLETED, completedAt: new Date() });
    await service.update('t1', { status: TaskStatus.PENDING });
    expect(taskRepo.update).toHaveBeenCalledWith(
      't1',
      expect.objectContaining({ status: TaskStatus.PENDING, completedAt: null }),
    );
  });

  it('leaves completedAt alone when the status is not part of the update', async () => {
    taskRepo.findOne.mockResolvedValue({ id: 't1', status: TaskStatus.COMPLETED, completedAt: new Date() });
    await service.update('t1', { title: 'Renamed' });
    expect(taskRepo.update).toHaveBeenCalledWith('t1', { title: 'Renamed' });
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
