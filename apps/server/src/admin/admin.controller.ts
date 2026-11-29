import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Request,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiOperation,
  ApiQuery,
} from '@nestjs/swagger';
import { AdminService } from './admin.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { ROLE } from '../user/enum/role';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';

@ApiTags('Admin')
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(ROLE.ADMIN)
@ApiBearerAuth()
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // ── Stats ──────────────────────────────────────────────────────────────────

  @Get('stats')
  @ApiOperation({
    summary: 'Thống kê tổng quan (số lượng property theo trạng thái)',
  })
  getStats() {
    return this.adminService.getPropertyStats();
  }

  // ── Properties ─────────────────────────────────────────────────────────────

  @Get('properties')
  @ApiOperation({
    summary: 'Danh sách tất cả khách sạn (tùy chọn lọc theo status)',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['pending', 'active', 'suspended', 'rejected'],
  })
  getAllProperties(@Query('status') status?: string) {
    return this.adminService.getAllProperties(status);
  }

  @Patch('properties/:id/approve')
  @ApiOperation({
    summary: 'Duyệt khách sạn → status=active, mở khoá manager user',
  })
  approveProperty(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.approveProperty(id);
  }

  @Patch('properties/:id/reject')
  @ApiOperation({ summary: 'Từ chối đăng ký khách sạn → status=rejected' })
  rejectProperty(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.rejectProperty(id);
  }

  @Patch('properties/:id/suspend')
  @ApiOperation({
    summary: 'Đình chỉ khách sạn → status=suspended, khoá tất cả user',
  })
  suspendProperty(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.suspendProperty(id);
  }

  @Patch('properties/:id/restore')
  @ApiOperation({
    summary: 'Khôi phục khách sạn → status=active (từ suspended/rejected)',
  })
  restoreProperty(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.restoreProperty(id);
  }

  @Delete('properties/:id')
  @ApiOperation({
    summary: 'Xóa vĩnh viễn khách sạn và toàn bộ dữ liệu liên quan',
  })
  deleteProperty(@Param('id', ParseUUIDPipe) id: string) {
    return this.adminService.deleteProperty(id);
  }

  // ── Users ──────────────────────────────────────────────────────────────────

  @Get('users')
  @ApiOperation({ summary: 'Danh sách tất cả users trong hệ thống' })
  getAllUsers() {
    return this.adminService.getAllUsers();
  }

  @Patch('users/:id/toggle-lock')
  @ApiOperation({
    summary: 'Khoá / mở khoá tài khoản user (không thể khoá tài khoản admin)',
  })
  toggleUserLock(
    @Param('id', ParseUUIDPipe) id: string,
    @Request() req: RequestWithUser,
  ) {
    // The service throws the HTTP errors itself (404 / 400 / 403)
    return this.adminService.toggleUserLock(id, req.user.id);
  }
}
