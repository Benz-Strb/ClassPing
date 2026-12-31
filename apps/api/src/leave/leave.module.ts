import { Module } from '@nestjs/common';
import { CLOCK } from '../common/clock.js';
import { NoticesModule } from '../notices/notices.module.js';
import { LeaveOcrClient } from './leave-ocr.client.js';
import { LeaveController } from './leave.controller.js';
import { LEAVE_REPO, SupabaseLeaveRepo } from './leave.repo.js';
import { PreviewLimitGuard, SubmitLimitGuard } from './preview-limit.guard.js';
import { LeaveService } from './leave.service.js';

@Module({
  imports: [NoticesModule],
  controllers: [LeaveController],
  providers: [
    LeaveOcrClient,
    LeaveService,
    PreviewLimitGuard,
    SubmitLimitGuard,
    { provide: CLOCK, useValue: () => new Date() },
    { provide: LEAVE_REPO, useClass: SupabaseLeaveRepo },
  ],
})
export class LeaveModule {}
