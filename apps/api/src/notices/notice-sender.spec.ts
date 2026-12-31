import { Logger } from '@nestjs/common';
import type { RosterService } from '../courses/roster.service.js';
import type { ExpoPush, Outcome, PushMessage } from './expo-push.js';
import type { LiveSignal } from './live-signal.js';
import { NoticeSender } from './notice-sender.js';
import type { ClassState } from './changes.js';
import type { Device, Job, NewNotice, NoticesRepo, Payloads, WaitingNotice } from './notices.repo.js';

const at = (text: string) => new Date(`${text}+07:00`);
const COURSE = 'course-1';
const ROOMS: Record<string, string> = { a: '593', b: '51106' };

type Row = NewNotice & { id: string; createdAt: Date; pushedAt: Date | null };

// ทำตัวเหมือนฐานข้อมูลเท่าที่ตัวส่งใช้
class MemoryRepo implements Pick<NoticesRepo, 'queue' | 'claim' | 'retryAt' | 'finish' | 'add' | 'waiting' | 'devices' | 'pushed' | 'dropDevices' | 'removeBefore' | 'session' | 'courseCode' | 'leaveCodes' | 'classOn' | 'exam' | 'examsOn'> {
  jobs: (Job & { key: string | null; sendAt: Date })[] = [];
  rows: Row[] = [];
  phones: Device[] = [];
  classes = new Map<string, Awaited<ReturnType<NoticesRepo['classOn']>>>();
  exams = new Map<string, NonNullable<Awaited<ReturnType<NoticesRepo['exam']>>>>();
  private next = 1;

  async queue<K extends Job['kind']>(key: string, kind: K, payload: Payloads[K], sendAt: Date) {
    const same = this.jobs.find((job) => job.key === key);
    if (same) same.sendAt = sendAt;
    else this.jobs.push({ id: this.next++, key, kind, payload, sendAt, tries: 0 } as unknown as (typeof this.jobs)[number]);
  }
  async claim(now: Date, limit: number) {
    const due = this.jobs.filter((job) => job.sendAt <= now).slice(0, limit);
    for (const job of due) Object.assign(job, { key: null, tries: job.tries + 1, sendAt: new Date(now.getTime() + 300_000) });
    return due.map(({ id, kind, payload, tries }) => ({ id, kind, payload, tries }) as Job);
  }
  async retryAt(id: number, sendAt: Date) { this.jobs.find((job) => job.id === id)!.sendAt = sendAt; }
  async finish(ids: number[]) { this.jobs = this.jobs.filter((job) => !ids.includes(job.id)); }
  async add(rows: NewNotice[], createdAt: Date) {
    for (const row of rows) {
      if (this.rows.some((old) => old.userId === row.userId && old.key === row.key)) continue;
      this.rows.push({ ...row, id: `n${this.rows.length + 1}`, createdAt, pushedAt: null });
    }
  }
  async waiting(keys: string[]): Promise<WaitingNotice[]> { return this.rows.filter((row) => keys.includes(row.key) && !row.pushedAt); }
  async devices(userIds: string[]) { return this.phones.filter((phone) => userIds.includes(phone.userId)); }
  async pushed(ids: string[], when: Date) { for (const row of this.rows) if (ids.includes(row.id)) row.pushedAt = when; }
  async dropDevices(tokens: string[]) { this.phones = this.phones.filter((phone) => !tokens.includes(phone.token)); }
  async removeBefore(date: Date) { this.rows = this.rows.filter((row) => row.createdAt >= date); }
  async session(id: string) { return id === 'gone' ? null : { code: 'CE360', exam: id === 'exam' }; }
  async courseCode(id: string) { return id === COURSE ? 'CE360' : null; }
  async leaveCodes(ids: string[]) { return ids.map((id) => ({ r1: 'CE361', r2: 'CE360', r3: 'CE361' })[id]!).filter(Boolean); }
  async classOn(_scheduleId: string, date: string) { return this.classes.get(date) ?? null; }
  async exam(id: string) { return this.exams.get(id) ?? null; }
  async examsOn(date: string) { return [...this.exams].filter(([, exam]) => exam.onDate === date).map(([id, exam]) => ({ id, courseId: exam.courseId })); }
}

