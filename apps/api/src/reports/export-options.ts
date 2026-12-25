import { z } from 'zod';
import { attendanceFilterSchema } from './reports.types.js';

export const FORMATS = ['xlsx', 'pdf', 'csv'] as const;
export type ExportFormat = (typeof FORMATS)[number];

export const PARTS = ['summary', 'students', 'sessions', 'grid', 'log'] as const;
export type ExportPart = (typeof PARTS)[number];

export const EXTRAS = ['out', 'late', 'seen', 'source', 'reason'] as const;
export const RESULTS = ['present', 'late', 'absent', 'leave', 'pending', 'unrecorded'] as const;
export type Result = (typeof RESULTS)[number];

// ส่งหลายค่าเป็น a,b,c
const list = <T extends z.ZodType>(item: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value ? value.split(',') : undefined),
    z.array(item).max(1000).optional(),
  );
// ชื่อห้องอาจมีจุลภาค จึงส่งเป็น rooms=a&rooms=b
const names = z.preprocess(
  (value) => (value === undefined ? undefined : [value].flat()),
  z.array(z.string().min(1).max(200)).max(200).optional(),
);
const count = z.coerce.number().int().min(0).max(100_000).default(0);
const percent = z.coerce.number().min(0).max(100).optional();

export const exportOptionsSchema = z.intersection(
  attendanceFilterSchema,
  z.object({
    students: list(z.string().trim().min(1).max(50)),
    sessions: list(z.string().uuid()),
    days: list(z.coerce.number().int().min(0).max(6)),
    rooms: names,
    rateBelow: percent,
    rateFrom: percent,
    minAbsent: count,
    minLate: count,
    minOut: count,
    results: list(z.enum(RESULTS)),
    source: z.enum(['camera', 'leave', 'teacher']).optional(),
    parts: list(z.enum(PARTS)),
    extra: list(z.enum(EXTRAS)),
    sort: z.enum(['code', 'name', 'rate']).default('code'),
  }),
);

export type ExportOptions = z.infer<typeof exportOptionsSchema>;

export const previewOptionsSchema = z.intersection(
  exportOptionsSchema,
  z.object({ format: z.enum(FORMATS).default('xlsx') }),
);

const DEFAULT_PARTS: Record<ExportFormat, readonly ExportPart[]> = {
  xlsx: PARTS,
  pdf: ['summary', 'students', 'grid'],
  csv: ['students'],
};

// เรียงตามลำดับในไฟล์เสมอ ส่วน CSV มีได้ตารางเดียว
export function partsFor(options: ExportOptions, format: ExportFormat): ExportPart[] {
  const chosen = options.parts?.length ? options.parts : DEFAULT_PARTS[format];
  const parts = PARTS.filter((part) => chosen.includes(part));
  if (format !== 'csv') return parts;
  return [parts.find((part) => part !== 'summary') ?? 'students'];
}
