import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import { AutoEnrollService } from '../timetables/auto-enroll.service.js';
import type { AppUser } from '../users/users.service.js';
import type { Course, CourseRules } from './courses.repo.js';
import { CoursesService } from './courses.service.js';
import { RosterService, type AddResult, type RosterView } from './roster.service.js';

@Controller('courses')
@Roles('teacher', 'admin')
export class CoursesController {
  constructor(
    private readonly courses: CoursesService,
    private readonly roster: RosterService,
    private readonly autoEnroll: AutoEnrollService,
  ) {}

  @Get()
  list(@CurrentUser() user: AppUser): Promise<Course[]> {
    return this.courses.listFor(user);
  }

  @Post()
  create(@CurrentUser() user: AppUser, @Body() body: unknown): Promise<Course> {
    return this.courses.create(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AppUser, @Param('id') id: string): Promise<Course> {
    return this.courses.getOwned(user, id);
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AppUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<Course> {
    const course = await this.courses.update(user, id, body);
    // แก้รหัสหรือกลุ่มให้ถูกแล้ว ตารางของนักศึกษาที่รออยู่อาจตรงกัน
    await this.autoEnroll.pullStudents([course.id]);
    return course;
  }

  @Get(':id/rules')
  getRules(@CurrentUser() user: AppUser, @Param('id') id: string): Promise<CourseRules> {
    return this.courses.getRules(user, id);
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(@CurrentUser() user: AppUser, @Param('id') id: string): Promise<{ removed: string }> {
    await this.courses.remove(user, id);
    return { removed: id };
  }

  @Put(':id/rules')
  setRules(
    @CurrentUser() user: AppUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<CourseRules> {
    return this.courses.setRules(user, id, body);
  }

  @Get(':id/students')
  students(@CurrentUser() user: AppUser, @Param('id') id: string): Promise<RosterView[]> {
    return this.roster.list(user, id);
  }

  @Post(':id/students')
  addStudents(
    @CurrentUser() user: AppUser,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AddResult> {
    return this.roster.add(user, id, body);
  }

  @Delete(':id/students/:code')
  @HttpCode(200)
  async removeStudent(
    @CurrentUser() user: AppUser,
    @Param('id') id: string,
    @Param('code') code: string,
  ): Promise<{ removed: string }> {
    await this.roster.remove(user, id, code);
    return { removed: code };
  }
}
