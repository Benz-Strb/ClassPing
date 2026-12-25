import type { AttendanceCounts, ReportFilters } from "./reports";
import { addDays, formatBuddhistDate, formatDateRange, WEEKDAYS } from "./time.ts";

export type Format = "xlsx" | "pdf" | "csv";
export type Part = "summary" | "students" | "sessions" | "grid" | "log";
export type Extra = "out" | "late" | "seen" | "source" | "reason";
export type Result = "present" | "late" | "absent" | "leave" | "pending" | "unrecorded";
export type Source = "all" | "camera" | "leave" | "teacher";
export type Sort = "code" | "name" | "rate";

export const FORMATS: Record<Format, { name: string }> = {
  xlsx: { name: "Excel" },
  pdf: { name: "PDF" },
  csv: { name: "CSV" },
};
export const PARTS: Record<Part, string> = { summary: "สรุป", students: "รายคน", sessions: "รายคาบ", grid: "ตารางเช็กชื่อ", log: "รายครั้ง" };
export const EXTRAS: Record<Extra, string> = { out: "นาทีที่อยู่นอกห้อง", late: "นาทีที่มาสาย", seen: "เวลาที่เห็นครั้งแรก", source: "ผลที่อาจารย์แก้เอง", reason: "เหตุผลการลา" };
export const RESULTS: Record<Result, string> = { present: "มา", late: "สาย", absent: "ขาด", leave: "ลา", pending: "รอตรวจ", unrecorded: "ไม่มีผล" };
export const SOURCES: Record<Source, string> = { all: "ทั้งหมด", camera: "กล้อง", leave: "ใบลา", teacher: "อาจารย์แก้" };
export const SORTS: Record<Sort, string> = { code: "ตามรหัส", name: "ตามชื่อ", rate: "อัตราต่ำสุด" };

export const keysOf = <T extends string>(record: Record<T, unknown>) => Object.keys(record) as T[];

export interface ExportFilters {
  students: string[];
  rate: "all" | "below" | "from";
  percent: number;
  minAbsent: number;
  minLate: number;
  minOut: number;
  from: string;
  to: string;
  sessions: string[];
  kind: ReportFilters["kind"];
  days: number[];
  rooms: string[];
  results: Result[];
  source: Source;
}

// PDF กับ Excel จำแผ่นที่เลือกแยกกัน เพราะรายครั้งใน PDF ยาวหลายหน้า
export interface ExportFile {
  format: Format;
  parts: Record<"xlsx" | "pdf", Part[]>;
  table: Exclude<Part, "summary">;
  extra: Extra[];
  sort: Sort;
}

export const NO_FILTERS: ExportFilters = {
  students: [], rate: "all", percent: 80, minAbsent: 0, minLate: 0, minOut: 0,
  from: "", to: "", sessions: [], kind: "all", days: [], rooms: [], results: [], source: "all",
};
export const DEFAULT_FILE: ExportFile = {
  format: "xlsx",
  parts: { xlsx: ["summary", "students", "sessions", "grid", "log"], pdf: ["summary", "students", "grid"] },
  table: "students",
  extra: ["out", "late", "seen", "source"],
  sort: "code",
};

export const partsOf = (file: ExportFile): Part[] => (file.format === "csv" ? [file.table] : keysOf(PARTS).filter((part) => file.parts[file.format as "xlsx" | "pdf"].includes(part)));

export function buildExportQuery(filters: ExportFilters, file: ExportFile): string {
  const params = new URLSearchParams();
  const list = (name: string, values: readonly (string | number)[]) => { if (values.length) params.set(name, values.join(",")); };
  const count = (name: string, value: number) => { if (value > 0) params.set(name, String(value)); };
  list("students", filters.students);
  if (filters.rate !== "all" && filters.percent) params.set(filters.rate === "below" ? "rateBelow" : "rateFrom", String(filters.percent));
  count("minAbsent", filters.minAbsent);
  count("minLate", filters.minLate);
  count("minOut", filters.minOut);
  if (filters.from) params.set("startDate", filters.from);
  if (filters.to) params.set("endDate", filters.to);
  list("sessions", filters.sessions);
  if (filters.kind !== "all") params.set("kind", filters.kind);
  list("days", filters.days);
  // ชื่อห้องอาจมีจุลภาค
  for (const room of filters.rooms) params.append("rooms", room);
  list("results", filters.results);
  if (filters.source !== "all") params.set("source", filters.source);
  list("parts", partsOf(file));
  list("extra", file.extra);
  params.set("sort", file.sort);
  return `?${params}`;
}

