import { Module } from '@nestjs/common';
import { CLOCK } from '../common/clock.js';
import { CoursesModule } from '../courses/courses.module.js';
import { ExpoPush } from './expo-push.js';
import { LiveSignal } from './live-signal.js';
import { NoticeQueue } from './notice-queue.js';
import { NoticeSender } from './notice-sender.js';
import { NoticesController } from './notices.controller.js';
import { NoticesRepo } from './notices.repo.js';
import { NoticesService } from './notices.service.js';

@Module({
  imports: [CoursesModule],
  controllers: [NoticesController],
  providers: [
    NoticesService,
    NoticesRepo,
    ExpoPush,
    LiveSignal,
    NoticeSender,
    NoticeQueue,
    { provide: CLOCK, useValue: () => new Date() },
  ],
  exports: [NoticeQueue, NoticeSender],
})
export class NoticesModule {}
