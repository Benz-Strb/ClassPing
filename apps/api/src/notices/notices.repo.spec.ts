import { dbFails, fakeDb, page, type DbRequest } from '../../test/fixtures/fake-db.js';
import { NoticesRepo, type NewNotice } from './notices.repo.js';

const NOW = new Date('2026-12-30T03:00:00Z');
const setup = (answer: (request: DbRequest) => unknown = () => null) => {
  const { db, requests } = fakeDb(answer);
  return { repo: new NoticesRepo(db), requests };
};
const row = (n: number, more: object = {}) => ({
  id: `n${n}`, user_id: `u${n}`, key: 'k', course_id: null, data: { kind: 'leave', codes: ['CE360'] }, created_at: NOW.toISOString(), seen_at: null, ...more,
});

describe('งานที่รอส่ง', () => {
  it('ฝาก หยิบ เลื่อน และลบ', async () => {
    const jobs = [{ id: 1, kind: 'leave', payload: { studentId: 'u', ids: ['r'], at: '' }, tries: 1 }];
    const { repo, requests } = setup(({ path }) => (path === 'rpc/claim_notice_jobs' ? jobs : null));
    await repo.queue('leave:u', 'leave', { studentId: 'u', ids: ['r'], at: '' }, NOW);
    expect(await repo.claim(NOW, 50)).toEqual(jobs);
    await repo.retryAt(1, NOW);
    await repo.finish([1, 2]);
    expect(requests).toMatchObject([
      { path: 'rpc/queue_notice', body: { p_key: 'leave:u', p_kind: 'leave', p_payload: { ids: ['r'] }, p_send_at: NOW.toISOString() } },
      { path: 'rpc/claim_notice_jobs', body: { p_now: NOW.toISOString(), p_limit: 50 } },
      { method: 'PATCH', path: 'notice_jobs', query: { id: 'eq.1' }, body: { send_at: NOW.toISOString() } },
      { method: 'DELETE', path: 'notice_jobs', query: { id: 'in.(1,2)' } },
    ]);
  });
});

describe('ข้อมูลล่าสุดตอนจะส่ง', () => {
  it('คาบ วิชา และใบลาที่ตรวจแล้ว', async () => {
    const { repo, requests } = setup(({ path }) => ({
      sessions: { kind: 'exam', courses: { code: 'CE360' } },
      courses: { code: 'CE360' },
      leave_requests: [{ sessions: { courses: { code: 'CE360' } } }, { sessions: { courses: { code: 'CE101' } } }],
    })[path]);
    expect(await repo.session('s')).toEqual({ code: 'CE360', exam: true });
    expect(await repo.courseCode('c')).toBe('CE360');
    expect(await repo.leaveCodes(['a', 'b'])).toEqual(['CE360', 'CE101']);
    expect(requests[2].query).toMatchObject({ id: 'in.(a,b)', status: 'neq.pending' });
  });

  it('ถูกลบไปแล้วเป็น null', async () => {
    const { repo } = setup(({ single }) => (single ? null : []));
    expect(await repo.session('s')).toBeNull();
    expect(await repo.courseCode('c')).toBeNull();
    expect(await repo.leaveStudent('r')).toBeNull();
    expect(await repo.classOn('sch', '2027-01-08')).toBeNull();
    expect(await repo.exam('e')).toBeNull();
  });

  it('เจ้าของใบลา', async () => {
    const { repo } = setup(({ single }) => (single ? { student_id: 'u' } : [{ student_id: 'u' }]));
    expect(await repo.leaveStudent('r')).toBe('u');
  });

  it('ตารางกับที่เปลี่ยนไว้เฉพาะวันนั้น', async () => {
    const schedule = { weekday: 5, start_time: '09:00:00', end_time: '12:00:00', room_id: 'a', rooms: { name: '593' }, schedule_overrides: [] as object[] };
    const { repo, requests } = setup(({ single }) => (single ? schedule : [schedule]));
    const usual = { weekday: 5, schedule: { startTime: '09:00', endTime: '12:00', roomId: 'a' }, change: null, rooms: { a: '593' } };
    expect(await repo.classOn('sch', '2027-01-08')).toEqual(usual);
    expect(requests[0].query).toMatchObject({ id: 'eq.sch', 'schedule_overrides.on_date': 'eq.2027-01-08' });
    schedule.schedule_overrides = [{ cancelled: false, start_time: '13:00:00', end_time: '16:00:00', room_id: 'b', rooms: { name: 'LAB 2' } }];
    expect(await repo.classOn('sch', '2027-01-08')).toEqual({ ...usual, change: { cancelled: false, startTime: '13:00', endTime: '16:00', roomId: 'b' }, rooms: { a: '593', b: 'LAB 2' } });
    schedule.schedule_overrides = [{ cancelled: true, start_time: null, end_time: null, room_id: null, rooms: null }];
    expect(await repo.classOn('sch', '2027-01-08')).toEqual({ ...usual, change: { cancelled: true, startTime: null, endTime: null, roomId: null } });
  });

  it('คาบสอบที่ยังไม่ยกเลิก และรายการสอบของวันนั้น', async () => {
    const exam = { course_id: 'c', title: 'กลางภาค', on_date: '2027-01-08', starts_at: 's', ends_at: 'e', room_id: 'a', rooms: { name: '593' } };
    const { repo, requests } = setup((request) => (request.query.id ? (request.single ? exam : [exam]) : page([{ id: 'e1', course_id: 'c' }], request)));
    expect(await repo.exam('e')).toEqual({ courseId: 'c', title: 'กลางภาค', onDate: '2027-01-08', startsAt: 's', endsAt: 'e', roomId: 'a', roomName: '593' });
    expect(await repo.examsOn('2027-01-08')).toEqual([{ id: 'e1', courseId: 'c' }]);
    for (const { query } of requests) expect(query).toMatchObject({ kind: 'eq.exam', cancelled_at: 'is.null' });
    expect(requests[1].query.on_date).toBe('eq.2027-01-08');
  });
});

