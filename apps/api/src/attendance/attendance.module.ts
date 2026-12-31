import { Module } from '@nestjs/common';
import { CLOCK } from '../common/clock.js';
import { CoursesModule } from '../courses/courses.module.js';
import { RosterService } from '../courses/roster.service.js';
import { DoorModule } from '../door/door.module.js';
import { OutOfRoomController } from '../door/out-of-room.controller.js';
import { TripsController } from '../door/trips.controller.js';
import { TripsService } from '../door/trips.service.js';
import { FaceClient } from '../face/face.client.js';
import { NoticesModule } from '../notices/notices.module.js';
import { ATTENDANCE_ADMIN_REPO, SupabaseAttendanceAdminRepo } from './attendance-admin.repo.js';
import { AttendanceController } from './attendance.controller.js';
import { ATTENDANCE_REPO, SupabaseAttendanceRepo } from './attendance.repo.js';
import { AttendanceService } from './attendance.service.js';
import { FaceResults } from './face-results.js';
import { FRAME_DEPS, FrameProcessor, type FrameDeps } from './frame.processor.js';
import { FrameWorker } from './frame.worker.js';
import { LiveFaces } from './live-faces.js';
import { LiveStreaks } from './live-streaks.js';
import { RejectedGuesses } from './rejected-guesses.js';
import { StudentZones } from './student-zones.js';
import { UnknownCleanupRunner } from './unknown-cleanup.runner.js';
import { ZoneVisits } from './zone-visits.js';

@Module({
  imports: [CoursesModule, DoorModule, NoticesModule],
  controllers: [AttendanceController, TripsController, OutOfRoomController],
  providers: [
    AttendanceService,
    TripsService,
    FrameProcessor,
    FrameWorker,
    RejectedGuesses,
    LiveFaces,
    LiveStreaks,
    FaceResults,
    StudentZones,
    ZoneVisits,
    UnknownCleanupRunner,
    { provide: ATTENDANCE_REPO, useClass: SupabaseAttendanceRepo },
    { provide: ATTENDANCE_ADMIN_REPO, useClass: SupabaseAttendanceAdminRepo },
    {
      provide: FRAME_DEPS,
      inject: [FaceClient, RosterService],
      useFactory: (face: FaceClient, roster: RosterService): FrameDeps => ({
        detect: (image, mime, opts) => face.detect(image, mime, opts),
        verifyCrop: async (crop) => {
          const { faces } = await face.detect(crop, 'image/jpeg');
          if (!faces.length) return null;
          const area = (f: (typeof faces)[number]) =>
            (f.bbox[2] - f.bbox[0]) * (f.bbox[3] - f.bbox[1]);
          return faces.reduce((a, b) => (area(b) > area(a) ? b : a)).embedding;
        },
        model: () => face.model(),
        enrolledUserIds: (courseId) => roster.enrolledUserIds(courseId),
      }),
    },
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [FrameWorker, UnknownCleanupRunner, LiveFaces, FaceResults, StudentZones, ZoneVisits],
})
export class AttendanceModule {}
