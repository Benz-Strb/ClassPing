import { normalizeCode, normalizeSection, type TimetableRow } from './timetable-draft.js';
import type { MatchCourse } from './timetables.repo.js';

export interface MatchResult {
  status: 'matched' | 'unmatched' | 'ambiguous';
  message: string;
  course: Omit<MatchCourse, 'schedules'> | null;
}
export type MatchRow = Pick<TimetableRow, 'courseCode' | 'section' | 'weekday' | 'startTime' | 'endTime'>;

const TITLE = /^(?:อาจารย์|อ\.|รศ\.|ผศ\.|ศ\.|ดร\.|นางสาว|น\.ส\.|นาง|นาย|(?:mrs?|ms|miss|dr|prof|asst|assoc|ajarn|aj)[.\s])\s*/iu;

function plainName(name: string) {
  let plain = name.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
  while (TITLE.test(plain)) plain = plain.replace(TITLE, '');
  return plain;
}

// วิชาหนึ่งอาจมีผู้สอนหลายคนในช่องเดียว
function taughtBy(names: string[], course: MatchCourse) {
  const teacher = plainName(course.teacherName);
  return !!teacher && names.flatMap(name => name.split(/[,/;\n]|\sและ\s/)).some(name => plainName(name) === teacher);
}

// รหัสวิชาและกลุ่มเดาได้ง่าย จึงต้องให้วันและเวลาเรียนตรงกับคาบในระบบด้วย
// teachers คือชื่อผู้สอนที่อ่านได้จากเอกสาร
export function matchTimetableRow(row: MatchRow, candidates: MatchCourse[], teachers: string[] = []): MatchResult {
  const code = normalizeCode(row.courseCode);
  const section = normalizeSection(row.section);
  if (!code || !section)
    return { status: 'unmatched', message: 'กรุณาระบุรหัสวิชาและเลขกลุ่มเรียนให้ครบ', course: null };
  if (row.weekday === null || !/^\d{2}:\d{2}$/.test(row.startTime) || !/^\d{2}:\d{2}$/.test(row.endTime))
    return { status: 'unmatched', message: 'กรุณาระบุวันและเวลาเรียนให้ครบ', course: null };

  const sameKey = candidates.filter(course =>
    normalizeCode(course.code) === code && normalizeSection(course.section ?? '') === section,
  );
  let matches = sameKey.filter(course => course.schedules.some(slot =>
    slot.weekday === row.weekday && slot.startTime === row.startTime && slot.endTime === row.endTime,
  ));
  // ชื่ออาจารย์ใช้เลือกเฉพาะตอนซ้ำกัน เพราะชื่อในบัญชีกับในตารางอาจเขียนคนละภาษา
  if (matches.length > 1) {
    const named = matches.filter(course => taughtBy(teachers, course));
    if (named.length === 1) matches = named;
  }
  if (matches.length !== 1)
    return {
      status: matches.length ? 'ambiguous' : 'unmatched',
      message: matches.length
        ? 'พบหลายรายวิชาที่มีรหัสและกลุ่มเดียวกัน กรุณาติดต่ออาจารย์'
        : sameKey.length
          ? 'พบรายวิชาแล้ว แต่วันหรือเวลาเรียนไม่ตรงกับตารางของอาจารย์'
          : 'ยังไม่พบรายวิชาที่มีรหัสและกลุ่มเรียนตรงกัน',
      course: null,
    };
  const { schedules: _schedules, ...course } = matches[0];
  return { status: 'matched', message: 'รหัสวิชา กลุ่ม วันและเวลาเรียนตรงกัน', course };
}
