import ExcelJS from 'exceljs';
import { COLOR, INKS, TONES } from './export-theme.js';
import { courseLine, PART_NAMES, type Cell, type Column, type ExportDocument, type Table } from './export-tables.js';

// ไฟล์ Excel ฝังฟอนต์ไม่ได้ ใช้ตัวที่มีทั้งใน Windows และ Mac
const FONT = 'Tahoma';
const argb = (hex: string) => `FF${hex.slice(1).toUpperCase()}`;
const fill = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
const under = (hex: string): Partial<ExcelJS.Borders> => ({ bottom: { style: 'thin', color: { argb: argb(hex) } } });
const font = (color: string, extra: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: FONT, size: 10, color: { argb: argb(color) }, ...extra });

// เว้นขอบช่อง ตัวเลขชิดขวาจะได้ไม่ติดข้อความช่องถัดไป
const place = ({ align }: Column): Partial<ExcelJS.Alignment> => ({ vertical: 'middle', horizontal: align, ...(align === 'center' ? {} : { indent: 1 }) });

export async function renderXlsx(doc: ExportDocument): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  book.creator = 'ClassPing';
  for (const part of doc.parts) {
    const table = doc.tables.find((item) => item.part === part);
    const sheet = book.addWorksheet(PART_NAMES[part], {
      properties: { defaultRowHeight: 18 },
      pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
      headerFooter: { oddFooter: '&LClassPing&R&P / &N' },
    });
    if (table) writeTable(sheet, table);
    else writeSummary(sheet, doc);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

function writeCell(target: ExcelJS.Cell, cell: Cell) {
  target.value = cell.v;
  if (cell.k === 'date') {
    target.value = new Date(`${cell.v}T00:00:00Z`);
    // แสดงเป็น พ.ศ. แต่ยังเป็นวันที่จริง เรียงได้
    target.numFmt = '[$-107041E]d mmm yyyy';
  } else if (cell.k === 'rate') {
    target.value = Number(cell.v) / 100;
    target.numFmt = '0.0%';
  } else if (cell.k === 'of') {
    // เห็นเป็น 30/32 แต่ค่าในช่องคือ 30 รวมต่อได้
    target.numFmt = `0"/${cell.of}"`;
  }
  const tone = cell.tone && TONES[cell.tone];
  target.font = font(tone ? tone.ink : cell.ink ? INKS[cell.ink] : COLOR.ink, { bold: cell.ink === 'strong' });
  if (tone?.fill) target.fill = fill(tone.fill);
}

function writeTable(sheet: ExcelJS.Worksheet, table: Table) {
  const pinned = table.part === 'grid' ? 2 : table.part === 'students' ? 3 : 0;
  sheet.views = [{ state: 'frozen', xSplit: pinned, ySplit: 1, showGridLines: false }];
  sheet.pageSetup.printTitlesRow = '1:1';
  sheet.columns = table.columns.map((column) => ({ width: Math.max(7.5, column.width / 4.6) }));

  const head = sheet.getRow(1);
  head.height = 24;
  table.columns.forEach((column, index) => {
    const cell = head.getCell(index + 1);
    cell.value = column.label;
    cell.font = font(COLOR.ink, { bold: true });
    cell.fill = fill(COLOR.band);
    cell.border = under(COLOR.headLine);
    cell.alignment = place(column);
  });
  if (table.rows.length) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: table.rows.length + 1, column: table.columns.length } };
  }

  [...table.rows, ...table.foot].forEach((cells, rowIndex) => {
    const row = sheet.getRow(rowIndex + 2);
    const foot = rowIndex >= table.rows.length;
    row.height = foot ? 22 : 18;
    cells.forEach((cell, index) => {
      const target = row.getCell(index + 1);
      writeCell(target, cell);
      target.alignment = place(table.columns[index]);
      target.border = under(COLOR.line);
      if (foot) {
        target.fill = fill(COLOR.foot);
        if (rowIndex === table.rows.length) target.border = { ...target.border, top: { style: 'thin', color: { argb: argb(COLOR.headLine) } } };
      }
    });
    if (foot) sheet.mergeCells(rowIndex + 2, 1, rowIndex + 2, 2);
  });
  if (table.note) {
    const note = sheet.getCell(table.rows.length + table.foot.length + 3, 1);
    note.value = table.note;
    note.font = font(COLOR.muted);
  }

  const rate = table.columns.findIndex((column) => column.label === 'อัตรา') + 1;
  if (rate && table.rows.length) {
    const letter = sheet.getColumn(rate).letter;
    sheet.addConditionalFormatting({
      ref: `${letter}2:${letter}${table.rows.length + 1}`,
      rules: [{
        type: 'dataBar', priority: 1, gradient: false, minLength: 0, maxLength: 100,
        cfvo: [{ type: 'num', value: 0 }, { type: 'num', value: 1 }],
        color: { argb: argb(COLOR.bar) },
      } as unknown as ExcelJS.ConditionalFormattingRule],
    });
  }
}

function writeSummary(sheet: ExcelJS.Worksheet, doc: ExportDocument) {
  const { summary, course } = doc;
  const width = summary.kpis.length;
  sheet.views = [{ showGridLines: false }];
  sheet.columns = Array.from({ length: width }, () => ({ width: 17 }));
  const band = (row: number, value: string, height: number, style: Partial<ExcelJS.Font>) => {
    sheet.mergeCells(row, 1, row, width);
    const cell = sheet.getCell(row, 1);
    cell.value = value;
    cell.font = style;
    cell.fill = fill(COLOR.band);
    cell.alignment = { vertical: 'middle', indent: 1 };
    sheet.getRow(row).height = height;
  };
  band(1, 'รายงานการเข้าเรียน', 34, font(COLOR.ink, { size: 18, bold: true }));
  band(2, courseLine(doc), 22, font(COLOR.onBand, { size: 11 }));

  sheet.getRow(4).height = 30;
  summary.kpis.forEach((item, index) => {
    const value = sheet.getCell(4, index + 1);
    value.value = item.value;
    value.font = font(item.ink ? INKS[item.ink] : COLOR.ink, { size: 18, bold: true });
    const label = sheet.getCell(5, index + 1);
    label.value = item.label;
    label.font = font(COLOR.muted);
    label.border = under(COLOR.line);
    value.alignment = label.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
  });

  let row = 7;
  const section = (title: string, lines: [string, string][]) => {
    const heading = sheet.getCell(row, 1);
    heading.value = title;
    heading.font = font(COLOR.ink, { size: 12, bold: true });
    heading.alignment = { indent: 1 };
    row += 1;
    for (const [key, value] of lines) {
      sheet.mergeCells(row, 2, row, width);
      const name = sheet.getCell(row, 1);
      const text = sheet.getCell(row, 2);
      name.value = key;
      name.font = font(COLOR.muted);
      name.alignment = { indent: 1, vertical: 'top' };
      text.value = value;
      text.font = font(COLOR.ink);
      text.alignment = { wrapText: true, vertical: 'top' };
      // ช่องที่รวมกัน Excel ไม่ขยายความสูงให้เอง
      sheet.getRow(row).height = 18 * Math.max(1, Math.ceil(value.length / 105));
      row += 1;
    }
    row += 1;
  };
  section('ข้อมูลในไฟล์นี้', summary.info);
  section('เกณฑ์ของวิชา', summary.rules);
  sheet.headerFooter.oddHeader = `&L${course.code.replace(/&/g, '&&')}`;
}
