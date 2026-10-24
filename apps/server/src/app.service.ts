import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { User } from './user/entities/user.entity';
import { ROLE } from './user/enum/role';
import { KeepAliveSignal } from './keepalive/keepalive-signal.entity';
import * as bcrypt from 'bcrypt';
import { resolveInitialAdminPassword } from './auth/initial-admin-password';

@Injectable()
export class AppService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AppService.name);

  constructor(private readonly dataSource: DataSource) { }

  async onApplicationBootstrap() {
    this.logger.log('Checking system admin account...');
    try {
      const userRepo = this.dataSource.getRepository(User);
      const admin = await userRepo.findOne({ where: { username: 'admin', role: ROLE.ADMIN } });
      if (!admin) {
        this.logger.log('Super admin account (username: admin) not found. Creating default admin...');
        const { password, generated } = resolveInitialAdminPassword(process.env.ADMIN_INITIAL_PASSWORD);
        const hash = await bcrypt.hash(password, 10);
        await userRepo.save(userRepo.create({
          username: 'admin',
          phone: '+84999999999',
          name: 'Super Admin',
          password: hash,
          role: ROLE.ADMIN,
        }));
        this.logger.log('Super admin account created successfully!');
        if (generated) {
          this.logger.warn(
            `Generated initial password for super admin "admin": ${password} — ` +
            'it is shown only once; log in and change it now (or set ADMIN_INITIAL_PASSWORD before first boot).',
          );
        }
      } else {
        this.logger.log('Super admin account already exists.');
      }
    } catch (err) {
      this.logger.error('Failed to initialize admin account', err);
    }
  }

  getHello(): string {
    return 'Hello World!';
  }

  // Chạy mỗi phút một lần để giữ kết nối database luôn hoạt động bằng cách toggle record trong bảng riêng.
  @Cron(CronExpression.EVERY_MINUTE)
  async handleCronKeepDatabaseAlive() {
    try {
      await this.toggleKeepAliveSignal();
      this.logger.debug('Keepalive signal toggled successfully.');
    } catch (error) {
      this.logger.error('Failed to toggle keepalive signal', error);
    }
  }

  async toggleKeepAliveSignal() {
    const repo = this.dataSource.getRepository(KeepAliveSignal);
    const existing = await repo.findOneBy({ id: 1 });

    if (!existing) {
      await repo.save(repo.create({ id: 1, value: 1 }));
      return;
    }

    await repo.delete({ id: 1 });
  }
}
