import { Inject, Injectable } from '@nestjs/common';
import type { SupabaseClient } from '@supabase/supabase-js';
import { chunk } from '../common/chunk.js';
import { dbError } from '../common/db-error.js';
import { SUPABASE_ADMIN } from '../supabase/supabase.module.js';

// captures/<sessionId>/... ส่วน faces/<userId>/... กับ leave-evidence/<userId>/... ชื่อโฟลเดอร์คือ id ของเจ้าของ
export type Bucket = 'captures' | 'faces' | 'leave-evidence';

export interface StoredFile {
  path: string;
  createdAt: Date;
}

export interface CleanupRepo {
  folders(bucket: Bucket): Promise<string[]>;
  files(bucket: Bucket, folder: string): Promise<StoredFile[]>;
  // id ที่ยังมีเจ้าของอยู่ (คาบหรือผู้ใช้)
  existingOwners(bucket: Bucket, ids: string[]): Promise<Set<string>>;
  // path ไหนใน paths ที่ยังมีแถวในฐานข้อมูลชี้ถึง (ถามทีละไฟล์ ไม่ดึงทั้งโฟลเดอร์ที่อาจเกินลิมิตแถว)
  referenced(bucket: Bucket, paths: string[]): Promise<Set<string>>;
  remove(bucket: Bucket, paths: string[]): Promise<void>;
}

export const CLEANUP_REPO = Symbol('CLEANUP_REPO');

const PAGE = 1000;

const OWNER_TABLE: Record<Bucket, string> = {
  captures: 'sessions',
  faces: 'users',
  'leave-evidence': 'users',
};

// ตารางและคอลัมน์ที่ชี้ถึงไฟล์ในแต่ละ bucket
const REFERENCES: Record<Bucket, { table: string; column: string }[]> = {
  captures: ['attendance', 'unknown_faces', 'door_trips'].map((table) => ({
    table,
    column: 'image_path',
  })),
  faces: [{ table: 'face_profiles', column: 'image_path' }],
  'leave-evidence': [{ table: 'leave_attachments', column: 'storage_path' }],
};

@Injectable()
export class SupabaseCleanupRepo implements CleanupRepo {
  constructor(@Inject(SUPABASE_ADMIN) private readonly db: SupabaseClient) {}

  async folders(bucket: Bucket): Promise<string[]> {
    // โฟลเดอร์ไม่มี id
    return (await this.list(bucket, '')).filter((e) => e.id === null).map((e) => e.name);
  }

  async files(bucket: Bucket, folder: string): Promise<StoredFile[]> {
    const files: StoredFile[] = [];
    for (const e of await this.list(bucket, folder)) {
      // โฟลเดอร์ย่อย (captures/<sessionId>/door/) ลงไปเก็บไฟล์ด้วย path เต็ม
      if (e.id === null) {
        files.push(...(await this.files(bucket, `${folder}/${e.name}`)));
        continue;
      }
      files.push({
        path: `${folder}/${e.name}`,
        // ไม่รู้เวลาอัปโหลด ถือว่าเพิ่งอัปโหลด จะได้ไม่ถูกลบ
        createdAt: e.created_at ? new Date(e.created_at) : new Date(),
      });
    }
    return files;
  }

  async existingOwners(bucket: Bucket, ids: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const batch of chunk(ids, 100)) {
      const { data, error } = await this.db.from(OWNER_TABLE[bucket]).select('id').in('id', batch);
      if (error) throw dbError();
      for (const row of data as { id: string }[]) found.add(row.id);
    }
    return found;
  }

  async referenced(bucket: Bucket, paths: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const { table, column } of REFERENCES[bucket]) {
      for (const batch of chunk(paths, 100)) {
        const { data, error } = await this.db
          .from(table)
          .select(column)
          .in(column, batch);
        if (error) throw dbError();
        // door_trips.image_path เป็น null ได้ (รอบที่ไม่มีรูป)
        for (const row of data as unknown as Record<string, string | null>[]) {
          const path = row[column];
          if (path) found.add(path);
        }
      }
    }
    return found;
  }

  async remove(bucket: Bucket, paths: string[]): Promise<void> {
    for (const batch of chunk(paths, 100)) {
      const { error } = await this.db.storage.from(bucket).remove(batch);
      if (error) throw dbError();
    }
  }

  private async list(bucket: Bucket, prefix: string) {
    const entries: {
      id: string | null;
      name: string;
      created_at: string | null;
    }[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await this.db.storage.from(bucket).list(prefix, {
        limit: PAGE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw dbError();
      entries.push(...data);
      if (data.length < PAGE) return entries;
    }
  }
}
