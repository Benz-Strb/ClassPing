import { Body, Controller, Delete, Get, Post, Put, Query } from '@nestjs/common';
import { CurrentUser, Roles } from '../auth/auth.decorators.js';
import type { AppUser } from '../users/users.service.js';
import { NoticesService } from './notices.service.js';

@Controller('me')
@Roles('student')
export class NoticesController {
  constructor(private readonly notices: NoticesService) {}

  @Get('notices')
  list(@CurrentUser() user: AppUser, @Query('lang') lang: unknown) {
    return this.notices.list(user, lang);
  }

  @Get('notices/unread')
  unread(@CurrentUser() user: AppUser) {
    return this.notices.unread(user);
  }

  @Post('notices/seen')
  seen(@CurrentUser() user: AppUser, @Body() body: unknown) {
    return this.notices.seen(user, body);
  }

  @Get('notices/settings')
  settings(@CurrentUser() user: AppUser) {
    return this.notices.settings(user);
  }

  @Put('notices/settings')
  saveSettings(@CurrentUser() user: AppUser, @Body() body: unknown) {
    return this.notices.saveSettings(user, body);
  }

  @Put('push-device')
  setDevice(@CurrentUser() user: AppUser, @Body() body: unknown) {
    return this.notices.setDevice(user, body);
  }

  @Delete('push-device')
  removeDevice(@CurrentUser() user: AppUser, @Body() body: unknown) {
    return this.notices.removeDevice(user, body);
  }
}
