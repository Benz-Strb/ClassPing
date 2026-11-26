import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Roles } from '../auth/auth.decorators.js';
import type { CameraZones } from '../camera/camera.repo.js';
import type { CameraPreset, CommandView } from '../camera/setup-commands.js';
import { CameraSetupService } from './camera-setup.service.js';

// ตั้งโซนของกล้องเช็คชื่อจากหน้าแอดมิน คำสั่งไปถึงกล้องผ่านบอร์ด (บอร์ดมาถามที่ /camera/commands)
@Controller('admin/cameras')
@Roles('admin')
export class CameraSetupController {
  constructor(private readonly setup: CameraSetupService) {}

  @Get(':cameraId/zones')
  zones(@Param('cameraId') cameraId: string): Promise<CameraZones> {
    return this.setup.zones(cameraId);
  }

  @Put(':cameraId/zones')
  saveZones(@Param('cameraId') cameraId: string, @Body() body: unknown): Promise<CameraZones> {
    return this.setup.saveZones(cameraId, body);
  }

  @Post(':cameraId/setup')
  @HttpCode(200)
  startSetup(
    @Param('cameraId') cameraId: string,
  ): Promise<{ setupUntil: string; commandId: string }> {
    return this.setup.startSetup(cameraId);
  }

  @Get(':cameraId/presets')
  presets(
    @Param('cameraId') cameraId: string,
  ): Promise<{ presets: CameraPreset[] | null; reportedAt: string | null }> {
    return this.setup.presets(cameraId);
  }

  @Get(':cameraId/commands')
  commands(@Param('cameraId') cameraId: string): Promise<CommandView[]> {
    return this.setup.commands(cameraId);
  }

  @Post(':cameraId/goto')
  @HttpCode(202)
  goto(@Param('cameraId') cameraId: string, @Body() body: unknown): Promise<CommandView> {
    return this.setup.goto(cameraId, body);
  }

  @Post(':cameraId/snapshot')
  @HttpCode(202)
  snapshot(@Param('cameraId') cameraId: string, @Body() body: unknown): Promise<CommandView> {
    return this.setup.snapshot(cameraId, body);
  }

  // ภาพมีหน้าคน ไม่ให้เบราว์เซอร์/proxy เก็บไว้
  @Get(':cameraId/snapshot')
  async snapshotImage(
    @Param('cameraId') cameraId: string,
    @Query('preset') preset: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const jpeg = await this.setup.snapshotImage(cameraId, preset);
    res.setHeader('Cache-Control', 'private, no-store');
    res.type('image/jpeg').send(jpeg);
  }
}
