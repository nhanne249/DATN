import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOperation } from '@nestjs/swagger';
import { TaskService } from './task.service';
import { AuditLog } from '../audit-log/decorators/audit-log.decorator';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { CreateTaskTemplateDto } from './dto/create-task-template.dto';
import { ScopedPropertyId } from '../booking/scoped-property-id.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { PropertyAccessGuard } from '../auth/guards/property-access.guard';
import { PermissionGuard } from '../auth/guards/permission.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RequirePermission } from '../auth/decorators/require-permission.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';

@ApiTags('tasks')
@Controller('tasks')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard, PropertyAccessGuard, PermissionGuard)
@Roles(...STAFF_ROLES)
export class TaskController {
  constructor(private readonly taskService: TaskService) {}

  @Post()
  @ApiOperation({ summary: 'Create a new task' })
  @AuditLog('CREATE_TASK')
  @RequirePermission('entity.task', 'create')
  create(@Body() createDto: CreateTaskDto) {
    return this.taskService.create(createDto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all tasks for a property' })
  @RequirePermission('entity.task', 'view')
  findAll(@Query('propertyId') propertyId: string) {
    return this.taskService.findAll(propertyId);
  }

  @Post('templates')
  @AuditLog('CREATE_TASK_TEMPLATE')
  @ApiOperation({ summary: 'Create a task template' })
  @RequirePermission('entity.task', 'create')
  createTemplate(@Body() templateDto: CreateTaskTemplateDto) {
    return this.taskService.createTemplate(templateDto);
  }

  @Get('templates')
  @ApiOperation({ summary: 'Get all task templates' })
  @RequirePermission('entity.task', 'view')
  getTemplates(@Query('propertyId') propertyId: string) {
    return this.taskService.getTemplates(propertyId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a task by ID' })
  @RequirePermission('entity.task', 'view')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.taskService.findOne(id, propertyId);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a task' })
  @AuditLog('UPDATE_TASK')
  @RequirePermission('entity.task', 'update')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateDto: UpdateTaskDto,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.taskService.update(id, updateDto, propertyId);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a task' })
  @AuditLog('DELETE_TASK')
  @RequirePermission('entity.task', 'delete')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @ScopedPropertyId() propertyId?: string,
  ) {
    return this.taskService.remove(id, propertyId);
  }
}
