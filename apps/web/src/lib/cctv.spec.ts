import { describe, expect, it } from 'vitest';
import { behindText, clock, gapAt, spanAt, ticks, timelineRange, toSpans } from './cctv';

const at = (hhmm: string) => Date.parse(`2026-11-11T${hhmm}:00+07:00`);

describe('cctv', () => {
  const spans = toSpans([
    { start: '2026-11-11T02:49:30.000Z', duration: 600 },
    { start: '2026-11-11T02:00:00.000Z', duration: 47 * 60 },
  ]);

  it('เรียงช่วงตามเวลาและหาช่วงที่มีภาพ', () => {
    expect(spans[0].from).toBe(at('09:00'));
    expect(spanAt(spans, at('09:10'))).toBe(spans[0]);
    expect(spanAt(spans, at('09:48'))).toBeNull();
    expect(spanAt(spans, spans[0].to)).toBeNull();
  });

  it('บอกช่วงที่กล้องหลุด', () => {
    expect(gapAt(spans, at('09:48'))).toEqual({ from: at('09:47'), to: spans[1].from });
    expect(gapAt(spans, at('09:10'))).toBeNull();
    expect(gapAt(spans, at('11:00'))).toBeNull();
  });

  it('แถบเวลาเริ่มที่ภาพแรกถ้ากล้องเปิดก่อนคาบ', () => {
    expect(timelineRange(at('09:05'), at('12:00'), [spans, []])).toEqual({ from: at('09:00'), to: at('12:00') });
    expect(timelineRange(at('09:00'), at('12:00'), [[]])).toEqual({ from: at('09:00'), to: at('12:00') });
  });

  it('ขีดเวลาทุก 30 นาทีสำหรับคาบ 3 ชั่วโมง ตรงนาทีกลมของเวลาไทย', () => {
    const list = ticks({ from: at('09:05'), to: at('12:00') });
    expect(list.map(clock)).toEqual(['09:30:00', '10:00:00', '10:30:00', '11:00:00', '11:30:00', '12:00:00']);
    expect(ticks({ from: at('09:00'), to: at('10:00') })).toHaveLength(7);
  });

  it('บอกว่าช้ากว่าสดเท่าไร', () => {
    expect(behindText(12_400)).toBe('ช้ากว่าสด 12 วินาที');
    expect(behindText(5 * 60_000 + 59_000)).toBe('ช้ากว่าสด 5 นาที');
  });
});

describe('ขอบของแถบเวลา', () => {
  const minute = 60_000;
  it('ภาพเริ่มพอดีนับว่ามีภาพ ช่องว่างจบเมื่อภาพถัดไปเริ่ม', () => {
    const spans = [{ from: 0, to: 10 }, { from: 20, to: 30 }, { from: 40, to: 50 }];
    expect([spanAt(spans, 0), spanAt(spans, 9), spanAt(spans, 10)]).toEqual([spans[0], spans[0], null]);
    expect([gapAt(spans, 10), gapAt(spans, 19), gapAt(spans, 20), gapAt(spans, 35)]).toEqual([{ from: 10, to: 20 }, { from: 10, to: 20 }, null, { from: 30, to: 40 }]);
  });
  it('ขีดเวลาห่างตามความยาวคาบ แถบไม่สั้นกว่า 1 นาที', () => {
    const step = (hours: number) => { const [a, b] = ticks({ from: 0, to: hours * 60 * minute }); return (b - a) / minute; };
    expect([step(1), step(1.5), step(4), step(5)]).toEqual([10, 30, 30, 60]);
    expect(timelineRange(100, 100, [])).toEqual({ from: 100, to: 100 + minute });
  });
  it('ครบนาทีพอดีบอกเป็นนาที', () => {
    expect([behindText(59_000), behindText(60_000)]).toEqual(['ช้ากว่าสด 59 วินาที', 'ช้ากว่าสด 1 นาที']);
  });
});
