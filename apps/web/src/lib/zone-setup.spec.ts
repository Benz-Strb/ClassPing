import { describe, expect, it } from 'vitest';
import { MIN_RECT_SIDE, latestOf, newestFirst, rectFromDrag, rectProblem, toImagePoint, zonesProblem, type CommandView, type DraftZones } from './zone-setup';

// ภาพ 1600x900 แสดงในกล่อง 800x450 ที่มุม (100, 50)
const box = { left: 100, top: 50, width: 800, height: 450 };
const natural = { width: 1600, height: 900 };

describe('rectFromDrag', () => {
  it('แปลงพิกัดที่ลากบนจอเป็นสัดส่วน 0-1 ของภาพจริง', () => {
    expect(rectFromDrag({ x: 300, y: 140 }, { x: 700, y: 365 }, box, natural)).toEqual({ x1: 0.25, y1: 0.2, x2: 0.75, y2: 0.7 });
  });

  it('ลากย้อนทางไหนก็ได้กรอบเดียวกัน (ไม่มีกรอบกลับด้าน)', () => {
    const want = { x1: 0.25, y1: 0.2, x2: 0.75, y2: 0.7 };
    expect(rectFromDrag({ x: 700, y: 365 }, { x: 300, y: 140 }, box, natural)).toEqual(want);
    expect(rectFromDrag({ x: 300, y: 365 }, { x: 700, y: 140 }, box, natural)).toEqual(want);
  });

  it('ลากเลยขอบภาพถูกตัดให้อยู่ใน 0-1', () => {
    expect(rectFromDrag({ x: 0, y: 0 }, { x: 2000, y: 2000 }, box, natural)).toEqual({ x1: 0, y1: 0, x2: 1, y2: 1 });
  });

  it('กรอบเล็กกว่าราว 2% ของด้านใดด้านหนึ่งไม่รับ', () => {
    expect(rectFromDrag({ x: 300, y: 140 }, { x: 305, y: 365 }, box, natural)).toBeNull();
    expect(rectFromDrag({ x: 300, y: 140 }, { x: 700, y: 142 }, box, natural)).toBeNull();
    expect(rectFromDrag({ x: 300, y: 140 }, { x: 300, y: 140 }, box, natural)).toBeNull();
  });

  it('ใช้ขนาดจริงของภาพ ไม่ใช่กล่องบนจอ: ภาพถูกย่อแบบ contain มีขอบดำซ้ายขวา', () => {
    // ภาพ 16:9 ในกล่อง 1000x450 เนื้อภาพกว้าง 800 เริ่มที่ x=100
    const wide = { left: 0, top: 0, width: 1000, height: 450 };
    expect(toImagePoint({ x: 100, y: 0 }, wide, natural)).toEqual({ x: 0, y: 0 });
    expect(rectFromDrag({ x: 300, y: 90 }, { x: 700, y: 315 }, wide, natural)).toEqual({ x1: 0.25, y1: 0.2, x2: 0.75, y2: 0.7 });
  });

  it('ภาพยังไม่โหลด (ขนาด 0) ไม่รับกรอบ', () => {
    expect(rectFromDrag({ x: 300, y: 140 }, { x: 700, y: 365 }, box, { width: 0, height: 0 })).toBeNull();
  });
});

describe('rectProblem', () => {
  it('กรอบที่ถูกต้องผ่าน', () => {
    expect(rectProblem({ x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 })).toBeNull();
    expect(rectProblem({ x1: 0, y1: 0, x2: 1, y2: 1 })).toBeNull();
  });

  it('กรอบกลับด้าน ออกนอก 0-1 เล็กเกิน หรือไม่ใช่ตัวเลข ไม่ผ่าน', () => {
    expect(rectProblem({ x1: 0.5, y1: 0.1, x2: 0.1, y2: 0.5 })).toMatch(/ซ้าย/);
    expect(rectProblem({ x1: 0.1, y1: 0.5, x2: 0.5, y2: 0.5 })).toMatch(/บน/);
    expect(rectProblem({ x1: -0.1, y1: 0.1, x2: 0.5, y2: 0.5 })).toMatch(/0-1/);
    expect(rectProblem({ x1: 0.1, y1: 0.1, x2: 1.2, y2: 0.5 })).toMatch(/0-1/);
    expect(rectProblem({ x1: 0.1, y1: 0.1, x2: 0.1 + MIN_RECT_SIDE / 2, y2: 0.5 })).toMatch(/เล็ก/);
    expect(rectProblem({ x1: Number.NaN, y1: 0.1, x2: 0.5, y2: 0.5 })).toMatch(/0-1/);
  });
});

describe('zonesProblem', () => {
  const rect = { x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.5 };
  const ok: DraftZones = {
    restPreset: '1',
    zones: [{ name: 'หน้าซ้าย', widePreset: '2', zooms: [{ name: 'หลังซ้าย', preset: '5', rect }] }],
  };

  it('ชุดที่ครบผ่าน', () => {
    expect(zonesProblem(ok)).toBeNull();
    expect(zonesProblem({ restPreset: null, zones: [] })).toBeNull();
  });

  it('ตรงกับที่ API ตรวจ: จำนวน ความยาว preset มุมกว้าง และกรอบของซูม', () => {
    const zone = ok.zones[0];
    const zoom = zone.zooms[0];
    expect(zonesProblem({ ...ok, zones: Array(13).fill(zone) })).toMatch(/12/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, zooms: Array(9).fill(zoom) }] })).toMatch(/8/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, name: ' ' }] })).toMatch(/ชื่อโซน/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, name: 'ก'.repeat(65) }] })).toMatch(/64/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, widePreset: '' }] })).toMatch(/มุมกว้าง/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, zooms: [{ ...zoom, preset: '' }] }] })).toMatch(/preset/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, zooms: [{ ...zoom, rect: null }] }] })).toMatch(/กรอบ/);
    expect(zonesProblem({ ...ok, zones: [{ ...zone, zooms: [{ ...zoom, rect: { ...rect, x2: 0.05 } }] }] })).toMatch(/กรอบ/);
    expect(zonesProblem({ ...ok, restPreset: 'x'.repeat(65) })).toMatch(/64/);
  });
});

describe('newestFirst', () => {
  const cmd = (id: string, type: CommandView['type'], status: CommandView['status'], createdAt: string): CommandView => ({ id, type, preset: null, status, error: null, createdAt });

  it('คำสั่ง presets อันเก่าหมดเวลา อันใหม่เสร็จ แสดงสถานะของอันใหม่', () => {
    // API ส่งเก่าก่อน
    const fromApi = [
      cmd('old', 'presets', 'expired', '2026-11-26T02:00:00.000Z'),
      cmd('g1', 'goto', 'done', '2026-11-26T02:01:00.000Z'),
      cmd('new', 'presets', 'done', '2026-11-26T02:06:00.000Z'),
    ];
    const sorted = newestFirst(fromApi);
    expect(sorted.map((c) => c.id)).toEqual(['new', 'g1', 'old']);
    expect(latestOf(sorted, 'presets')?.status).toBe('done');
    expect(fromApi[0].id).toBe('old');
  });

  it('เวลาเท่ากัน ตัวที่ API ส่งทีหลังถือว่าใหม่กว่า', () => {
    const t = '2026-11-26T02:00:00.000Z';
    expect(newestFirst([cmd('a', 'goto', 'done', t), cmd('b', 'goto', 'queued', t)]).map((c) => c.id)).toEqual(['b', 'a']);
  });
});
