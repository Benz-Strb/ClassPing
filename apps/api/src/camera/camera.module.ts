import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { BullFrameQueue, FRAME_QUEUE } from '../attendance/frame-queue.js';
import { ZONE_VISITS, ZoneVisits } from '../attendance/zone-visits.js';
import { CLOCK } from '../common/clock.js';
import { DoorModule } from '../door/door.module.js';
import { CameraController } from './camera.controller.js';
import { CameraGuard } from './camera.guard.js';
import { CAMERA_REPO, SupabaseCameraRepo } from './camera.repo.js';
import { CameraService } from './camera.service.js';
import { SetupCommands } from './setup-commands.js';

@Module({
  // AttendanceModule ให้ FaceResults และ ZoneVisits ตัวเดียวกับที่ worker ใช้
  imports: [DoorModule, AttendanceModule],
  controllers: [CameraController],
  providers: [
    CameraService,
    CameraGuard,
    SetupCommands,
    { provide: CAMERA_REPO, useClass: SupabaseCameraRepo },
    { provide: FRAME_QUEUE, useClass: BullFrameQueue },
    { provide: ZONE_VISITS, useExisting: ZoneVisits },
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [CameraService, CAMERA_REPO, SetupCommands],
})
export class CameraModule {}
