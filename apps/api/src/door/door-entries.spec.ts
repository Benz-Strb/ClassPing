import { DoorEntries } from './door-entries.js';

const t = (hhmm: string) => new Date(`2026-10-23T${hhmm}:00Z`);

function setup() {
  let now = t('02:00');
  const entries = new DoorEntries(() => now);
  return { entries, setNow: (d: Date) => (now = d) };
}

describe('DoorEntries', () => {
  it('between คืนเวลาเข้าในช่วงที่ขอ เรียงจากเก่าไปใหม่', () => {
    const { entries } = setup();
    entries.add('s1', t('02:30'), t('05:00'));
    entries.add('s1', t('02:10'), t('05:00'));
    entries.add('s1', t('03:30'), t('05:00'));
    expect(entries.between('s1', t('02:00'), t('03:00'))).toEqual([t('02:10'), t('02:30')]);
  });

  it('คนละคาบไม่ปนกัน', () => {
    const { entries } = setup();
    entries.add('s1', t('02:10'), t('05:00'));
    expect(entries.between('s2', t('02:00'), t('04:00'))).toEqual([]);
  });

  it('คาบที่จบแล้วยังอยู่ถึง 24 ชั่วโมง แล้วถูกลืม', () => {
    const { entries, setNow } = setup();
    entries.add('s1', t('02:10'), t('05:00'));
    setNow(t('05:00'));
    expect(entries.between('s1', t('02:00'), t('06:00'))).toEqual([t('02:10')]);
    setNow(new Date(t('05:00').getTime() + 24 * 60 * 60 * 1000 - 1));
    expect(entries.between('s1', t('02:00'), t('06:00'))).toEqual([t('02:10')]);
    setNow(new Date(t('05:00').getTime() + 24 * 60 * 60 * 1000));
    expect(entries.between('s1', t('02:00'), t('06:00'))).toEqual([]);
  });

  it('มีคาบใหม่เข้ามา คาบที่จบไปเกินวันถูกล้างออก', () => {
    const { entries, setNow } = setup();
    entries.add('s1', t('02:10'), t('05:00'));
    setNow(new Date('2026-10-24T06:00:00Z'));
    entries.add('s2', new Date('2026-10-24T06:00:00Z'), new Date('2026-10-24T08:00:00Z'));
    expect([...(entries as unknown as { sessions: Map<string, unknown> }).sessions.keys()]).toEqual(['s2']);
  });

  it('unused ไม่คืนขาเข้าที่ใช้แล้ว แม้อีกคนเข้าเวลาเดียวกัน', () => {
    const { entries } = setup();
    entries.add('s1', t('02:10'), t('05:00'));
    entries.add('s1', t('02:10'), t('05:00'));
    const range = ['s1', t('02:00'), t('03:00')] as const;
    entries.use(entries.unused(...range)[0]);
    expect(entries.unused(...range)).toEqual([t('02:10')]);
    expect(entries.between(...range)).toHaveLength(2);
  });
});