function setup(start = '2026-12-30T10:00') {
  const clock = { now: at(start) };
  const repo = new MemoryRepo();
  repo.phones = [
    { token: 'phone-a', userId: 'a', language: 'th', off: [] },
    { token: 'phone-b', userId: 'b', language: 'en', off: [] },
  ];
  const enrolled = ['a', 'b'];
  const sent: PushMessage[] = [];
  const push = {
    send: vi.fn(async (messages: PushMessage[]) => { sent.push(...messages); return messages.map((): Outcome => 'ok'); }),
    deadTokens: vi.fn(async () => [] as string[]),
  };
  const told: string[][] = [];
  const live = { tell: vi.fn(async (userIds: string[]) => { told.push(userIds); }) };
  const make = () => new NoticeSender(
    repo as unknown as NoticesRepo,
    push as unknown as ExpoPush,
    live as unknown as LiveSignal,
    { accountIds: async () => [...enrolled] } as unknown as RosterService,
    () => clock.now,
  );
  return { clock, repo, enrolled, sent, told, push, make, sender: make(), goto: (text: string) => { clock.now = at(text); } };
}

const checkIn = (now: Date, more: object = {}) =>
  ({ sessionId: 's1', courseId: COURSE, studentId: 'a', time: '09:02', late: false, at: now.toISOString(), ...more });
const usual = { startTime: '09:00', endTime: '12:00', roomId: 'a' };
const classOn = (change: object | null, date = '2027-01-08') => ({ date, courseId: COURSE, weekday: 5, schedule: usual, change: change as never, rooms: ROOMS });
const classJob = (before: ClassState, date = '2027-01-08') => ({ scheduleId: 'sch', courseId: COURSE, date, before, at: '' });
const noChange = { cancelled: false, startTime: null, endTime: null, roomId: null };
const exam = { courseId: COURSE, title: 'สอบกลางภาค', onDate: '2027-01-08', startsAt: '2027-01-08T02:00:00Z', endsAt: '2027-01-08T05:00:00Z', roomId: 'a', roomName: '593' };

