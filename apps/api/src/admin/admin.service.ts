import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Role } from '../auth/role-from-email.js';
import { hashToken, newToken } from '../camera/camera-token.js';
import { AppError } from '../common/app-error.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { parseBody } from '../common/validate.js';
import {
  ADMIN_REPO,
  type AdminRepo,
  type AdminUser,
  type CameraView,
  type RoomView,
  type VideoViewRow,
} from './admin.repo.js';
import { addDays, bangkokDate, daysBetween, TZ_OFFSET } from '../sessions/plan-day.js';

const uuid = z.uuid({ error: 'รหัสไม่ถูกต้อง' });
const roleSchema = z.object({ role: z.enum(['student', 'teacher', 'admin']) });
const cameraKindSchema = z.object({
  kind: z
    .enum(['front', 'door', 'overview'], {
      error: 'ชนิดกล้องต้องเป็น front, door หรือ overview',
    })
    .default('front'),
});
const roomSchema = z.object({
  name: z
    .string({ error: 'กรุณาใส่ชื่อห้อง' })
    .trim()
    .min(1, { error: 'กรุณาใส่ชื่อห้อง' })
    .max(100, { error: 'ชื่อห้องยาวเกิน 100 ตัว' }),
});

const MAX_VIEW_DAYS = 31;
const viewRangeSchema = z
  .object({
    from: z.iso.date({ error: 'วันที่เริ่มต้นต้องเป็นรูปแบบ YYYY-MM-DD' }).optional(),
    to: z.iso.date({ error: 'วันที่สิ้นสุดต้องเป็นรูปแบบ YYYY-MM-DD' }).optional(),
  })
  .refine((r) => !r.from || !r.to || r.from <= r.to, {
    error: 'วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด',
  });

@Injectable()
export class AdminService {
  constructor(
    @Inject(ADMIN_REPO) private readonly repo: AdminRepo,
    @Inject(APP_CONFIG) private readonly config?: AppConfig,
  ) {}

  // ไม่ส่งวันที่ = 7 วันล่าสุดตามเวลาไทย เลือกได้ไม่เกิน 31 วัน
  async listVideoViews(query: unknown): Promise<VideoViewRow[]> {
    const input = parseBody(viewRangeSchema, query ?? {});
    const to = input.to ?? (input.from ? addDays(input.from, 6) : bangkokDate(new Date()));
    const from = input.from ?? addDays(to, -6);
    if (daysBetween(from, to) + 1 > MAX_VIEW_DAYS) {
      throw new AppError(400, 'RANGE_TOO_LONG', `เลือกช่วงวันที่ได้ไม่เกิน ${MAX_VIEW_DAYS} วัน`);
    }
    return this.repo.listVideoViews(
      `${from}T00:00:00${TZ_OFFSET}`,
      `${addDays(to, 1)}T00:00:00${TZ_OFFSET}`,
    );
  }

  listUsers(): Promise<AdminUser[]> {
    return this.repo.listUsers();
  }

  async changeRole(id: string, body: unknown): Promise<AdminUser> {
    const userId = parseBody(uuid, id);
    const { role } = parseBody(roleSchema, body);
    // เมลใน ADMIN_EMAILS ถูกยกกลับเป็นแอดมินทุกคำขอ เปลี่ยนแล้วไม่มีผลจริง
    if (role !== 'admin') {
      const target = await this.repo.findUser(userId);
      const locked = (this.config?.adminEmails ?? []).includes(
        target?.email.trim().toLowerCase() ?? '',
      );
      if (locked) {
        throw new AppError(
          400,
          'ADMIN_EMAIL_LOCKED',
          'เมลนี้ถูกกำหนดเป็นผู้ดูแลระบบในการตั้งค่าเซิร์ฟเวอร์ เปลี่ยนบทบาทไม่ได้',
        );
      }
    }
    if (role !== 'teacher') {
      const count = await this.repo.countTaughtCourses(userId);
      if (count > 0) {
        throw new AppError(
          409,
          'TEACHER_HAS_COURSES',
          `ผู้ใช้นี้ยังรับผิดชอบ ${count} รายวิชา กรุณาเปลี่ยนผู้สอนก่อนเปลี่ยนบทบาท`,
        );
      }
    }
    const user = await this.repo.updateUserRole(userId, role as Role);
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'ไม่พบผู้ใช้นี้');
    return user;
  }

  listRooms(): Promise<RoomView[]> {
    return this.repo.listRooms();
  }

  async createRoom(body: unknown): Promise<RoomView> {
    const { name } = parseBody(roomSchema, body);
    return await this.repo.createRoom(name);
  }

  async importRooms(body: unknown) {
    const { names } = parseBody(z.object({ names: roomSchema.shape.name.array().min(1).max(1000) }), body);
    const key = (name: string) => name.trim().normalize('NFKC').toUpperCase();
    const seen = new Set((await this.repo.listRooms()).map(room => key(room.name)));
    const pending = names.filter(name => {
      const id = key(name);
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    const added = pending.length ? await this.repo.importRooms(pending) : [];
    return { added, skipped: names.length - added.length };
  }

  listCameras(): Promise<CameraView[]> {
    return this.repo.listCameras();
  }

  async createCameraToken(
    roomId: string,
    body?: unknown,
  ): Promise<{ cameraId: string; roomId: string; token: string }> {
    const id = parseBody(uuid, roomId);
    const { kind } = parseBody(cameraKindSchema, body ?? {});
    if (!(await this.repo.findRoom(id))) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'ไม่พบห้องนี้');
    }
    const token = newToken();
    const camera = await this.repo.saveCameraToken(id, hashToken(token), kind);
    return { cameraId: camera.id, roomId: camera.roomId, token };
  }

  // เว็บแคมเดิมของห้องกลายเป็นกล้องภาพรวม (id เดิม วิดีโอเก่าดูต่อได้) แล้วออก token front ใหม่ให้บอร์ด
  async convertFrontToOverview(roomId: string): Promise<{
    cameraId: string;
    roomId: string;
    token: string;
    overviewCameraId: string;
  }> {
    const id = parseBody(uuid, roomId);
    if (!(await this.repo.findRoom(id))) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'ไม่พบห้องนี้');
    }
    if (await this.repo.findCameraId(id, 'overview')) {
      throw new AppError(409, 'OVERVIEW_EXISTS', 'ห้องนี้มีกล้องภาพรวมแล้ว');
    }
    const front = await this.repo.findCameraId(id, 'front');
    if (!front) throw new AppError(409, 'NO_FRONT_CAMERA', 'ห้องนี้ยังไม่มีกล้องหน้าห้อง');

    // unique (room_id, kind) ห้ามใส่ front ใหม่ก่อน จึงเปลี่ยนชนิดตัวเดิมก่อนแล้วค่อยใส่
    await this.repo.setCameraKind(front, 'overview');
    const token = newToken();
    try {
      const board = await this.repo.saveCameraToken(id, hashToken(token), 'front');
      return { cameraId: board.id, roomId: board.roomId, token, overviewCameraId: front };
    } catch (error) {
      await this.repo.setCameraKind(front, 'front');
      throw error;
    }
  }
}
