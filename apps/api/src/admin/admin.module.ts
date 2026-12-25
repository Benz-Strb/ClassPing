import { Module } from '@nestjs/common';
import { CameraModule } from '../camera/camera.module.js';
import { CLOCK } from '../common/clock.js';
import { AdminController } from './admin.controller.js';
import { ADMIN_REPO, SupabaseAdminRepo } from './admin.repo.js';
import { AdminService } from './admin.service.js';
import { CameraSetupController } from './camera-setup.controller.js';
import { CameraSetupService } from './camera-setup.service.js';

@Module({
  // CameraModule ให้ SetupCommands ตัวเดียวกับที่บอร์ดถาม
  imports: [CameraModule],
  controllers: [AdminController, CameraSetupController],
  providers: [
    AdminService,
    CameraSetupService,
    { provide: CLOCK, useValue: () => new Date() },
    { provide: ADMIN_REPO, useClass: SupabaseAdminRepo },
  ],
})
export class AdminModule {}
