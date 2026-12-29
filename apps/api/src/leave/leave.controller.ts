import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AppError } from '../common/app-error.js';
import { EvidenceUploadErrorsInterceptor } from '../enrollment/upload-errors.interceptor.js';
import type { AppUser } from '../users/users.service.js';
import { PreviewLimitGuard, SubmitLimitGuard } from './preview-limit.guard.js';
import { LeaveService, MAX_EVIDENCE_BYTES, evidenceName, type LeaveEvidence } from './leave.service.js';

@Controller('leave-requests')
@Roles('student')
export class LeaveController {
  constructor(private readonly leave: LeaveService) {}

  @Get('mine')
  @Roles('student')
  listMine(@CurrentUser() user: AppUser) {
    return this.leave.listMine(user);
  }

  @Get('sessions')
  @Roles('student')
  listSessions(@CurrentUser() user: AppUser) {
    return this.leave.listSessions(user);
  }

  @Get('review')
  @Roles('teacher')
  listForTeacher(@CurrentUser() user: AppUser) {
    return this.leave.listForTeacher(user);
  }

  @Get('pending')
  @Roles('teacher')
  listPending(@CurrentUser() user: AppUser) {
    return this.leave.listPending(user);
  }

  @Get(':id/evidence')
  @Roles('student', 'teacher')
  evidence(@CurrentUser() user: AppUser, @Param('id') id: string) {
    return this.leave.evidenceUrl(user, id);
  }

  @Post('preview')
  @HttpCode(200)
  @UseGuards(PreviewLimitGuard)
  @UseInterceptors(
    EvidenceUploadErrorsInterceptor,
    FileInterceptor('evidence', { limits: { fileSize: MAX_EVIDENCE_BYTES }, defParamCharset: 'utf8' }),
  )
  preview(
    @CurrentUser() user: AppUser,
    @Body('sessionId') sessionId: string,
    @UploadedFile() evidence?: LeaveEvidence,
  ) {
    return this.leave.preview(user, sessionId, evidence);
  }

  @Post()
  @HttpCode(201)
  @UseGuards(SubmitLimitGuard)
  @UseInterceptors(
    EvidenceUploadErrorsInterceptor,
    FileInterceptor('evidence', { limits: { fileSize: MAX_EVIDENCE_BYTES }, defParamCharset: 'utf8' }),
  )
  submit(
    @CurrentUser() user: AppUser,
    @Body('sessionId') sessionId: string,
    @Body('reason') reason: string,
    @UploadedFile() evidence?: LeaveEvidence,
    @Body('documentDetails') rawDetails?: string,
    @Body('sessionIds') rawSessionIds?: string,
    @Body('fileName') fileName?: unknown,
  ) {
    let documentDetails: unknown;
    if (rawDetails !== undefined) {
      try { documentDetails = JSON.parse(rawDetails); }
      catch { throw new AppError(400, 'BAD_REQUEST', 'ข้อมูลร่างเอกสารไม่ถูกต้อง'); }
      if (documentDetails === null) throw new AppError(400, 'BAD_REQUEST', 'ข้อมูลร่างเอกสารไม่ถูกต้อง');
    }
    let selection: string | string[] = sessionId;
    if (rawSessionIds !== undefined) {
      try {
        const value: unknown = JSON.parse(rawSessionIds);
        if (!Array.isArray(value)) throw new Error();
        selection = value;
      } catch {
        throw new AppError(400, 'BAD_REQUEST', 'รายการคาบเรียนไม่ถูกต้อง');
      }
    }
    const named = evidence && { ...evidence, originalname: evidenceName(fileName, evidence.originalname) };
    return this.leave.submit(user, selection, reason, named, documentDetails);
  }

  @Post(':id/review')
  @HttpCode(200)
  @Roles('teacher')
  review(
    @CurrentUser() user: AppUser,
    @Param('id') id: string,
    @Body('decision') decision: 'approved' | 'rejected',
    @Body('reviewNote') reviewNote?: unknown,
    @Body('replaceCheckIn') replaceCheckIn?: unknown,
  ) {
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new AppError(
        400,
        'BAD_REQUEST',
        'decision ต้องเป็น approved หรือ rejected',
      );
    }
    return this.leave.review(user, id, decision, reviewNote, replaceCheckIn);
  }
}
