import { Module } from '@nestjs/common';
import { CameraModule } from '../camera/camera.module.js';
import { CLOCK } from '../common/clock.js';
import { LeaveOcrClient } from '../leave/leave-ocr.client.js';
import { AdminController } from './admin.controller.js';
import { ADMIN_REPO, SupabaseAdminRepo } from './admin.repo.js';
import { AdminService } from './admin.service.js';
import { CameraSetupController } from './camera-setup.controller.js';
import { CameraSetupService } from './camera-setup.service.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogService } from './catalog.service.js';
import { CurriculaController } from './curricula.controller.js';
import { CATALOG_REPO, SupabaseCatalogRepo } from './catalog.repo.js';

@Module({
  // CameraModule ให้ SetupCommands ตัวเดียวกับที่บอร์ดถาม
  imports: [CameraModule],
  controllers: [AdminController, CameraSetupController, CatalogController, CurriculaController],
  providers: [
    AdminService,
    CameraSetupService,
    { provide: CLOCK, useValue: () => new Date() },
    CatalogService,
    LeaveOcrClient,
    { provide: CATALOG_REPO, useClass: SupabaseCatalogRepo },
    { provide: ADMIN_REPO, useClass: SupabaseAdminRepo },
  ],
})
export class AdminModule {}
