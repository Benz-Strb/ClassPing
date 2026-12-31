import { Logger } from '@nestjs/common';
import { NoticeQueue } from './notice-queue.js';
import type { NoticeSender } from './notice-sender.js';
import type { NoticesRepo } from './notices.repo.js';

const at = (text: string) => new Date(`${text}+07:00`);

function setup(now = '2026-12-30T10:00') {
  const repo = { queue: vi.fn(async () => {}), leaveStudent: vi.fn(async (): Promise<string | null> => 'stu') };
  const sender = { wake: vi.fn() };
  const queue = new NoticeQueue(repo as unknown as NoticesRepo, sender as unknown as NoticeSender, () => at(now));
  return { repo, sender, queue, at: at(now).toISOString() };
}

afterEach(() => { vi.restoreAllMocks(); });

it('เช็กชื่อ ฝากแล้วปลุกให้ส่งเลย ใช้เวลาที่กล้องเห็น', async () => {
  const { queue, repo, sender, at: now } = setup();
  await queue.checkedIn({ sessionId: 's', courseId: 'c', studentId: 'u', status: 'late', seenAt: at('2026-12-30T09:20:41') });
  expect(repo.queue).toHaveBeenCalledWith('checkin:s:u', 'checkin', { sessionId: 's', courseId: 'c', studentId: 'u', time: '09:20', late: true, at: now }, at('2026-12-30T10:00'));
  expect(sender.wake).toHaveBeenCalledTimes(1);
});

it('ใบลาของคนเดียวกันใช้งานเดียว รอแค่ 3 วินาทีเผื่ออาจารย์กดหลายใบติดกัน', async () => {
  const { queue, repo, sender, at: now } = setup();
  await queue.leaveReviewed('r1');
  expect(repo.queue).toHaveBeenCalledWith('leave:stu', 'leave', { studentId: 'stu', ids: ['r1'], at: now }, at('2026-12-30T10:00:03'));
  expect(sender.wake.mock.calls).toEqual([[3000]]);
  repo.leaveStudent.mockResolvedValueOnce(null);
  await queue.leaveReviewed('r2');
  expect([repo.queue.mock.calls.length, sender.wake.mock.calls.length]).toEqual([1, 1]);
});

it('คาบเปลี่ยนและสอบ ส่งใน 1 วินาที กลางคืนก็ไม่รอเช้า', async () => {
  const before = { start: '09:00', end: '12:00', roomId: 'a' };
  const exam = { title: 'กลางภาค', startsAt: '2026-12-31T02:00:00Z', endsAt: '2026-12-31T05:00:00Z', roomId: 'a', roomName: '593' };
  for (const [now, due] of [['2026-12-30T10:00', '2026-12-30T10:00:01'], ['2026-12-30T23:00', '2026-12-30T23:00:01']]) {
    const { queue, repo, sender, at: iso } = setup(now);
    await queue.classChanged({ scheduleId: 'sch', courseId: 'c', date: '2027-01-08', before });
    await queue.examChanged({ examId: 'e', courseId: 'c', before: exam });
    expect(repo.queue.mock.calls).toEqual([
      ['class:sch:2027-01-08', 'class', { scheduleId: 'sch', courseId: 'c', date: '2027-01-08', before, at: iso }, at(due)],
      ['exam:e', 'exam', { examId: 'e', courseId: 'c', before: exam, at: iso }, at(due)],
    ]);
    expect(sender.wake.mock.calls).toEqual([[1000], [1000]]);
  }
});

it('ฐานข้อมูลล่ม งานหลักต้องไม่พังตาม', async () => {
  const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  const { queue, repo, sender } = setup();
  repo.queue.mockRejectedValue(new Error('down'));
  await expect(queue.checkedIn({ sessionId: 's', courseId: 'c', studentId: 'u', status: 'present', seenAt: new Date() })).resolves.toBeUndefined();
  await expect(queue.leaveReviewed('r1')).resolves.toBeUndefined();
  expect(warned).toHaveBeenCalledTimes(2);
  expect(sender.wake).not.toHaveBeenCalled();
});
