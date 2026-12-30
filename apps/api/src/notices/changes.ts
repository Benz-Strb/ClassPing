// null = งดเรียน
export type ClassState = { start: string; end: string; roomId: string } | null;
// null = ไม่มีสอบ
export type ExamState = { startsAt: string; endsAt: string; roomId: string } | null;

export type ClassChange = 'cancelled' | 'back' | 'time' | 'room' | 'both';
export type ExamChange = 'new' | 'moved' | 'cancelled';

interface Weekly {
  startTime: string;
  endTime: string;
  roomId: string;
}

interface DayChange {
  cancelled: boolean;
  startTime: string | null;
  endTime: string | null;
  roomId: string | null;
}

export function stateOn(schedule: Weekly, change: DayChange | null | undefined): ClassState {
  if (change?.cancelled) return null;
  return {
    start: change?.startTime ?? schedule.startTime,
    end: change?.endTime ?? schedule.endTime,
    roomId: change?.roomId ?? schedule.roomId,
  };
}

function difference(a: NonNullable<ClassState>, b: NonNullable<ClassState>) {
  const time = a.start !== b.start || a.end !== b.end;
  const room = a.roomId !== b.roomId;
  if (time && room) return 'both';
  if (time) return 'time';
  return room ? 'room' : null;
}

// เทียบกับตอนก่อนแก้ครั้งแรก แก้ไปแก้มาจนเหมือนเดิมคือไม่ต้องบอก
export function classChange(
  before: ClassState,
  after: ClassState,
  usual: NonNullable<ClassState>,
): ClassChange | null {
  if (!after) return before ? 'cancelled' : null;
  if (before && !difference(before, after)) return null;
  return difference(usual, after) ? difference(before ?? usual, after) : 'back';
}

export function examChange(before: ExamState, after: ExamState): ExamChange | null {
  if (!before || !after) return after ? 'new' : before ? 'cancelled' : null;
  const same =
    Date.parse(before.startsAt) === Date.parse(after.startsAt) &&
    Date.parse(before.endsAt) === Date.parse(after.endsAt) &&
    before.roomId === after.roomId;
  return same ? null : 'moved';
}
