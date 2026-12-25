import { csvTable } from './export-csv.js';
import type { ExportFormat } from './export-options.js';
import { cellText, paginate, type Cell, type Column, type ExportDocument, type Page } from './export-tables.js';

// [ข้อความ, สีพื้นตามผล, สีตัวหนังสือ, ความยาวแถบอัตรา] ช่องธรรมดาส่งเป็นข้อความเฉย ๆ
export type PreviewCell = string | [string, string, string, number?];
type Head = Pick<Column, 'label' | 'align' | 'width'>;
interface PreviewTable {
  part: string;
  title: string;
  columns: Head[];
  rows: PreviewCell[][];
  foot: PreviewCell[][];
  note?: string;
}

export interface ExportPreview extends Pick<ExportDocument, 'fileName' | 'course' | 'exportedAt' | 'parts' | 'students' | 'sessions' | 'summary'> {
  // จำนวนแถวหรือหน้าทั้งหมดในไฟล์จริง
  rows: number;
  pageCount: number;
  tables: (PreviewTable & { total: number })[];
  pages: ({ part: 'summary'; title: string } | PreviewTable)[];
}

const MAX_ROWS = 250;
const MAX_PAGES = 80;

const cell = (item: Cell): PreviewCell =>
  item.tone || item.ink || item.k === 'rate'
    ? [cellText(item), item.tone ?? '', item.ink ?? '', ...(item.k === 'rate' ? [Number(item.v)] as [number] : [] as [])]
    : cellText(item);
const heads = (columns: Column[]): Head[] => columns.map(({ label, align, width }) => ({ label, align, width }));
const pageOf = (page: Page) =>
  'columns' in page
    ? { ...page, columns: heads(page.columns), rows: page.rows.map((row) => row.map(cell)), foot: page.foot.map((row) => row.map(cell)) }
    : page;

export function toPreview(doc: ExportDocument, format: ExportFormat): ExportPreview {
  const { fileName, course, exportedAt, parts, students, sessions, summary } = doc;
  const base = { fileName, course, exportedAt, parts, students, sessions, summary, rows: doc.tables.reduce((sum, table) => sum + table.rows.length, 0) };
  if (format === 'pdf') {
    const pages = paginate(doc);
    return { ...base, pageCount: pages.length, tables: [], pages: pages.slice(0, MAX_PAGES).map(pageOf) };
  }
  return {
    ...base,
    pageCount: 0,
    pages: [],
    tables: doc.tables.map((table) => {
      const shown = { ...table, rows: table.rows.slice(0, MAX_ROWS) };
      const shared = { part: table.part, title: table.title, total: table.rows.length };
      if (format === 'xlsx') {
        return { ...shared, columns: heads(table.columns), rows: shown.rows.map((row) => row.map(cell)), foot: table.foot.map((row) => row.map(cell)), ...(table.note ? { note: table.note } : {}) };
      }
      const csv = csvTable(shown);
      return {
        ...shared,
        columns: csv.heads.map((label) => ({ label, align: 'left' as const, width: 0 })),
        rows: csv.rows.map((row) => row.map(String)),
        foot: csv.foot.map((row) => row.map(String)),
      };
    }),
  };
}
