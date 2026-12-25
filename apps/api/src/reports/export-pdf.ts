import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { COLOR, INKS, STACK, TONES } from './export-theme.js';
import { cellText, courseLine, paginate, type Cell, type Column, type ExportDocument, type Page } from './export-tables.js';

const require = createRequire(import.meta.url);
const fontFile = (name: string) => require.resolve(`@expo-google-fonts/noto-sans-thai/${name}`);
const FONTS = {
  regular: fontFile('400Regular/NotoSansThai_400Regular.ttf'),
  strong: fontFile('600SemiBold/NotoSansThai_600SemiBold.ttf'),
};

const SIDE = 32;
const ROW = 19;
type Doc = PDFKit.PDFDocument;

export async function renderPdf(source: ExportDocument): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 0,
    autoFirstPage: false,
    info: { Title: `รายงานการเข้าเรียน ${source.course.code}`, Creator: 'ClassPing' },
  });
  const chunks: Buffer[] = [];
  const completed = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  doc.registerFont('regular', FONTS.regular);
  doc.registerFont('strong', FONTS.strong);

  const pages = paginate(source);
  pages.forEach((page, index) => {
    doc.addPage();
    const top = drawHeader(doc, source, index === 0);
    if ('columns' in page) drawTable(doc, page, top);
    else drawSummary(doc, source, top);
    write(doc, `ClassPing · ส่งออกเมื่อ ${source.exportedAt}`, SIDE, 574, 400, { size: 8, color: COLOR.muted });
    write(doc, `หน้า ${index + 1} / ${pages.length}`, doc.page.width - SIDE - 200, 574, 200, { size: 8, color: COLOR.muted, align: 'right' });
  });
  doc.end();
  return completed;
}

function write(
  doc: Doc,
  text: string,
  x: number,
  y: number,
  width: number,
  { size = 9, color = COLOR.ink as string, strong = false, align = 'left' as Column['align'] } = {},
) {
  doc.font(strong ? 'strong' : 'regular').fontSize(size).fillColor(color);
  // ตัดเองให้พอดีช่อง ellipsis ของ pdfkit ใช้กับบรรทัดเดียวไม่ได้
  let line = text.replace(/\s+/g, ' ');
  if (doc.widthOfString(line) > width) {
    let low = 0;
    let high = line.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (doc.widthOfString(`${line.slice(0, middle)}…`) <= width) low = middle;
      else high = middle - 1;
    }
    line = `${line.slice(0, low)}…`;
  }
  const own = doc.widthOfString(line);
  const at = align === 'right' ? x + width - own : align === 'center' ? x + (width - own) / 2 : x;
  doc.text(line, at, y, { lineBreak: false });
}

function drawHeader(doc: Doc, source: ExportDocument, first: boolean): number {
  const height = first ? 54 : 32;
  const width = doc.page.width - SIDE * 2;
  doc.rect(0, 0, doc.page.width, height).fill(COLOR.band);
  if (first) {
    write(doc, 'รายงานการเข้าเรียน', SIDE, 13, 300, { size: 17, strong: true });
    write(doc, courseLine(source), SIDE + 300, 21, width - 300, { size: 10, color: COLOR.onBand, align: 'right' });
  } else {
    write(doc, courseLine(source), SIDE, 8, width, { size: 10, color: COLOR.onBand });
  }
  return height;
}

