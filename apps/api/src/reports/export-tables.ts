import type { CourseRules } from '../courses/courses.repo.js';
import { attendanceRate, hasDecided } from './report-status.js';
import {
  partsFor,
  type ExportFormat,
  type ExportOptions,
  type ExportPart,
  type Result,
} from './export-options.js';
import type {
  AttendanceCounts,
  AttendanceReportResponse,
  CourseInfo,
  Missed,
  SessionSummaryReport,
  StudentAttendanceReport,
  StudentSessionStatus,
} from './reports.types.js';

export interface ExportSource {
  report: AttendanceReportResponse;
  rules: CourseRules;
  // `${sessionId}|${studentCode}` ที่อาจารย์เป็นคนบันทึก
  edited: Set<string>;
  leaveReasons: Map<string, string>;
}

export type Ink = 'late' | 'absent' | 'muted' | 'strong';

export interface Cell {
  v: string | number;
  // date เก็บ YYYY-MM-DD · rate เก็บร้อยละ · of คือ v จาก of
  k?: 'date' | 'rate' | 'of';
  of?: number;
  // พื้นสีตามผลเข้าเรียน
  tone?: Result;
  ink?: Ink;
  // ค่าใน CSV ถ้าไม่เหมือนที่แสดง
  raw?: string;
}

export interface Column {
  label: string;
  align: 'left' | 'right' | 'center';
  // ความกว้างเป็นจุดบนหน้า A4
  width: number;
  // หัวใน CSV ถ้าไม่เหมือนที่แสดง คอลัมน์แบบ of แยกเป็นสองช่อง
  csv?: string[];
}

export interface Table {
  part: ExportPart;
  title: string;
  columns: Column[];
  rows: Cell[][];
  foot: Cell[][];
  note?: string;
}

export interface Summary {
  kpis: { label: string; value: string; ink?: Ink }[];
  info: [string, string][];
  rules: [string, string][];
  counts: AttendanceCounts;
  lowest: { code: string; name: string; absent: number; rate: string }[];
}

export interface ExportDocument {
  fileName: string;
  course: CourseInfo;
  exportedAt: string;
  parts: ExportPart[];
  students: number;
  sessions: number;
  summary: Summary;
  tables: Table[];
}

