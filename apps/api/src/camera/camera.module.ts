import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module.js';
import { BullFrameQueue, FRAME_QUEUE } from '../attendance/frame-queue.js';
import { CLOCK } from '../common/clock.js';
import { DoorModule } from '../door/door.module.js';
import { CameraController } from './camera.controller.js';
import { CameraGuard } from './camera.guard.js';
import { CAMERA_REPO, SupabaseCameraRepo } from './camera.repo.js';
import { CameraService } from './camera.service.js';
import { noZoneVisits, ZONE_VISITS } from './zone-visits.js';

@Module({
  // AttendanceModule ให้ FaceResults ตัวเดียวกับที่ worker เขียน
  imports: [DoorModule, AttendanceModule],
  controllers: [CameraController],
  providers: [
    CameraService,
    CameraGuard,
    { provide: CAMERA_REPO, useClass: SupabaseCameraRepo },
    { provide: FRAME_QUEUE, useClass: BullFrameQueue },
    { provide: ZONE_VISITS, useValue: noZoneVisits },
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [CameraService, CAMERA_REPO],
})
export class CameraModule {}