describe('รายการของแต่ละคน', () => {
  it('เพิ่มทีละ 500 คน เรื่องที่เคยบอกแล้วข้าม', async () => {
    const { repo, requests } = setup();
    const rows = Array.from({ length: 501 }, (_, n): NewNotice => ({ userId: `u${n}`, key: 'k', courseId: 'c', data: { kind: 'leave', codes: ['CE360'] } }));
    await repo.add(rows, NOW);
    expect(requests.map(({ body }) => (body as unknown[]).length)).toEqual([500, 1]);
    expect(requests[0]).toMatchObject({ path: 'notices', query: { on_conflict: 'user_id,key' } });
    expect(requests[0].prefer).toContain('resolution=ignore-duplicates');
    expect((requests[0].body as unknown[])[0]).toEqual({ user_id: 'u0', key: 'k', kind: 'leave', course_id: 'c', data: { kind: 'leave', codes: ['CE360'] }, created_at: NOW.toISOString() });
  });

  it('คนที่ยังไม่ได้ส่ง ได้ครบแม้เกิน 1000 แล้วทำเครื่องหมายทีละ 100', async () => {
    const rows = Array.from({ length: 1001 }, (_, n) => row(n));
    const { repo, requests } = setup((request) => (request.method === 'GET' ? page(rows, request) : null));
    const waiting = await repo.waiting(['k']);
    expect(waiting).toHaveLength(1001);
    expect(requests[0].query).toMatchObject({ key: 'in.(k)', pushed_at: 'is.null' });
    requests.length = 0;
    await repo.pushed(waiting.slice(0, 101).map(({ id }) => id), NOW);
    expect(requests.map(({ body }) => body)).toEqual([{ pushed_at: NOW.toISOString() }, { pushed_at: NOW.toISOString() }]);
  });

  it('ของตัวเอง ใหม่สุดก่อน ไม่เกิน 100 เรื่อง', async () => {
    const { repo, requests } = setup(() => [row(1), row(2, { seen_at: NOW.toISOString() })]);
    expect((await repo.list('u1')).map(({ id, seen }) => [id, seen])).toEqual([['n1', false], ['n2', true]]);
    expect(requests[0].query).toMatchObject({ user_id: 'eq.u1', order: 'created_at.desc,id.asc', limit: '100' });
  });

  it('มีเรื่องใหม่ไหม และเห็นถึงตอนไหน เรื่องที่เข้ามาทีหลังไม่ถูกนับ', async () => {
    let unseen: object[] = [{ id: 'n1' }];
    const { repo, requests } = setup(({ method }) => (method === 'GET' ? unseen : null));
    expect(await repo.hasUnseen('u1')).toBe(true);
    unseen = [];
    expect(await repo.hasUnseen('u1')).toBe(false);
    await repo.markSeen('u1', new Date('2026-12-30T02:00:00Z'), NOW);
    expect(requests[2]).toMatchObject({ method: 'PATCH', body: { seen_at: NOW.toISOString() }, query: { user_id: 'eq.u1', seen_at: 'is.null', created_at: 'lte.2026-12-30T02:00:00.000Z' } });
  });

  it('ลบรายการเก่า', async () => {
    const { repo, requests } = setup();
    await repo.removeBefore(NOW);
    expect(requests[0]).toMatchObject({ method: 'DELETE', path: 'notices', query: { created_at: `lt.${NOW.toISOString()}` } });
  });
});

