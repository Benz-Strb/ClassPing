import { dbError } from './db-error.js';

const PAGE = 1000;

// Supabase ตอบไม่เกิน 1000 แถวต่อครั้ง ไล่ทีละหน้าจนหมด คำสั่งต้องเรียงด้วยคอลัมน์ที่ไม่ซ้ำ
export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  while (true) {
    const { data, error } = await page(rows.length, rows.length + PAGE - 1);
    if (error) throw dbError();
    const got = data as T[];
    if (!got.length) return rows;
    rows.push(...got);
  }
}
