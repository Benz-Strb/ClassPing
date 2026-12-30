import { createClient } from '@supabase/supabase-js';

export interface DbRequest {
  method: string;
  // เช่น courses, rpc/remove_enrollment, object/sign/faces
  path: string;
  // เงื่อนไขของคอลัมน์เดียวกันต่อกันด้วย ' & '
  query: Record<string, string>;
  body: unknown;
  // วิธีเขียนที่ขอฐานข้อมูล เช่น เจอแถวซ้ำแล้วข้าม
  prefer: string;
  // อัปโหลดไฟล์แบบทับของเดิมได้
  overwrite: boolean;
  // ขอแถวเดียว ต้องตอบเป็นแถว ไม่ใช่รายการ
  single: boolean;
}

// ใช้ตัวเชื่อม Supabase ตัวจริง แต่คำขอไม่ออกเน็ต answer ตอบแทนฐานข้อมูล
export function fakeDb(answer: (request: DbRequest) => unknown) {
  const requests: DbRequest[] = [];
  const db = createClient('http://db.test', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : input);
        const query: Record<string, string> = {};
        for (const [key, value] of url.searchParams) {
          query[key] = key in query ? `${query[key]} & ${value}` : value;
        }
        const headers = new Headers(init?.headers);
        const request: DbRequest = {
          method: init?.method ?? 'GET',
          path: url.pathname.replace(/^\/(rest|storage)\/v1\//, ''),
          query,
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body,
          prefer: headers.get('prefer') ?? '',
          overwrite: headers.get('x-upsert') === 'true',
          single: headers.get('accept')?.includes('pgrst.object') ?? false,
        };
        requests.push(request);
        const reply = answer(request);
        return reply instanceof Response ? reply : Response.json(reply ?? null);
      },
    },
  });
  return { db, requests };
}

export const dbFails = (code = 'XX000', message = 'down', status = 500) =>
  Response.json({ code, message, details: null, hint: null }, { status });

// ตอบทีละหน้าตาม offset กับ limit และตัดที่ 1000 แถวเหมือน Supabase
export const page = <T>(rows: T[], { query }: DbRequest): T[] => {
  const from = Number(query.offset ?? 0);
  return rows.slice(from, from + Math.min(Number(query.limit ?? 1000), 1000));
};
