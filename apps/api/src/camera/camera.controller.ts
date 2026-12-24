import {
  Controller,
  createParamDecorator,
  ExecutionContext,
  Get,
  HttpCode,
  Body,
  Param,
  Post,
  Query,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { Public } from '../auth/auth.decorators.js';
import type { UploadedImage } from '../enrollment/enrollment.service.js';
import {
  MAX_IMAGE_BYTES,
  UploadErrorsInterceptor,
} from '../enrollment/upload-errors.interceptor.js';
import { CameraGuard } from './camera.guard.js';
import type { CameraIdentity } from './camera.repo.js';
import type { FaceResult } from '../attendance/face-results.js';
import type { TripResult } from '../door/door.processor.js';
import { CameraService, type CameraSession } from './camera.service.js';
import { SetupCommands, type BoardCommand } from './setup-commands.js';

// รูปจากกล้องประตูเล็กกว่ารูปทั่วไป: JPEG ไม่เกิน 1 MB ต่อรูป ไม่เกิน 3 รูป
const DOOR_IMAGE_BYTES = 1024 * 1024;
const DOOR_MAX_IMAGES = 3;

class DoorUploadErrorsInterceptor extends UploadErrorsInterceptor {
  protected override maxBytes = DOOR_IMAGE_BYTES;
}

// ภาพนิ่งตอนตั้งโซน JPEG ไม่เกิน 2 MB
const SNAPSHOT_BYTES = 2 * 1024 * 1024;

class SnapshotUploadErrorsInterceptor extends UploadErrorsInterceptor {
  protected override maxBytes = SNAPSHOT_BYTES;
}

const CurrentCamera = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CameraIdentity =>
    ctx.switchToHttp().getRequest<{ camera: CameraIdentity }>().camera,
);

// เรียกจากโปรแกรมกล้องในห้อง ไม่ใช่ผู้ใช้ที่ login
@Controller('camera')
@Public()
@UseGuards(CameraGuard)
export class CameraController {
  constructor(
    private readonly camera: CameraService,
    private readonly setup: SetupCommands,
  ) {}

  @Get('session')
  session(@CurrentCamera() camera: CameraIdentity): Promise<CameraSession> {
    return this.camera.currentSession(camera);
  }

  @Post('frames')
  @HttpCode(202)
  @UseInterceptors(
    UploadErrorsInterceptor,
    FileInterceptor('image', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }),
  )
  frame(
    @CurrentCamera() camera: CameraIdentity,
    @UploadedFile() file: UploadedImage | undefined,
  ): Promise<{ queued: true }> {
    return this.camera.acceptFrame(camera, file);
  }

  @Post('faces')
  @HttpCode(202)
  faces(
    @CurrentCamera() camera: CameraIdentity,
    @Body() body: unknown,
  ): Promise<{ queued: true; visit?: string[] }> {
    return this.camera.acceptFaces(camera, body);
  }

  // บอร์ดหมุนโซนถามผลรายหน้าของเฟรมที่ส่งไป
  @Get('results')
  results(
    @CurrentCamera() camera: CameraIdentity,
    @Query('frameId') frameId: unknown,
  ): Promise<{ results: FaceResult[] | null; visit: string[] }> {
    return this.camera.frameResults(camera, frameId);
  }

  @Post('door')
  @UseInterceptors(
    DoorUploadErrorsInterceptor,
    FilesInterceptor('images', DOOR_MAX_IMAGES, { limits: { fileSize: DOOR_IMAGE_BYTES } }),
  )
  door(
    @CurrentCamera() camera: CameraIdentity,
    @Body('direction') direction: string | undefined,
    @UploadedFiles() files: UploadedImage[] | undefined,
    @Body('at') at: unknown,
    @Body('crossingId') crossingId: unknown,
  ): Promise<{ trip: TripResult | null }> {
    return this.camera.acceptDoorCrossing(camera, direction, files ?? [], at, crossingId);
  }

  // งานตั้งโซนจากหน้าแอดมิน บอร์ดถามทุก 2 วิตอน setup true ไม่งั้นทุก 30 วิ
  @Get('commands')
  commands(@CurrentCamera() camera: CameraIdentity): {
    setup: boolean;
    commands: BoardCommand[];
  } {
    return this.setup.poll(camera);
  }

  // ผลของคำสั่ง: JSON {ok, presets?|error} หรือ multipart field image (JPEG) ของ snapshot
  @Post('commands/:id')
  @HttpCode(200)
  @UseInterceptors(
    SnapshotUploadErrorsInterceptor,
    FileInterceptor('image', { limits: { fileSize: SNAPSHOT_BYTES, files: 1 } }),
  )
  commandResult(
    @CurrentCamera() camera: CameraIdentity,
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file: UploadedImage | undefined,
  ): { ok: true } {
    this.setup.ack(camera, id, body, file);
    return { ok: true };
  }
}