beforeEach(() => { vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('เช็กชื่อ', () => {
  it('ส่งไปเครื่องของคนนั้นคนเดียว แล้วงานหมด', async () => {
    const { sender, repo, sent, clock } = setup();
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(sent).toEqual([{
      to: 'phone-a', title: 'เช็กชื่อแล้ว', body: 'CE360 เข้าเรียน 09:02 น.', ttl: 1800,
      data: { id: 'n1', kind: 'checkin', courseId: COURSE },
    }]);
    expect(repo.jobs).toEqual([]);
    expect(repo.rows[0].pushedAt).toEqual(clock.now);
  });

  it('คาบเดียวกันบอกครั้งเดียว แม้มีงานเข้ามาอีก', async () => {
    const { sender, repo, sent, clock } = setup();
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    await repo.queue('k', 'checkin', checkIn(clock.now, { late: true }), clock.now);
    await sender.run();
    expect(sent).toHaveLength(1);
    expect(repo.rows).toHaveLength(1);
    expect(repo.jobs).toEqual([]);
  });

  it('ช้าเกิน 30 นาทีไม่เด้ง แต่ยังดูในแอปได้', async () => {
    const { sender, repo, sent, goto, clock } = setup();
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    goto('2026-12-30T10:31');
    await sender.run();
    expect(sent).toEqual([]);
    expect(repo.rows).toHaveLength(1);
    expect(repo.jobs).toEqual([]);
  });

  it('คาบค่ำที่เลยสามทุ่มยังเด้ง', async () => {
    const { sender, repo, sent, clock } = setup('2026-12-30T21:10');
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(sent).toHaveLength(1);
  });

  it('คาบถูกลบไปแล้ว ไม่มีอะไรให้บอก', async () => {
    const { sender, repo, sent, clock } = setup();
    await repo.queue('k', 'checkin', checkIn(clock.now, { sessionId: 'gone' }), clock.now);
    await sender.run();
    expect([sent, repo.rows, repo.jobs]).toEqual([[], [], []]);
  });
});

describe('ใบลา', () => {
  it('หลายคาบรวมเป็นข้อความเดียว วิชาไม่ซ้ำ', async () => {
    const { sender, repo, sent, clock } = setup();
    await repo.queue('k', 'leave', { studentId: 'a', ids: ['r1', 'r2', 'r3'], at: '' }, clock.now);
    await sender.run();
    expect(sent).toMatchObject([{ to: 'phone-a', title: 'ผลใบลาออกแล้ว', body: 'CE360, CE361 แตะเพื่อดูผล', data: { kind: 'leave', courseId: null } }]);
  });

  it('ดึกแล้วก็ส่งเลย ไม่รอเช้า', async () => {
    const { sender, repo, sent, clock } = setup('2026-12-30T23:00');
    await repo.queue('k', 'leave', { studentId: 'a', ids: ['r1'], at: '' }, clock.now);
    await sender.run();
    expect(sent).toHaveLength(1);
  });
});

describe('คาบเปลี่ยน', () => {
  it('ส่งให้ทุกคนในวิชาตามภาษาของเครื่อง ใช้สภาพล่าสุดตอนส่ง', async () => {
    const { sender, repo, sent, clock } = setup();
    repo.classes.set('2027-01-08', classOn({ ...noChange, roomId: 'b' }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    await sender.run();
    expect(sent.map(({ to, title, body }) => [to, title, body])).toEqual([
      ['phone-a', 'CE360 ย้ายห้อง', 'ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 51106'],
      ['phone-b', 'CE360 room changed', 'Fri 8 Jan 09:00–12:00 Room 51106'],
    ]);
  });

  it('งดเรียนบอกเวลาเดิมที่งด', async () => {
    const { sender, repo, sent, clock } = setup();
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('k', 'class', classJob({ start: '13:00', end: '16:00', roomId: 'b' }), clock.now);
    await sender.run();
    expect(sent[0]).toMatchObject({ title: 'CE360 งดเรียน', body: 'ศุกร์ 8 ม.ค. 13:00' });
  });

  it('แก้กลับแล้ว ตารางถูกลบ หรือย้ายไปวันอื่นของสัปดาห์ ไม่ส่ง', async () => {
    const { sender, repo, sent, clock } = setup();
    const before = { start: '09:00', end: '12:00', roomId: 'a' };
    repo.classes.set('2027-01-08', classOn(null));
    repo.classes.set('2027-01-15', { ...classOn({ ...noChange, roomId: 'b' }, '2027-01-15'), weekday: 1 });
    await repo.queue('1', 'class', classJob(before), clock.now);
    await repo.queue('2', 'class', classJob(before, '2027-01-15'), clock.now);
    await repo.queue('3', 'class', classJob(before, '2027-01-22'), clock.now);
    await sender.run();
    expect([sent, repo.rows, repo.jobs]).toEqual([[], [], []]);
  });

  it('งดกะทันหันหลังเริ่มคาบไปแล้วยังบอก คาบจบแล้วไม่ต้อง', async () => {
    for (const [time, count] of [['09:02', 2], ['11:59', 2], ['12:00', 0]] as const) {
      const { sender, repo, sent, clock } = setup(`2027-01-08T${time}`);
      repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
      await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
      await sender.run();
      expect([time, sent.length, repo.jobs.length]).toEqual([time, count, 0]);
    }
  });

  it('เลยเวลาเดิมแล้วแต่ย้ายไปบ่าย ยังต้องบอก', async () => {
    const { sender, repo, sent, clock } = setup('2027-01-08T10:00');
    repo.classes.set('2027-01-08', classOn({ ...noChange, startTime: '13:00', endTime: '16:00' }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    await sender.run();
    expect(sent[0]).toMatchObject({ title: 'CE360 เปลี่ยนเวลาเรียน', body: 'ศุกร์ 8 ม.ค. 13:00–16:00 ห้อง 593' });
  });

  it('คนที่ถูกเอาออกจากวิชาระหว่างรอส่ง ไม่ได้รับ', async () => {
    const { sender, repo, sent, clock, enrolled } = setup();
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    enrolled.shift();
    await sender.run();
    expect(sent.map(({ to }) => to)).toEqual(['phone-b']);
    expect(repo.rows.map(({ userId }) => userId)).toEqual(['b']);
  });
});

describe('สอบ', () => {
  const before = { title: 'สอบกลางภาค', startsAt: '2027-01-07T02:00:00Z', endsAt: '2027-01-07T05:00:00Z', roomId: 'b', roomName: '51106' };
  const titles = async (id: string, was: typeof before | null) => {
    const { sender, repo, sent, clock } = setup();
    repo.exams.set('e1', exam);
    await repo.queue('k', 'exam', { examId: id, courseId: COURSE, before: was, at: '' }, clock.now);
    await sender.run();
    return sent.filter(({ to }) => to === 'phone-a').map(({ title, body }) => [title, body]);
  };

  it('เพิ่ม เปลี่ยน และยกเลิก', async () => {
    expect(await titles('e1', null)).toEqual([['CE360 มีสอบ', 'สอบกลางภาค ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593']]);
    expect(await titles('e1', before)).toEqual([['CE360 เปลี่ยนกำหนดสอบ', 'สอบกลางภาค ศุกร์ 8 ม.ค. 09:00–12:00 ห้อง 593']]);
    expect(await titles('ลบแล้ว', before)).toEqual([['CE360 ยกเลิกสอบ', 'สอบกลางภาค พฤหัสบดี 7 ม.ค. 09:00']]);
  });

  it('เพิ่มแล้วลบก่อนส่ง ไม่มีอะไรให้บอก', async () => {
    expect(await titles('ลบแล้ว', null)).toEqual([]);
  });

  it('เซิร์ฟเวอร์เพิ่งกลับมาหลังสอบเริ่มแล้วยังบอก สอบจบแล้วไม่ต้อง', async () => {
    for (const [time, count] of [['11:59', 2], ['12:00', 0]] as const) {
      const { sender, repo, sent, clock } = setup(`2027-01-08T${time}`);
      repo.exams.set('e1', exam);
      await repo.queue('k', 'exam', { examId: 'e1', courseId: COURSE, before: null, at: '' }, clock.now);
      await sender.run();
      expect([time, sent.length, repo.jobs.length]).toEqual([time, count, 0]);
    }
  });
});

describe('พรุ่งนี้สอบ', () => {
  it('หกโมงเย็นของวันก่อนสอบ บอกครั้งเดียว เปิดเซิร์ฟเวอร์ใหม่ก็ไม่ซ้ำ', async () => {
    const { sender, make, repo, sent, goto } = setup('2027-01-07T17:59');
    repo.exams.set('e1', exam);
    repo.exams.set('e2', { ...exam, onDate: '2027-01-09' });
    await sender.run();
    expect(sent).toEqual([]);
    goto('2027-01-07T18:00');
    await sender.run();
    expect(sent.map(({ to, title }) => [to, title])).toEqual([['phone-a', 'พรุ่งนี้สอบ CE360'], ['phone-b', 'CE360 exam tomorrow']]);
    goto('2027-01-07T18:01');
    await sender.run();
    await make().run();
    expect(sent).toHaveLength(2);
    expect(repo.jobs).toEqual([]);
  });

  it('เปิดเซิร์ฟเวอร์หลังสามทุ่ม ไม่ส่งแล้ว', async () => {
    const { sender, repo, sent, goto } = setup('2027-01-07T21:00');
    repo.exams.set('e1', exam);
    await sender.run();
    goto('2027-01-08T07:00');
    await sender.run();
    expect([sent, repo.jobs]).toEqual([[], []]);
  });

  it('ถามฐานข้อมูลไม่ได้ รอบหน้าลองใหม่', async () => {
    const { sender, repo, sent } = setup('2027-01-07T18:00');
    repo.exams.set('e1', exam);
    const ask = vi.spyOn(repo, 'examsOn').mockRejectedValueOnce(new Error('down'));
    await sender.run();
    expect(sent).toEqual([]);
    await sender.run();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(sent).toHaveLength(2);
  });
});

describe('แอปที่เปิดอยู่', () => {
  it('บอกทุกคนที่มีเรื่องใหม่ก่อนส่งไปที่ Expo รวมคนที่ไม่มีเครื่องหรือปิดเรื่องนั้นไว้', async () => {
    const { sender, repo, told, push, clock } = setup();
    repo.phones = [{ token: 'phone-b', userId: 'b', language: 'th', off: ['class'] }];
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('1', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    await repo.queue('2', 'checkin', checkIn(clock.now, { studentId: 'b' }), clock.now);
    let before = 0;
    push.send.mockImplementationOnce(async (messages) => { before = told.length; return messages.map(() => 'ok'); });
    await sender.run();
    expect(told).toHaveLength(1);
    expect([...new Set(told[0])].sort()).toEqual(['a', 'b']);
    expect(before).toBe(1);
  });

  it('ไม่มีเรื่องใหม่ไม่ต้องบอก', async () => {
    const { sender, told } = setup();
    await sender.run();
    expect(told).toEqual([]);
  });
});

describe('เครื่องและสวิตช์', () => {
  it('ปิดเรื่องนั้นไว้ไม่เด้ง แต่ยังดูในแอปได้ เรื่องอื่นยังเด้ง', async () => {
    const { sender, repo, sent, clock } = setup('2027-01-07T18:00');
    repo.phones[0].off = ['exam'];
    repo.exams.set('e1', exam);
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(sent.map(({ to, data }) => [to, data.kind])).toEqual([['phone-a', 'checkin'], ['phone-b', 'exam_tomorrow']]);
    expect(repo.rows.filter(({ userId }) => userId === 'a')).toHaveLength(2);
  });

  it('คนที่ไม่มีเครื่องลงทะเบียนไว้ ได้แค่รายการในแอป', async () => {
    const { sender, repo, push, clock } = setup();
    repo.phones = [];
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(push.send).not.toHaveBeenCalled();
    expect(repo.rows[0].pushedAt).not.toBeNull();
  });

  it('ถอนแอปไปแล้ว เลิกเก็บเครื่องนั้น ทั้งที่รู้ตอนส่งและรู้ทีหลัง', async () => {
    const { sender, repo, push, clock } = setup();
    push.send.mockResolvedValueOnce(['gone']);
    push.deadTokens.mockResolvedValueOnce(['phone-b']);
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(repo.phones).toEqual([]);
  });
});

describe('ส่งไม่สำเร็จ', () => {
  it('ลองใหม่ห่างขึ้นเรื่อยๆ สามครั้งแล้วเลิก รายการในแอปยังอยู่', async () => {
    const { sender, repo, push, clock, goto } = setup();
    push.send.mockRejectedValue(new Error('offline'));
    await repo.queue('k', 'leave', { studentId: 'a', ids: ['r1'], at: '' }, clock.now);
    await sender.run();
    expect(repo.jobs[0].sendAt).toEqual(at('2026-12-30T10:01'));
    goto('2026-12-30T10:01');
    await sender.run();
    expect(repo.jobs[0].sendAt).toEqual(at('2026-12-30T10:03'));
    goto('2026-12-30T10:03');
    await sender.run();
    expect(push.send).toHaveBeenCalledTimes(3);
    expect(repo.jobs).toEqual([]);
    expect(repo.rows).toHaveLength(1);
  });

  it('ส่งไปได้บางส่วน รอบใหม่ส่งเฉพาะคนที่ยังไม่ได้', async () => {
    const { sender, repo, push, sent, clock, enrolled, goto } = setup();
    enrolled.splice(0, 2, ...Array.from({ length: 150 }, (_, n) => `u${n}`));
    repo.phones = enrolled.map((userId) => ({ token: `phone-${userId}`, userId, language: 'th', off: [] }));
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    push.send.mockImplementationOnce(async (messages) => { sent.push(...messages); return messages.map(() => 'ok'); }).mockRejectedValueOnce(new Error('offline'));
    await sender.run();
    expect(sent).toHaveLength(100);
    goto('2026-12-30T10:01');
    await sender.run();
    expect(new Set(sent.map(({ to }) => to)).size).toBe(150);
    expect(sent).toHaveLength(150);
    expect(repo.rows).toHaveLength(150);
  });

  it('Expo รับไว้แต่บางเครื่องส่งไม่ได้ ลองใหม่เฉพาะคนนั้น', async () => {
    const { sender, repo, push, sent, clock, goto } = setup();
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    push.send.mockResolvedValueOnce(['ok', 'failed']);
    await sender.run();
    expect(repo.rows.map(({ pushedAt }) => !!pushedAt)).toEqual([true, false]);
    goto('2026-12-30T10:01');
    await sender.run();
    expect(sent.map(({ to }) => to)).toEqual(['phone-b']);
    expect(repo.jobs).toEqual([]);
  });

  it('คนที่มีสองเครื่อง ถึงเครื่องเดียวก็พอ ไม่ส่งซ้ำ', async () => {
    const { sender, repo, push, clock } = setup();
    repo.phones.push({ token: 'phone-old', userId: 'a', language: 'th', off: [] });
    push.send.mockResolvedValueOnce(['ok', 'failed']);
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(repo.jobs).toEqual([]);
    expect(repo.rows[0].pushedAt).not.toBeNull();
  });

  it('เครื่องหนึ่งถอนแอปไปแล้ว อีกเครื่องส่งไม่ได้ ยังลองใหม่', async () => {
    const { sender, repo, push, sent, clock, goto } = setup();
    repo.phones.push({ token: 'phone-new', userId: 'a', language: 'th', off: [] });
    push.send.mockResolvedValueOnce(['gone', 'failed']);
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    goto('2026-12-30T10:01');
    await sender.run();
    expect(sent.map(({ to }) => to)).toEqual(['phone-new']);
  });

  it('ส่งไปแล้วแต่บันทึกไม่ได้ รอบใหม่ไม่เด้งซ้ำ', async () => {
    const { sender, repo, sent, clock, goto } = setup();
    vi.spyOn(repo, 'pushed').mockRejectedValueOnce(new Error('down'));
    await repo.queue('k', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(repo.jobs).toHaveLength(1);
    goto('2026-12-30T10:01');
    await sender.run();
    expect(sent).toHaveLength(1);
    expect(repo.jobs).toEqual([]);
    expect(repo.rows[0].pushedAt).not.toBeNull();
  });

  it('บันทึกทันทีที่ส่งแต่ละชุด เซิร์ฟเวอร์ดับกลางทางจะได้ไม่ส่งซ้ำทั้งห้อง', async () => {
    const { sender, repo, push, clock, enrolled } = setup();
    enrolled.splice(0, 2, ...Array.from({ length: 150 }, (_, n) => `u${n}`));
    repo.phones = enrolled.map((userId) => ({ token: `phone-${userId}`, userId, language: 'th', off: [] }));
    repo.classes.set('2027-01-08', classOn({ ...noChange, cancelled: true }));
    await repo.queue('k', 'class', classJob({ start: '09:00', end: '12:00', roomId: 'a' }), clock.now);
    const saved: number[] = [];
    push.send.mockImplementation(async (messages) => { saved.push(repo.rows.filter((row) => row.pushedAt).length); return messages.map(() => 'ok'); });
    await sender.run();
    expect(saved).toEqual([0, 100]);
  });

  it('งานหนึ่งพัง งานอื่นยังส่ง', async () => {
    const { sender, repo, sent, clock } = setup();
    vi.spyOn(repo, 'leaveCodes').mockRejectedValue(new Error('down'));
    await repo.queue('1', 'leave', { studentId: 'a', ids: ['r1'], at: '' }, clock.now);
    await repo.queue('2', 'checkin', checkIn(clock.now), clock.now);
    await sender.run();
    expect(sent.map(({ data }) => data.kind)).toEqual(['checkin']);
    expect(repo.jobs.map(({ kind }) => kind)).toEqual(['leave']);
  });

  it('บัญชีหนึ่งถูกลบระหว่างรอส่ง คนอื่นในรอบเดียวกันยังได้ครบ', async () => {
    const { sender, repo, sent, clock } = setup();
    const add = repo.add.bind(repo);
    vi.spyOn(repo, 'add').mockImplementation(async (rows, when) => {
      if (rows.some(({ userId }) => userId === 'deleted')) throw new Error('foreign key');
      await add(rows, when);
    });
    for (const studentId of ['a', 'deleted', 'b']) await repo.queue(studentId, 'checkin', checkIn(clock.now, { studentId }), clock.now);
    await sender.run();
    expect(sent.map(({ to }) => to)).toEqual(['phone-a', 'phone-b']);
    expect(repo.jobs.map(({ payload }) => payload)).toMatchObject([{ studentId: 'deleted' }]);
  });

  it('ฐานข้อมูลล่ม ไม่ throw ออกไป', async () => {
    const { sender, repo } = setup();
    vi.spyOn(repo, 'claim').mockRejectedValue(new Error('down'));
    await expect(sender.run()).resolves.toBeUndefined();
  });
});

describe('รอบทำงาน', () => {
  it('ไม่มีงานก็ถามฐานข้อมูลแค่ครั้งเดียว', async () => {
    const { sender, repo } = setup();
    await sender.run();
    const asked = (['claim', 'add', 'waiting', 'devices', 'finish', 'examsOn', 'removeBefore'] as const).map((name) => vi.spyOn(repo, name));
    await sender.run();
    expect(asked.map((spy) => spy.mock.calls.length)).toEqual([1, 0, 0, 0, 0, 0, 0]);
  });

  it('ทั้งห้องเช็กชื่อพร้อมกัน ส่งรวมเป็นครั้งเดียว', async () => {
    const { sender, repo, push, clock } = setup();
    for (let n = 0; n < 40; n++) {
      repo.phones.push({ token: `phone-u${n}`, userId: `u${n}`, language: 'th', off: [] });
      await repo.queue(`k${n}`, 'checkin', checkIn(clock.now, { studentId: `u${n}` }), clock.now);
    }
    const asked = (['claim', 'session', 'add', 'waiting', 'devices', 'pushed', 'finish'] as const).map((name) => vi.spyOn(repo, name));
    await sender.run();
    expect(push.send).toHaveBeenCalledTimes(1);
    expect(asked.map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it('งานเยอะกว่าหนึ่งรอบ หยิบต่อจนหมด', async () => {
    const { sender, repo, sent, clock } = setup();
    for (let n = 0; n < 120; n++) await repo.queue(`k${n}`, 'checkin', checkIn(clock.now, { sessionId: `s${n}` }), clock.now);
    await sender.run();
    expect(sent).toHaveLength(120);
  });

  it('ลบรายการที่เก่ากว่า 30 วัน วันละครั้ง', async () => {
    const { sender, repo, goto } = setup();
    const data = { kind: 'leave' as const, codes: ['CE360'] };
    await repo.add([{ userId: 'a', key: 'old', courseId: null, data }], at('2026-11-30T09:59'));
    await repo.add([{ userId: 'a', key: 'new', courseId: null, data }], at('2026-11-30T10:01'));
    const clean = vi.spyOn(repo, 'removeBefore');
    await sender.run();
    await sender.run();
    expect(repo.rows.map(({ key }) => key)).toEqual(['new']);
    expect(clean).toHaveBeenCalledTimes(1);
    goto('2026-12-31T00:01');
    await sender.run();
    expect(repo.rows).toEqual([]);
  });

  it('ทำงานทุกนาที ปลุกแล้วทำทันที ปิดแล้วหยุด ยังไม่เริ่มก็ไม่ทำอะไร', async () => {
    vi.useFakeTimers();
    const { sender, repo } = setup();
    const claim = vi.spyOn(repo, 'claim');
    sender.wake();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(claim).toHaveBeenCalledTimes(0);
    sender.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(claim).toHaveBeenCalledTimes(1);
    for (let n = 0; n < 40; n++) sender.wake();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(59_000);
    expect(claim).toHaveBeenCalledTimes(3);
    sender.wake();
    sender.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(claim).toHaveBeenCalledTimes(3);
  });

  it('ปลุกให้มาตอนครบเวลา มีงานที่ครบทีหลังก็ปลุกต่อ ไม่ต้องรอรอบนาที', async () => {
    vi.useFakeTimers();
    const { sender, repo } = setup();
    const claim = vi.spyOn(repo, 'claim');
    sender.start();
    await vi.advanceTimersByTimeAsync(0);
    sender.wake(3000);
    await vi.advanceTimersByTimeAsync(2_900);
    expect(claim).toHaveBeenCalledTimes(1);
    // กดอีกใบก่อนครบ งานเลื่อนออกไป ต้องกลับมาดูอีกรอบ
    sender.wake(3000);
    await vi.advanceTimersByTimeAsync(300);
    expect(claim).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_900);
    expect(claim).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(claim).toHaveBeenCalledTimes(3);
    sender.onModuleDestroy();
  });

  it('ปลุกระหว่างที่รอบก่อนยังไม่จบ ทำต่อหลังรอบนั้นจบ ไม่ซ้อนกัน', async () => {
    vi.useFakeTimers();
    const { sender, repo } = setup();
    let release = () => {};
    const claim = vi.spyOn(repo, 'claim').mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve([]); }));
    sender.start();
    await vi.advanceTimersByTimeAsync(0);
    sender.wake();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(claim).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(claim).toHaveBeenCalledTimes(2);
    sender.onModuleDestroy();
  });
});
