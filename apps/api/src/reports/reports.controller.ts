import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AppUser } from '../users/users.service.js';
import { parseBody } from '../common/validate.js';
import { exportOptionsSchema, FORMATS, previewOptionsSchema, type ExportFormat } from './export-options.js';
import { ReportsService } from './reports.service.js';
import {
  attendanceFilterSchema,
  type AttendanceReportResponse,
  type ExamRights,
} from './reports.types.js';

const CONTENT_TYPES: Record<ExportFormat, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
  csv: 'text/csv; charset=utf-8',
};

@Controller('courses/:courseId/reports')
@Roles('teacher', 'admin')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('attendance')
  async getAttendanceReport(
    @CurrentUser() user: AppUser,
    @Param('courseId') courseId: string,
    @Query() query: Record<string, unknown>,
  ): Promise<AttendanceReportResponse> {
    const filter = parseBody(attendanceFilterSchema, query);
    return this.reportsService.getAttendanceReport(user, courseId, filter);
  }

  // ใครหมดสิทธิ์สอบคาบไหน เพราะขาดและลาเกินที่อาจารย์ตั้งไว้
  @Get('exam-rights')
  examRights(@CurrentUser() user: AppUser, @Param('courseId') courseId: string): Promise<ExamRights> {
    return this.reportsService.getExamRights(user, courseId);
  }

  // ข้อมูลชุดเดียวกับไฟล์จริง ใช้แสดงตัวอย่างบนเว็บ
  @Get('attendance/preview')
  preview(
    @CurrentUser() user: AppUser,
    @Param('courseId') courseId: string,
    @Query() query: Record<string, unknown>,
  ) {
    const options = parseBody(previewOptionsSchema, query);
    return this.reportsService.previewExport(user, courseId, options, options.format);
  }

  @Get(FORMATS.map((format) => `attendance/${format}`))
  async exportFile(
    @CurrentUser() user: AppUser,
    @Param('courseId') courseId: string,
    @Query() query: Record<string, unknown>,
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    const options = parseBody(exportOptionsSchema, query);
    const format = FORMATS.find((name) => req.path.toLowerCase().replace(/\/$/, '').endsWith(`/${name}`))!;
    const { fileName, body } = await this.reportsService.exportFile(user, courseId, options, format);

    res.setHeader('Content-Type', CONTENT_TYPES[format]);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="report.${format}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.setHeader('Content-Length', body.length);
    res.end(body);
  }
}

@Controller('me/reports')
@Roles('student')
export class StudentReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('attendance')
  getAttendanceSummary(@CurrentUser() user: AppUser) {
    return this.reportsService.getStudentAttendanceSummary(user);
  }

  @Get('attendance/:courseId')
  getCourseAttendance(
    @CurrentUser() user: AppUser,
    @Param('courseId', new ParseUUIDPipe()) courseId: string,
    @Query() query: Record<string, unknown>,
  ) {
    return this.reportsService.getStudentCourseAttendance(
      user,
      courseId,
      parseBody(attendanceFilterSchema, query),
    );
  }
}
