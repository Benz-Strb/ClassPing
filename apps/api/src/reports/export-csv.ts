import type { Cell, ExportDocument, Table } from './export-tables.js';

function escapeCsv(value: string | number): string {
  const raw = String(value);
  // "-" เดี่ยว ๆ เป็นค่าว่าง ไม่ใช่สูตร ส่วน - ที่มีตัวอักษรตามหลังยังกัน
  const head = raw.trim();
  const formula = /^[=+@]/u.test(head) || (head.startsWith('-') && head.length > 1) || /^[\t\r]/u.test(raw);
  const text = typeof value === 'string' && formula ? `'${raw}` : raw;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// 30/32 เปิดใน Excel แล้วกลายเป็นวันที่ จึงแยกเป็นสองช่อง
export function csvTable(table: Table) {
  const heads = table.columns.map((column) => column.csv ?? [column.label]);
  const split = (row: Cell[]) =>
    row.flatMap((cell, index) =>
      cell.k === 'of' ? [cell.v, cell.of!] : heads[index].map(() => cell.raw ?? cell.v),
    );
  return { heads: heads.flat(), rows: table.rows.map(split), foot: table.foot.map(split) };
}

// ตารางเดียวต่อไฟล์ หัวอยู่แถวแรก เปิดในโปรแกรมไหนก็เรียงและกรองต่อได้
export function renderCsv(doc: ExportDocument): string {
  const { heads, rows, foot } = csvTable(doc.tables[0]);
  // BOM ให้ Excel อ่านภาษาไทยถูก
  return `\uFEFF${[heads, ...rows, ...foot].map((line) => line.map(escapeCsv).join(',')).join('\r\n')}`;
}