export const PART_NAMES: Record<ExportPart, string> = {
  summary: 'สรุป',
  students: 'รายคน',
  sessions: 'รายคาบ',
  grid: 'ตารางเช็กชื่อ',
  log: 'รายครั้ง',
};
export const RESULT_NAMES: Record<Result, string> = {
  present: 'มา',
  late: 'สาย',
  absent: 'ขาด',
  leave: 'ลา',
  pending: 'รอตรวจ',
  unrecorded: 'ไม่มีผล',
};
const SOURCE_NAMES = { camera: 'กล้อง', leave: 'ใบลา', teacher: 'อาจารย์แก้' } as const;
const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const COUNTED = ['present', 'late', 'absent', 'leave', 'pending'] as const;
export const RATE_NOTE = '(มา + สาย + ลา) ÷ ครั้งที่มีผล ไม่นับรอตรวจและไม่มีผล';

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const shortDate = (date: string) => `${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
export const thaiDate = (date: string) => `${shortDate(date)} ${Number(date.slice(0, 4)) + 543}`;
export const thaiRange = (from: string, to: string) =>
  from === to ? thaiDate(from) : `${thaiDate(from)} – ${thaiDate(to)}`;
const bangkok = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).toISOString();
const clock = (iso: string) => bangkok(new Date(iso)).slice(11, 16);
const hours = (session: { startsAt: string; endsAt: string }) =>
  `${clock(session.startsAt)}–${clock(session.endsAt)}`;

export function cellText(cell: Cell): string {
  if (typeof cell.v === 'string') return cell.k === 'date' ? thaiDate(cell.v) : cell.v;
  if (cell.k === 'rate') return `${cell.v}%`;
  if (cell.k === 'of') return `${cell.v}/${cell.of}`;
  return cell.v.toLocaleString('en-US');
}

export const courseLine = ({ course }: { course: CourseInfo }) =>
  `${course.code} ${course.name}${course.section ? ` · กลุ่ม ${course.section}` : ''}`;

const zero = (): AttendanceCounts => ({ present: 0, late: 0, absent: 0, leave: 0, pending: 0, total: 0 });
function add(counts: AttendanceCounts, status: Result) {
  if (status === 'unrecorded') return;
  counts[status] += 1;
  counts.total += 1;
}

interface Entry {
  session: SessionSummaryReport;
  status: Result;
  firstSeenAt: string | null;
  lateMinutes: number;
  outMinutes: number;
  source: keyof typeof SOURCE_NAMES | null;
  reason: string;
}
interface StudentRow {
  code: string;
  name: string;
  counts: AttendanceCounts;
  lateMinutes: number;
  outMinutes: number;
  missed: Missed | null;
  entries: Entry[];
}

function select(source: ExportSource, options: ExportOptions, now: Date) {
  const has = <T>(chosen: T[] | undefined, value: T) => !chosen?.length || chosen.includes(value);
  const codes = options.studentCode ? [options.studentCode] : options.students;
  // คาบที่ยังไม่เริ่มไม่มีผลให้ใส่ในไฟล์
  const sessions = source.report.sessions.filter(
    (session) =>
      new Date(session.startsAt) <= now &&
      (options.kind === 'all' || session.kind === options.kind) &&
      (!options.sessionId || session.sessionId === options.sessionId) &&
      (!options.startDate || session.onDate >= options.startDate) &&
      (!options.endDate || session.onDate <= options.endDate) &&
      has(options.sessions, session.sessionId) &&
      has(options.days, weekday(session.onDate)) &&
      has(options.rooms, session.roomName),
  );

  const students = source.report.students
    .filter((student) => has(codes, student.studentCode))
    .map((student) => toRow(source, student, sessions))
    .filter(({ counts, outMinutes }) => {
      const rate = hasDecided(counts) ? attendanceRate(counts) : null;
      if (options.rateBelow !== undefined && (rate === null || rate >= options.rateBelow)) return false;
      if (options.rateFrom !== undefined && (rate === null || rate < options.rateFrom)) return false;
      return counts.absent >= options.minAbsent && counts.late >= options.minLate && outMinutes >= options.minOut;
    });
  const byCode = (a: StudentRow, b: StudentRow) => a.code.localeCompare(b.code);
  const rateKey = ({ counts }: StudentRow) => (hasDecided(counts) ? attendanceRate(counts) : 101);
  students.sort((a, b) => {
    if (options.sort === 'name') return a.name.localeCompare(b.name, 'th') || byCode(a, b);
    if (options.sort === 'rate') return rateKey(a) - rateKey(b) || byCode(a, b);
    return byCode(a, b);
  });
  return { sessions, students };
}

function toRow(source: ExportSource, student: StudentAttendanceReport, sessions: SessionSummaryReport[]): StudentRow {
  const found = new Map<string, StudentSessionStatus>(student.sessions.map((s) => [s.sessionId, s]));
  const counts = zero();
  const entries = sessions.map((session): Entry => {
    const own = found.get(session.sessionId);
    const status = own?.status ?? 'unrecorded';
    const key = `${session.sessionId}|${student.studentCode}`;
    const seen = own?.firstSeenAt ?? null;
    add(counts, status);
    // อนุมัติใบลาก็บันทึกในชื่ออาจารย์ จึงดูใบลาก่อน
    const from =
      status === 'unrecorded'
        ? null
        : status === 'leave' && source.leaveReasons.has(key)
          ? 'leave'
          : source.edited.has(key)
            ? 'teacher'
            : 'camera';
    return {
      session,
      status,
      firstSeenAt: seen,
      lateMinutes:
        status === 'late' && seen
          ? Math.max(0, Math.floor((Date.parse(seen) - Date.parse(session.startsAt)) / 60_000))
          : 0,
      outMinutes: Math.floor((own?.outOfRoomSeconds ?? 0) / 60),
      source: from,
      reason: status === 'leave' ? (source.leaveReasons.get(key) ?? '') : '',
    };
  });
  return {
    code: student.studentCode,
    name: student.fullName ?? '-',
    counts,
    lateMinutes: entries.reduce((sum, entry) => sum + entry.lateMinutes, 0),
    // รวมวินาทีก่อนปัด ให้ตรงกับหน้ารายงาน
    outMinutes: Math.floor(sessions.reduce((sum, s) => sum + (found.get(s.sessionId)?.outOfRoomSeconds ?? 0), 0) / 60),
    missed: student.missed,
    entries,
  };
}

type Selected = ReturnType<typeof select>;

const number = (v: number): Cell => (v ? { v } : { v, ink: 'muted' });
const countCells = (counts: AttendanceCounts): Cell[] =>
  COUNTED.map((key) => (counts[key] && (key === 'late' || key === 'absent') ? { v: counts[key], ink: key } : number(counts[key])));
const rateCell = (counts: AttendanceCounts): Cell =>
  hasDecided(counts) ? { v: attendanceRate(counts), k: 'rate', ink: 'strong' } : { v: '-', ink: 'muted' };
// มาจริงในห้อง ไม่รวมลา เทียบกับครั้งที่มีผลแล้ว
const cameCell = (counts: AttendanceCounts): Cell =>
  hasDecided(counts)
    ? { v: counts.present + counts.late, k: 'of', of: counts.total - counts.pending }
    : { v: '-', ink: 'muted' };

const col = (label: string, width: number, align: Column['align'] = 'left', csv?: string[]): Column => ({ label, width, align, ...(csv ? { csv } : {}) });
const countColumns = () => COUNTED.map((key) => col(RESULT_NAMES[key], key === 'pending' ? 48 : 40, 'right'));
const cameColumn = () => col('เข้า (ครั้ง)', 58, 'right', ['เข้า (ครั้ง)', 'ครั้งที่มีผล']);
const rateColumn = () => col('อัตรา', 52, 'right', ['อัตรา (%)']);

function total(rows: AttendanceCounts[]): AttendanceCounts {
  const sum = zero();
  for (const counts of rows) for (const key of [...COUNTED, 'total'] as const) sum[key] += counts[key];
  return sum;
}
const countsOf = (students: StudentRow[], index: number) => {
  const counts = zero();
  for (const student of students) add(counts, student.entries[index].status);
  return counts;
};

const lostRight = ({ missed }: StudentRow) => missed !== null && missed.count > missed.max;
const rightCells = (student: StudentRow): Cell[] => {
  if (!student.missed) return [];
  const lost = lostRight(student);
  return [
    lost ? { v: student.missed.count, ink: 'absent' } : number(student.missed.count),
    lost ? { v: 'หมดสิทธิ์', ink: 'absent' } : { v: 'มีสิทธิ์' },
  ];
};

function studentTable({ students }: Selected, options: ExportOptions, { maxMissed }: CourseRules): Table {
  const extra = (key: 'late' | 'out') => options.extra?.includes(key);
  return {
    part: 'students',
    title: PART_NAMES.students,
    columns: [
      col('ลำดับ', 38, 'right'),
      col('รหัสนักศึกษา', 80),
      col('ชื่อ-นามสกุล', 170),
      ...countColumns(),
      cameColumn(),
      rateColumn(),
      ...(extra('late') ? [col('สายรวม (นาที)', 76, 'right')] : []),
      ...(extra('out') ? [col('นอกห้อง (นาที)', 80, 'right')] : []),
      ...(maxMissed === null ? [] : [col('ขาด+ลา (ครั้ง)', 72, 'right'), col('สิทธิ์สอบ', 60)]),
    ],
    rows: students.map((student, index) => [
      { v: index + 1, ink: 'muted' },
      { v: student.code },
      { v: student.name, ink: 'strong' },
      ...countCells(student.counts),
      cameCell(student.counts),
      rateCell(student.counts),
      ...(extra('late') ? [number(student.lateMinutes)] : []),
      ...(extra('out') ? [number(student.outMinutes)] : []),
      ...rightCells(student),
    ]),
    foot: [],
  };
}

function sessionTable({ sessions, students }: Selected): Table {
  return {
    part: 'sessions',
    title: PART_NAMES.sessions,
    columns: [
      col('ลำดับ', 38, 'right'),
      col('วันที่', 74),
      col('วัน', 58),
      col('เวลา', 74),
      col('ประเภท', 58),
      col('หัวข้อ', 100),
      col('ห้อง', 84),
      ...countColumns(),
      col('เข้า (คน)', 54, 'right', ['เข้า (คน)', 'คนที่มีผล']),
      rateColumn(),
    ],
    rows: sessions.map((session, index) => {
      const counts = countsOf(students, index);
      return [
        { v: index + 1, ink: 'muted' },
        { v: session.onDate, k: 'date', ink: 'strong' },
        { v: DAYS[weekday(session.onDate)] },
        { v: hours(session) },
        { v: session.kind === 'exam' ? 'คาบสอบ' : 'คาบเรียน' },
        { v: session.title || '-' },
        { v: session.roomName },
        ...countCells(counts),
        cameCell(counts),
        rateCell(counts),
      ];
    }),
    foot: [],
  };
}

// แถวล่างคือของแต่ละวัน สองช่องขวาคือของแต่ละคน
function gridTable({ sessions, students }: Selected): Table {
  const daily = sessions.map((_, index) => countsOf(students, index));
  const all = total(daily);
  const day = (session: SessionSummaryReport) => `${Number(session.onDate.slice(8))}/${Number(session.onDate.slice(5, 7))}`;
  return {
    part: 'grid',
    title: PART_NAMES.grid,
    columns: [
      col('รหัสนักศึกษา', 66),
      col('ชื่อ-นามสกุล', 128),
      ...sessions.map((session) =>
        col(day(session), 34, 'center', [`${session.onDate} ${clock(session.startsAt)}${session.kind === 'exam' ? ' สอบ' : ''}`]),
      ),
      cameColumn(),
      rateColumn(),
    ],
    rows: students.map((student) => [
      { v: student.code },
      { v: student.name, ink: 'strong' },
      ...student.entries.map(({ status }): Cell =>
        status === 'unrecorded'
          ? { v: '–', raw: RESULT_NAMES.unrecorded, tone: status, ink: 'muted' }
          : { v: RESULT_NAMES[status], tone: status },
      ),
      cameCell(student.counts),
      rateCell(student.counts),
    ]),
    foot: students.length && sessions.length
      ? [
          [
            { v: 'นักศึกษาที่มา (คน)', ink: 'strong' },
            { v: '' },
            ...daily.map((counts): Cell => (hasDecided(counts) ? { v: counts.present + counts.late } : { v: '-', ink: 'muted' })),
            cameCell(all),
            { v: '' },
          ],
          [
            { v: 'อัตราของวัน', ink: 'strong' },
            { v: '' },
            ...daily.map(rateCell),
            { v: '' },
            rateCell(all),
          ],
        ]
      : [],
    note: 'มาและสายนับเป็นเข้า ส่วนอัตรานับลาด้วย ไม่นับรอตรวจและไม่มีผล',
  };
}

function logTable({ sessions, students }: Selected, options: ExportOptions): Table {
  const extra = (key: 'seen' | 'late' | 'out' | 'reason' | 'source') => options.extra?.includes(key);
  const rows = sessions.flatMap((session, index) =>
    students.flatMap((student) => {
      const entry = student.entries[index];
      if (options.results?.length && !options.results.includes(entry.status)) return [];
      if (options.source && entry.source !== options.source) return [];
      const row: Cell[] = [
        { v: session.onDate, k: 'date' },
        { v: hours(session) },
        { v: student.code },
        { v: student.name, ink: 'strong' },
        { v: RESULT_NAMES[entry.status], tone: entry.status },
      ];
      if (extra('seen')) row.push({ v: entry.firstSeenAt ? clock(entry.firstSeenAt) : '-' });
      if (extra('late')) row.push(number(entry.lateMinutes));
      if (extra('out')) row.push(number(entry.outMinutes));
      if (extra('source')) row.push({ v: entry.source ? SOURCE_NAMES[entry.source] : '-' });
      if (extra('reason')) row.push({ v: entry.reason || '-' });
      return [row];
    }),
  );
  return {
    part: 'log',
    title: PART_NAMES.log,
    columns: [
      col('วันที่', 74),
      col('เวลา', 74),
      col('รหัสนักศึกษา', 78),
      col('ชื่อ-นามสกุล', 160),
      col('ผล', 56, 'center'),
      ...(extra('seen') ? [col('เห็นครั้งแรก', 64)] : []),
      ...(extra('late') ? [col('สาย (นาที)', 60, 'right')] : []),
      ...(extra('out') ? [col('นอกห้อง (นาที)', 78, 'right')] : []),
      ...(extra('source') ? [col('ที่มาของผล', 66)] : []),
      ...(extra('reason') ? [col('เหตุผลการลา', 130)] : []),
    ],
    rows,
    foot: [],
  };
}

function describeFilters(options: ExportOptions): [string, string][] {
  const out: [string, string][] = [];
  if (options.studentCode) out.push(['รหัสนักศึกษา', options.studentCode]);
  else if (options.students?.length) out.push(['นักศึกษา', `เลือก ${options.students.length} คน`]);
  if (options.rateBelow !== undefined) out.push(['อัตรา', `ต่ำกว่า ${options.rateBelow}%`]);
  if (options.rateFrom !== undefined) out.push(['อัตรา', `ตั้งแต่ ${options.rateFrom}%`]);
  if (options.minAbsent) out.push(['ขาด', `ตั้งแต่ ${options.minAbsent} ครั้ง`]);
  if (options.minLate) out.push(['สาย', `ตั้งแต่ ${options.minLate} ครั้ง`]);
  if (options.minOut) out.push(['นอกห้อง', `ตั้งแต่ ${options.minOut} นาที`]);
  const { startDate, endDate } = options;
  if (startDate && endDate) out.push(['ช่วงวันที่', thaiRange(startDate, endDate)]);
  else if (startDate) out.push(['ช่วงวันที่', `ตั้งแต่ ${thaiDate(startDate)}`]);
  else if (endDate) out.push(['ช่วงวันที่', `ถึง ${thaiDate(endDate)}`]);
  if (options.kind !== 'all') out.push(['ประเภท', options.kind === 'exam' ? 'คาบสอบ' : 'คาบเรียน']);
  if (options.days?.length) {
    out.push(['วันที่สอน', [...options.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => DAYS[d]).join(', ')]);
  }
  if (options.rooms?.length) out.push(['ห้อง', options.rooms.join(', ')]);
  if (options.sessionId) out.push(['คาบ', 'เลือก 1 คาบ']);
  else if (options.sessions?.length) out.push(['คาบ', `เลือก ${options.sessions.length} คาบ`]);
  if (options.results?.length) out.push(['ผลในรายครั้ง', options.results.map((key) => RESULT_NAMES[key]).join(', ')]);
  if (options.source) out.push(['ที่มาในรายครั้ง', SOURCE_NAMES[options.source]]);
  return out;
}

function summarize({ sessions, students }: Selected, options: ExportOptions, rules: CourseRules, exportedAt: string): Summary {
  const counts = total(students.map((student) => student.counts));
  const filters = describeFilters(options);
  return {
    kpis: [
      { label: 'อัตราเข้าเรียน', value: hasDecided(counts) ? `${attendanceRate(counts)}%` : '-' },
      ...COUNTED.map((key) => ({
        label: RESULT_NAMES[key],
        value: counts[key].toLocaleString('en-US'),
        ...(key === 'late' || key === 'absent' ? { ink: key } : {}),
      })),
      { label: 'คาบ', value: String(sessions.length) },
    ],
    info: [
      ['นักศึกษา', `${students.length} คน`],
      ['คาบ', sessions.length ? `${sessions.length} คาบ ${thaiRange(sessions[0].onDate, sessions[sessions.length - 1].onDate)}` : '-'],
      ...(filters.length ? filters : ([['ตัวกรอง', 'ไม่ได้กรอง']] as [string, string][])),
      ...(rules.maxMissed === null ? [] : ([['หมดสิทธิ์สอบ', `${students.filter(lostRight).length} คน`]] as [string, string][])),
      ['ส่งออกเมื่อ', exportedAt],
    ],
    rules: [
      ['สาย', `มาหลังเริ่มคาบเกิน ${rules.lateAfterMin} นาที`],
      ['ขาด', rules.absentAfterMin === null ? 'ไม่มาจนจบคาบ' : `มาหลังเริ่มคาบเกิน ${rules.absentAfterMin} นาที`],
      ['นอกห้อง', `ไม่เกิน ${rules.outOfRoomLimitMin} นาที`],
      ...(sessions.some((session) => session.kind === 'exam') ? ([['คาบสอบ', 'ใช้เกณฑ์ที่ตั้งไว้ในแต่ละคาบ']] as [string, string][]) : []),
      ...(rules.maxMissed === null ? [] : ([['สิทธิ์สอบ', `ขาดและลารวมกันไม่เกิน ${rules.maxMissed} ครั้ง ไม่นับคาบสอบ`]] as [string, string][])),
      ['อัตรา', RATE_NOTE],
    ],
    counts,
    lowest: students
      .filter((student) => hasDecided(student.counts))
      .sort((a, b) => attendanceRate(a.counts) - attendanceRate(b.counts) || a.code.localeCompare(b.code))
      .slice(0, 8)
      .map(({ code, name, counts: own }) => ({ code, name, absent: own.absent, rate: `${attendanceRate(own)}%` })),
  };
}

export function buildExport(source: ExportSource, options: ExportOptions, format: ExportFormat, now: Date): ExportDocument {
  const selected = select(source, options, now);
  const parts = partsFor(options, format);
  const local = bangkok(now);
  const exportedAt = `${thaiDate(local.slice(0, 10))} ${local.slice(11, 16)}`;
  const makers = {
    students: () => studentTable(selected, options, source.rules),
    sessions: () => sessionTable(selected),
    grid: () => gridTable(selected),
    log: () => logTable(selected, options),
  };
  const code = source.report.course.code.replace(/[\\/:*?"<>|]/g, '-');
  return {
    fileName: `${code}-${format === 'csv' ? PART_NAMES[parts[0]] : 'รายงานการเข้าเรียน'}-${local.slice(0, 10)}.${format}`,
    course: source.report.course,
    exportedAt,
    parts,
    students: selected.students.length,
    sessions: selected.sessions.length,
    summary: summarize(selected, options, source.rules, exportedAt),
    tables: parts.flatMap((part) => (part === 'summary' ? [] : [makers[part]()])),
  };
}

export type Page =
  | { part: 'summary'; title: string }
  | { part: ExportPart; title: string; columns: Column[]; rows: Cell[][]; foot: Cell[][]; note?: string };

const PAGE_ROWS = 21;
const PAGE_SESSIONS = 14;
const GRID_SIDE = 2;

// ตารางเช็กชื่อกว้างเกินหน้า แบ่งครั้งละ 14 คาบ สรุปของแต่ละคนอยู่หน้าชุดสุดท้าย
function sliceGrid(table: Table, from: number): { table: Table; range: string } {
  const last = table.columns.length - GRID_SIDE;
  const to = Math.min(from + PAGE_SESSIONS, last);
  const cut = <T>(row: T[]) => [...row.slice(0, GRID_SIDE), ...row.slice(from, to), ...(to === last ? row.slice(last) : [])];
  const date = (index: number) => table.columns[index].csv![0].slice(0, 10);
  return {
    table: { ...table, columns: cut(table.columns), rows: table.rows.map(cut), foot: table.foot.map(cut) },
    range: to > from ? ` ${thaiRange(date(from), date(to - 1))}` : '',
  };
}

export function paginate(doc: ExportDocument): Page[] {
  const pages: Page[] = [];
  for (const part of doc.parts) {
    const table = doc.tables.find((item) => item.part === part);
    if (!table) {
      pages.push({ part: 'summary', title: PART_NAMES.summary });
      continue;
    }
    const sets = [{ table, range: '' }];
    if (part === 'grid') {
      sets.length = 0;
      const last = table.columns.length - GRID_SIDE;
      let from = GRID_SIDE;
      do {
        sets.push(sliceGrid(table, from));
        from += PAGE_SESSIONS;
      } while (from < last);
    }
    for (const set of sets) {
      const count = Math.max(1, Math.ceil(set.table.rows.length / PAGE_ROWS));
      for (let index = 0; index < count; index += 1) {
        const end = index === count - 1;
        pages.push({
          part,
          title: `${table.title}${set.range}${count > 1 ? ` (${index + 1}/${count})` : ''}`,
          columns: set.table.columns,
          rows: set.table.rows.slice(index * PAGE_ROWS, (index + 1) * PAGE_ROWS),
          foot: end ? set.table.foot : [],
          ...(end && table.note ? { note: table.note } : {}),
        });
      }
    }
  }
  return pages;
}