describe('เครื่องและเรื่องที่ปิด', () => {
  it('หาเครื่องทีละ 100 คน พร้อมเรื่องที่ปิดไว้', async () => {
    const { repo, requests } = setup(({ query }) => (query.user_id.includes('u0,') ? [{ token: 't', user_id: 'u0', language: 'en', users: { notices_off: ['exam'] } }] : []));
    expect(await repo.devices(Array.from({ length: 101 }, (_, n) => `u${n}`))).toEqual([{ token: 't', userId: 'u0', language: 'en', off: ['exam'] }]);
    expect(requests).toHaveLength(2);
  });

  it('ลงทะเบียน เอาออกได้เฉพาะของตัวเอง และลบเครื่องที่ถอนแอป', async () => {
    const { repo, requests } = setup();
    await repo.setDevice('u', 'ExponentPushToken[a]', 'zh');
    await repo.removeDevice('u', 'ExponentPushToken[a]');
    await repo.dropDevices(['ExponentPushToken[a]', 'ExponentPushToken[b]']);
    expect(requests).toMatchObject([
      { path: 'rpc/set_push_device', body: { p_user_id: 'u', p_token: 'ExponentPushToken[a]', p_language: 'zh' } },
      { method: 'DELETE', path: 'push_devices', query: { user_id: 'eq.u', token: 'eq.ExponentPushToken[a]' } },
      { method: 'DELETE', path: 'push_devices' },
    ]);
    expect(requests[2].query.token).toMatch(/ExponentPushToken\[a\].*ExponentPushToken\[b\]/);
  });

  it('เรื่องที่ปิดไว้', async () => {
    const { repo, requests } = setup(({ method, single }) => (method === 'GET' ? (single ? { notices_off: ['leave'] } : [{ notices_off: ['leave'] }]) : null));
    expect(await repo.offTopics('u')).toEqual(['leave']);
    await repo.setOffTopics('u', ['exam']);
    expect(requests[1]).toMatchObject({ method: 'PATCH', path: 'users', query: { id: 'eq.u' }, body: { notices_off: ['exam'] } });
  });
});

it('ฐานข้อมูลล่ม ทุกคำสั่งต้องบอก ไม่เงียบเหมือนไม่มีข้อมูล', async () => {
  const { repo } = setup(() => dbFails());
  const calls: [string, () => Promise<unknown>][] = [
    ['queue', () => repo.queue('k', 'leave', { studentId: 'u', ids: [], at: '' }, NOW)], ['claim', () => repo.claim(NOW, 1)], ['retryAt', () => repo.retryAt(1, NOW)], ['finish', () => repo.finish([1])],
    ['session', () => repo.session('s')], ['courseCode', () => repo.courseCode('c')], ['leaveCodes', () => repo.leaveCodes(['r'])], ['leaveStudent', () => repo.leaveStudent('r')],
    ['classOn', () => repo.classOn('s', '2027-01-08')], ['exam', () => repo.exam('e')], ['examsOn', () => repo.examsOn('2027-01-08')],
    ['add', () => repo.add([{ userId: 'u', key: 'k', courseId: null, data: { kind: 'leave', codes: [] } }], NOW)], ['waiting', () => repo.waiting(['k'])], ['pushed', () => repo.pushed(['n'], NOW)],
    ['removeBefore', () => repo.removeBefore(NOW)], ['list', () => repo.list('u')], ['hasUnseen', () => repo.hasUnseen('u')], ['markSeen', () => repo.markSeen('u', NOW, NOW)],
    ['devices', () => repo.devices(['u'])], ['setDevice', () => repo.setDevice('u', 't', 'th')], ['removeDevice', () => repo.removeDevice('u', 't')], ['dropDevices', () => repo.dropDevices(['t'])],
    ['offTopics', () => repo.offTopics('u')], ['setOffTopics', () => repo.setOffTopics('u', [])],
  ];
  for (const [name, call] of calls) await expect(call(), name).rejects.toThrow();
});