function drawTable(doc: Doc, page: Extract<Page, { columns: Column[] }>, top: number) {
  let y = top + 12;
  write(doc, page.title, SIDE, y, 700, { size: 12, strong: true });
  y += 22;
  const natural = page.columns.reduce((sum, column) => sum + column.width, 0);
  // ชุดท้ายของตารางเช็กชื่อมีไม่กี่คาบ ไม่ต้องยืดเต็มหน้า
  const scale = Math.min((doc.page.width - SIDE * 2) / natural, page.part === 'grid' ? 1.05 : 2);
  const full = natural * scale;
  const xs: number[] = [];
  const widths = page.columns.map((column) => column.width * scale);
  widths.reduce((x, width, index) => ((xs[index] = x), x + width), SIDE);
  const pad = page.part === 'grid' ? 2 : 5;

  page.columns.forEach((column, index) => {
    write(doc, column.label, xs[index] + pad, y + 3, widths[index] - pad * 2, { size: 8.5, color: COLOR.onBand, strong: true, align: column.align });
  });
  y += ROW;
  doc.moveTo(SIDE, y).lineTo(SIDE + full, y).lineWidth(1).stroke(COLOR.headLine);

  const drawCell = (cell: Cell, index: number, width = widths[index]) => {
    const tone = cell.tone && TONES[cell.tone];
    if (tone?.fill) doc.roundedRect(xs[index] + 1.5, y + 2.5, width - 3, ROW - 5, 3).fill(tone.fill);
    if (cell.k === 'rate' && page.columns[index].align === 'right') {
      doc.rect(xs[index] + pad, y + ROW - 3, (width - pad * 2) * (Number(cell.v) / 100), 1.5).fill(COLOR.headLine);
    }
    write(doc, cellText(cell), xs[index] + pad, y + 3, width - pad * 2, {
      size: page.part === 'grid' && index > 1 ? 8 : 8.5,
      color: tone ? tone.ink : cell.ink ? INKS[cell.ink] : COLOR.ink,
      strong: cell.ink === 'strong',
      align: page.columns[index].align,
    });
  };
  for (const row of page.rows) {
    row.forEach((cell, index) => drawCell(cell, index));
    y += ROW;
    doc.moveTo(SIDE, y).lineTo(SIDE + full, y).lineWidth(0.5).stroke(COLOR.line);
  }
  if (page.foot.length) {
    doc.rect(SIDE, y, full, ROW * page.foot.length).fill(COLOR.foot);
    doc.moveTo(SIDE, y).lineTo(SIDE + full, y).lineWidth(1).stroke(COLOR.headLine);
    for (const row of page.foot) {
      drawCell(row[0], 0, widths[0] + widths[1]);
      row.slice(2).forEach((cell, index) => drawCell(cell, index + 2));
      y += ROW;
    }
  }
  if (page.note) write(doc, page.note, SIDE, y + 5, 700, { size: 8, color: COLOR.muted });
  if (!page.rows.length) write(doc, 'ไม่มีรายการ', SIDE, y + 8, full, { color: COLOR.muted });
}

function drawSummary(doc: Doc, { summary }: ExportDocument, top: number) {
  const full = doc.page.width - SIDE * 2;
  let y = top + 22;
  const unit = full / (summary.kpis.length + 0.5);
  summary.kpis.forEach((item, index) => {
    const x = SIDE + (index ? unit * (index + 0.5) : 0);
    if (index) doc.moveTo(x, y + 2).lineTo(x, y + 48).lineWidth(0.7).stroke('#c3d0dc');
    write(doc, item.value, x + (index ? 12 : 0), index ? y + 6 : y - 3, unit * (index ? 1 : 1.5) - 14, { size: index ? 18 : 27, strong: true, color: item.ink ? INKS[item.ink] : COLOR.ink });
    write(doc, item.label, x + (index ? 12 : 0), y + 34, unit - 14, { size: 9, color: COLOR.muted });
  });
  y += 66;

  const parts = STACK.filter(([key]) => summary.counts[key]);
  const sum = parts.reduce((all, [key]) => all + summary.counts[key], 0);
  let x = SIDE;
  for (const [key, color] of parts) {
    const width = (summary.counts[key] / sum) * (full - 2 * (parts.length - 1));
    doc.rect(x, y, width, 9).fill(color);
    x += width + 2;
  }
  y += 24;

  const half = (full - 30) / 2;
  const list = (title: string, lines: [string, string][], from: number) => {
    write(doc, title, SIDE, from, half, { size: 12, strong: true });
    let at = from + 22;
    for (const [key, value] of lines) {
      write(doc, key, SIDE, at, 90, { color: COLOR.muted });
      doc.font('regular').fontSize(9).fillColor(COLOR.ink).text(value, SIDE + 96, at, { width: half - 96, height: 30, ellipsis: true });
      at += Math.max(16, Math.min(32, doc.heightOfString(value, { width: half - 96 }) + 2));
    }
    return at + 10;
  };
  list('เกณฑ์ของวิชา', summary.rules, list('ข้อมูลในรายงานนี้', summary.info, y));

  const right = SIDE + half + 30;
  write(doc, 'อัตราเข้าเรียนต่ำสุด', right, y, half, { size: 12, strong: true });
  let at = y + 22;
  for (const student of summary.lowest) {
    write(doc, student.code, right, at + 3, 74);
    write(doc, student.name, right + 78, at + 3, half - 200, { strong: true });
    write(doc, `ขาด ${student.absent}`, right + half - 118, at + 3, 56, { color: COLOR.muted, align: 'right' });
    write(doc, student.rate, right + half - 56, at + 3, 56, { strong: true, align: 'right' });
    at += ROW;
    doc.moveTo(right, at).lineTo(right + half, at).lineWidth(0.5).stroke(COLOR.line);
  }
  if (!summary.lowest.length) write(doc, 'ยังไม่มีผล', right, at + 3, half, { color: COLOR.muted });
}
