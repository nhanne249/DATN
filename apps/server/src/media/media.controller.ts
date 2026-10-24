import {
  Controller,
  Post,
  UseInterceptors,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  Delete,
  Param,
  Req,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import {
  MediaService,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  type MediaUploadFile,
} from './media.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { STAFF_ROLES } from '../auth/constants/role-groups.constant';
import { RequestWithUser } from '../common/interfaces/request-with-user.interface';
import { ApiTags, ApiOperation, ApiConsumes, ApiBody } from '@nestjs/swagger';

// Multer buffers uploads in memory: cap size and count so a request can't exhaust it
const singleUploadLimits = { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10 } };
const multiUploadLimits = {
  limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_UPLOAD_FILES, fields: 10 },
};

@ApiTags('Media')
@Controller('media')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(...STAFF_ROLES)
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @ApiOperation({ summary: 'Upload a single image (jpg/png/webp/gif, max 5 MB)' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        file: {
          type: 'string',
          format: 'binary',
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file', singleUploadLimits))
  async uploadFile(
    @UploadedFile() file: MediaUploadFile,
    @Req() req: RequestWithUser,
  ) {
    return this.mediaService.uploadFile(file, req.user);
  }

  @Post('upload-multiple')
  @ApiOperation({ summary: `Upload up to ${MAX_UPLOAD_FILES} images (jpg/png/webp/gif, max 5 MB each)` })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
      },
    },
  })
  @UseInterceptors(FilesInterceptor('files', MAX_UPLOAD_FILES, multiUploadLimits))
  async uploadFiles(
    @UploadedFiles() files: MediaUploadFile[],
    @Req() req: RequestWithUser,
  ) {
    return this.mediaService.uploadFiles(files, req.user);
  }

  @Delete(':filename')
  @ApiOperation({ summary: 'Delete an uploaded file of your property' })
  async deleteFile(
    @Param('filename') filename: string,
    @Req() req: RequestWithUser,
  ) {
    return this.mediaService.deleteFile(filename, req.user);
  }
}
