import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MediaService } from './media.service';
import { MediaController } from './media.controller';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { User } from '../user/entities/user.entity';

@Module({
  imports: [AuditLogModule, TypeOrmModule.forFeature([User])],
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