export function describeFilters(filters: ExportFilters, nameOf: (code: string) => string): string[] {
  const said: string[] = [];
  if (filters.students.length) said.push(filters.students.length === 1 ? nameOf(filters.students[0]) : `นักศึกษา ${filters.students.length} คน`);
  if (filters.rate !== "all" && filters.percent) said.push(filters.rate === "below" ? `อัตราต่ำกว่า ${filters.percent}%` : `อัตราตั้งแต่ ${filters.percent}%`);
  if (filters.minAbsent) said.push(`ขาดตั้งแต่ ${filters.minAbsent} ครั้ง`);
  if (filters.minLate) said.push(`สายตั้งแต่ ${filters.minLate} ครั้ง`);
  if (filters.minOut) said.push(`นอกห้องตั้งแต่ ${filters.minOut} นาที`);
  if (filters.from && filters.to) said.push(formatDateRange(filters.from, filters.to));
  else if (filters.from) said.push(`ตั้งแต่ ${formatBuddhistDate(filters.from)}`);
  else if (filters.to) said.push(`ถึง ${formatBuddhistDate(filters.to)}`);
  if (filters.sessions.length) said.push(`เลือก ${filters.sessions.length} คาบ`);
  if (filters.kind !== "all") said.push(filters.kind === "exam" ? "คาบสอบ" : "คาบเรียน");
  said.push(...[...filters.days].sort().map((day) => WEEKDAYS[day]), ...filters.rooms, ...filters.results.map((result) => RESULTS[result]));
  if (filters.source !== "all") said.push(SOURCES[filters.source]);
  return said;
}

export const datePresets = (today: string) => [
  { label: "ทุกวัน", from: "", to: "" },
  { label: "7 วันล่าสุด", from: addDays(today, -6), to: today },
  { label: "30 วันล่าสุด", from: addDays(today, -29), to: today },
  { label: "เดือนนี้", from: `${today.slice(0, 7)}-01`, to: today },
];

// ข้อความ, สีพื้นตามผล, สีตัวหนังสือ, ความยาวแถบอัตรา
export type PreviewCell = string | [text: string, tone: string, ink: string, rate?: number];
export interface PreviewTable {
  part: Part;
  title: string;
  columns: { label: string; align: "left" | "right" | "center"; width: number }[];
  rows: PreviewCell[][];
  foot: PreviewCell[][];
  note?: string;
}
export interface PreviewSummary {
  kpis: { label: string; value: string; ink?: string }[];
  info: [string, string][];
  rules: [string, string][];
  counts: AttendanceCounts;
  lowest: { code: string; name: string; absent: number; rate: string }[];
}
export interface ExportPreview {
  fileName: string;
  course: { code: string; name: string; section: string | null };
  exportedAt: string;
  parts: Part[];
  students: number;
  sessions: number;
  rows: number;
  pageCount: number;
  summary: PreviewSummary;
  tables: (PreviewTable & { total: number })[];
  pages: ({ part: "summary"; title: string } | PreviewTable)[];
}

// บอกว่าทำไมยังส่งออกไม่ได้ ไม่มีปัญหาคืนค่าว่าง
export function exportProblem(file: ExportFile, preview: ExportPreview | null): string {
  if (!partsOf(file).length) return "เลือกอย่างน้อย 1 อย่างที่จะใส่ในไฟล์";
  if (preview && (!preview.students || !preview.sessions || (file.format === "csv" && !preview.rows))) return "ไม่พบข้อมูลตามตัวกรองนี้";
  return "";
}
