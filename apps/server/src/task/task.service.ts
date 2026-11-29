import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { markRoomCleaned } from '../booking/room-availability';
import { Task, TaskStatus, TaskType } from './entities/task.entity';
import { TaskTemplate } from './entities/task-template.entity';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { CreateTaskTemplateDto } from './dto/create-task-template.dto';

/** `{ propertyId }` when the request is scoped to a property (non-admins always are). */
const inScope = (propertyId?: string) => (propertyId ? { propertyId } : {});

@Injectable()
export class TaskService {
  constructor(
    @InjectRepository(Task)
    private taskRepository: Repository<Task>,
    @InjectRepository(TaskTemplate)
    private templateRepository: Repository<TaskTemplate>,
  ) {}

  async create(createDto: CreateTaskDto): Promise<Task> {
    const task = this.taskRepository.create({
      ...createDto,
      completedAt:
        createDto.status === TaskStatus.COMPLETED ? new Date() : null,
    });
    return this.taskRepository.save(task);
  }

  async findAll(propertyId: string): Promise<Task[]> {
    return this.taskRepository.find({
      where: { propertyId },
      relations: ['room', 'assignee'],
    });
  }

  async findOne(id: string, propertyId?: string): Promise<Task> {
    const task = await this.taskRepository.findOne({
      where: { id, ...inScope(propertyId) },
      relations: ['room', 'assignee', 'booking'],
    });
    if (!task) throw new NotFoundException(`Task with ID ${id} not found`);
    return task;
  }

  async update(
    id: string,
    updateDto: UpdateTaskDto,
    propertyId?: string,
  ): Promise<Task> {
    await this.taskRepository.manager.transaction(async (manager) => {
      const current = await manager.findOne(Task, {
        where: { id, ...inScope(propertyId) },
        select: {
          id: true,
          status: true,
          completedAt: true,
          type: true,
          roomId: true,
          propertyId: true,
        },
      });
      if (!current) throw new NotFoundException(`Task with ID ${id} not found`);

      const changes: Partial<Task> = { ...(updateDto as Partial<Task>) };
      if (updateDto.status === TaskStatus.COMPLETED) {
        // Keep the original completion time when re-saving a completed task
        if (current.status !== TaskStatus.COMPLETED || !current.completedAt) {
          changes.completedAt = new Date();
        }
      } else if (updateDto.status) {
        changes.completedAt = null; // reopened
      }

      await manager.update(Task, id, changes);

      const completing =
        updateDto.status === TaskStatus.COMPLETED &&
        current.status !== TaskStatus.COMPLETED;
      if (completing) {
        await this.onTaskCompleted(manager, {
          type: updateDto.type ?? current.type,
          roomId: updateDto.roomId ?? current.roomId,
          propertyId: updateDto.propertyId ?? current.propertyId,
        });
      }
    });
    return this.findOne(id, propertyId);
  }

  /** A finished housekeeping task frees its CLEANING room. */
  private async onTaskCompleted(
    manager: EntityManager,
    task: Pick<Task, 'type' | 'roomId' | 'propertyId'>,
  ): Promise<void> {
    if (task.type === TaskType.HOUSEKEEPING && task.roomId) {
      await markRoomCleaned(manager, task.propertyId, task.roomId);
    }
  }

  async remove(id: string, propertyId?: string): Promise<void> {
    const result = await this.taskRepository.delete({
      id,
      ...inScope(propertyId),
    });
    if (result.affected === 0)
      throw new NotFoundException(`Task with ID ${id} not found`);
  }

  // Template methods
  async createTemplate(dto: CreateTaskTemplateDto): Promise<TaskTemplate> {
    const template = this.templateRepository.create({
      name: dto.name,
      type: dto.type,
      description: dto.description,
      subtasks: dto.subtasks ?? [],
      propertyId: dto.propertyId,
    });
    return this.templateRepository.save(template);
  }

  async getTemplates(propertyId: string): Promise<TaskTemplate[]> {
    return this.templateRepository.find({ where: { propertyId } });
  }
}
