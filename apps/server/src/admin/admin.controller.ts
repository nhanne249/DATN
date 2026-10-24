import {
  Controller,
  Get,
  Patch,
  Delete,
  Param,
  Query,
  Request,
  UseGuards,
  NotFoundException,
  BadRequestException,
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
  @ApiOperation({ summary: 'Thống kê tổng quan (số lượng property theo trạng thái)' })
  getStats() {
    return this.adminService.getPropertyStats();
  }

  // ── Properties ─────────────────────────────────────────────────────────────

  @Get('properties')
  @ApiOperation({ summary: 'Danh sách tất cả khách sạn (tùy chọn lọc theo status)' })
  @ApiQuery({ name: 'status', required: false, enum: ['pending', 'active', 'suspended', 'rejected'] })
  getAllProperties(@Query('status') status?: string) {
    return this.adminService.getAllProperties(status);
  }

  @Patch('properties/:id/approve')
  @ApiOperation({ summary: 'Duyệt khách sạn → status=active, mở khoá manager user' })
  async approveProperty(@Param('id') id: string) {
    try {
      return await this.adminService.approveProperty(id);
    } catch {
      throw new NotFoundException('Không tìm thấy khách sạn');
    }
  }

  @Patch('properties/:id/reject')
  @ApiOperation({ summary: 'Từ chối đăng ký khách sạn → status=rejected' })
  async rejectProperty(@Param('id') id: string) {
    try {
      return await this.adminService.rejectProperty(id);
    } catch {
      throw new NotFoundException('Không tìm thấy khách sạn');
    }
  }

  @Patch('properties/:id/suspend')
  @ApiOperation({ summary: 'Đình chỉ khách sạn → status=suspended, khoá tất cả user' })
  async suspendProperty(@Param('id') id: string) {
    try {
      return await this.adminService.suspendProperty(id);
    } catch {
      throw new NotFoundException('Không tìm thấy khách sạn');
    }
  }

  @Patch('properties/:id/restore')
  @ApiOperation({ summary: 'Khôi phục khách sạn → status=active (từ suspended/rejected)' })
  async restoreProperty(@Param('id') id: string) {
    try {
      return await this.adminService.restoreProperty(id);
    } catch {
      throw new NotFoundException('Không tìm thấy khách sạn');
    }
  }

  @Delete('properties/:id')
  @ApiOperation({ summary: 'Xóa vĩnh viễn khách sạn và toàn bộ dữ liệu liên quan' })
  async deleteProperty(@Param('id') id: string) {
    try {
      return await this.adminService.deleteProperty(id);
    } catch {
      throw new NotFoundException('Không tìm thấy khách sạn');
    }
  }

  // ── Users ──────────────────────────────────────────────────────────────────

  @Get('users')
  @ApiOperation({ summary: 'Danh sách tất cả users trong hệ thống' })
  getAllUsers() {
    return this.adminService.getAllUsers();
  }

  @Patch('users/:id/toggle-lock')
  @ApiOperation({ summary: 'Khoá / mở khoá tài khoản user (không thể khoá tài khoản admin)' })
  async toggleUserLock(@Param('id') id: string, @Request() req: RequestWithUser) {
    try {
      return await this.adminService.toggleUserLock(id, req.user.id);
    } catch (e: any) {
      if (e.message === 'User not found') throw new NotFoundException('Không tìm thấy user');
      if (e.message === 'Cannot lock/unlock admin accounts') {
        throw new BadRequestException('Không thể khoá tài khoản admin');
      }
      if (e.message === 'Cannot lock/unlock your own account') {
        throw new BadRequestException('Không thể khoá/mở khoá tài khoản của chính bạn');
      }
      throw e;
    }
  }
}
