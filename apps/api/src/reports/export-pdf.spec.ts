import PDFDocument from 'pdfkit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleSource } from '../../test/export-sample.js';
import { exportOptionsSchema } from './export-options.js';
import { renderPdf } from './export-pdf.js';
import { buildExport, type ExportSource } from './export-tables.js';
import { COLOR, STACK, TONES } from './export-theme.js';

afterEach(() => { vi.restoreAllMocks(); });

interface Box { page: number; x: number; y: number; width: number; height: number; color?: unknown }
interface Word extends Box { text: string }

// วาดจริงทั้งไฟล์ แล้วจดว่าตัวหนังสือกับกรอบแต่ละอันอยู่ตรงไหนของหน้า
async function drawn(query: Record<string, unknown>, from: ExportSource) {
  const words: Word[] = [];
  const boxes: Box[] = [];
  let page = -1;
  const proto = PDFDocument.prototype as unknown as Record<string, (...args: never[]) => unknown>;
  const watch = (name: string, see: (doc: PDFKit.PDFDocument, args: never[]) => void) => {
    const real = proto[name];
    vi.spyOn(proto, name).mockImplementation(function (this: PDFKit.PDFDocument, ...args: never[]) { see(this, args); return real.apply(this, args); });
  };
  watch('addPage', () => { page += 1; });
  // ข้อความหลายบรรทัดมีระยะบรรทัดด้านล่างรวมมาด้วย
  watch('text', (doc, args) => {
    const [text, x, y, options] = args as unknown as [string, number, number, { width?: number; height?: number }];
    const size = (doc as unknown as { _fontSize: number })._fontSize;
    words.push({ page, text, x, y, width: options.width ?? doc.widthOfString(text), height: options.height ? Math.min(options.height, doc.heightOfString(text, { width: options.width })) - 3 : size });
  });
  const box = (_doc: unknown, args: never[]) => { const [x, y, width, height] = args as number[]; boxes.push({ page, x, y, width, height }); };
  watch('rect', box);
  watch('roundedRect', box);
  watch('fill', (_doc, args) => { const last = boxes.at(-1); if (last) last.color ??= args[0]; });
  await renderPdf(buildExport(from, exportOptionsSchema.parse(query), 'pdf', new Date('2026-12-25T02:40:00Z')));
  return { words, boxes, on: (index: number) => words.filter((word) => word.page === index) };
}
const PAGE = { width: 841.89, height: 595.28, side: 32 };
const LEFT = PAGE.side;
const RIGHT = PAGE.width - PAGE.side;
const hit = (a: Box, b: Box) => a.page === b.page && a.x < b.x + b.width - 0.1 && b.x < a.x + a.width - 0.1 && a.y < b.y + b.height - 0.1 && b.y < a.y + a.height - 0.1;
const busy = () => {
  const from = sampleSource(Array.from({ length: 45 }, (_, index) => Array.from({ length: 20 }, (_, at) => (['present', 'late', 'absent', 'leave', 'pending'] as const)[(index + at) % 5])));
  from.report.students[0].fullName = 'ชื่อยาวมาก'.repeat(20);
  from.report.course.name = 'ชื่อวิชายาวมาก'.repeat(20);
  return from;
};

describe('หน้าตาของไฟล์ PDF', () => {
  it('ตัวหนังสือทุกตัวอยู่ในหน้า ไม่เลยขอบ และไม่ทับกัน แม้ชื่อยาวและข้อมูลเยอะ', async () => {
    const { words } = await drawn({ parts: 'summary,students,sessions,grid,log', extra: 'out,late,seen,source,reason' }, busy());
    expect(new Set(words.map((word) => word.page)).size).toBeGreaterThan(20);
    const outside = words.filter((word) => word.x < LEFT - 0.1 || word.x + word.width > RIGHT + 0.1 || word.y < 0 || word.y + word.height > PAGE.height);
    expect(outside).toEqual([]);
    const shown = words.filter((word) => word.text);
    const clashes = shown.flatMap((a, index) => shown.slice(index + 1).filter((b) => hit(a, b)).map((b) => `${a.text} ทับ ${b.text}`));
    expect(clashes).toEqual([]);
  });

  it('หน้าแรกมีชื่อรายงานตัวใหญ่ หน้าถัดไปมีแค่ชื่อวิชา ทุกหน้าบอกเลขหน้าชิดขวา', async () => {
    const { on, words } = await drawn({ parts: 'summary,students' }, busy());
    expect(on(0)[0]).toMatchObject({ text: 'รายงานการเข้าเรียน', x: LEFT, height: 17 });
    expect(on(0)[1].x + on(0)[1].width).toBeCloseTo(RIGHT);
    expect(on(1).map((word) => word.text)).not.toContain('รายงานการเข้าเรียน');
    expect(on(1)[0]).toMatchObject({ x: LEFT });
    const numbers = words.filter((word) => /^หน้า \d+ \/ \d+$/.test(word.text));
    expect(numbers.map((word) => word.text)).toEqual(['หน้า 1 / 4', 'หน้า 2 / 4', 'หน้า 3 / 4', 'หน้า 4 / 4']);
    for (const word of numbers) expect(word.x + word.width).toBeCloseTo(RIGHT);
  });

  it('ค่าในตารางอยู่ใต้หัวคอลัมน์ของตัวเอง ห่างกันเท่ากันทุกแถว', async () => {
    const from = sampleSource([['present', 'late'], ['absent', 'leave'], ['present', 'present']]);
    const { on, boxes } = await drawn({ parts: 'students' }, from);
    const at = (text: string) => on(0).find((word) => word.text === text)!;
    const edge = (word: Word) => word.x + word.width;
    expect(at('66000001').x).toBeCloseTo(at('รหัสนักศึกษา').x);
    const rows = ['66000001', '66000002', '66000003'].map((code) => at(code).y);
    expect(rows[1] - rows[0]).toBeCloseTo(rows[2] - rows[1]);
    expect(rows[0] - at('รหัสนักศึกษา').y).toBeCloseTo(rows[1] - rows[0]);
    // ตัวเลขชิดขวาตรงกับหัว
    const rates = on(0).filter((word) => /^\d+(\.\d)?%$/.test(word.text));
    for (const rate of rates) expect(edge(rate)).toBeCloseTo(edge(at('อัตรา')));
    // แถบใต้อัตรายาวตามค่า เริ่มที่ซ้ายของช่องเดียวกัน
    const bars = boxes.filter((box) => box.height === 1.5);
    const full = bars.find((_, index) => rates[index]?.text === '100%')!;
    expect(bars).toHaveLength(3);
    for (const [index, bar] of bars.entries()) {
      expect(bar.x).toBeCloseTo(full.x);
      expect(bar.width / full.width).toBeCloseTo(parseFloat(rates[index].text) / 100, 2);
      expect(bar.y).toBeGreaterThan(rates[index].y + 8);
      expect(bar.y).toBeLessThan(rates[index].y + 19);
    }
  });

  it('ตารางเช็กชื่อระบายสีเฉพาะช่องที่มีผล กรอบสีครอบตัวหนังสือ แถวรวมอยู่ท้ายสุด', async () => {
    const { on, boxes } = await drawn({ parts: 'grid' }, sampleSource([['absent', 'late', 'unrecorded']]));
    const marks = boxes.filter((box) => box.height === 14);
    const tones = new Set(Object.values(TONES).map((tone) => tone.fill).filter(Boolean));
    expect(marks).toHaveLength(2);
    for (const mark of marks) {
      expect(tones).toContain(mark.color);
      const inside = on(0).filter((word) => word.text && word.x >= mark.x && word.x + word.width <= mark.x + mark.width && word.y >= mark.y && word.y + word.height <= mark.y + mark.height);
      expect(inside).toHaveLength(1);
    }
    const foot = boxes.find((box) => box.color === COLOR.foot)!;
    const inFoot = on(0).filter((word) => word.y >= foot.y && word.y < foot.y + foot.height).map((word) => word.text);
    expect(foot.height).toBe(38);
    expect(inFoot).toEqual(expect.arrayContaining(['นักศึกษาที่มา (คน)', 'อัตราของวัน']));
    expect(on(0).find((word) => word.text === '66000001')!.y).toBeLessThan(foot.y);
  });

  it('ไม่มีข้อมูลบอกว่าไม่มีรายการ มีข้อมูลไม่ขึ้นข้อความนี้', async () => {
    const said = async (query: object) => (await drawn({ parts: 'students', ...query }, sampleSource([['present']]))).words.map((word) => word.text);
    expect(await said({ minAbsent: '9' })).toContain('ไม่มีรายการ');
    vi.restoreAllMocks();
    expect(await said({})).not.toContain('ไม่มีรายการ');
  });

  it('แถบสัดส่วนในหน้าสรุปเต็มความกว้างพอดี แต่ละสียาวตามจำนวน', async () => {
    const { boxes, on } = await drawn({ parts: 'summary' }, sampleSource([['present', 'present', 'late', 'absent']]));
    const stack = boxes.filter((box) => box.height === 9);
    expect(stack.map((box) => box.color)).toEqual(STACK.filter(([key]) => ['present', 'late', 'absent'].includes(key)).map(([, color]) => color));
    expect(stack[0].x).toBe(LEFT);
    expect(stack.at(-1)!.x + stack.at(-1)!.width).toBeCloseTo(RIGHT);
    for (let index = 1; index < stack.length; index += 1) expect(stack[index].x - (stack[index - 1].x + stack[index - 1].width)).toBeCloseTo(2);
    const [present, late, absent] = STACK.map(([key]) => key).filter((key) => ['present', 'late', 'absent'].includes(key)).map((key) => stack[['present', 'late', 'absent'].indexOf(key)].width);
    expect([present / late, absent / late]).toEqual([expect.closeTo(2), expect.closeTo(1)]);
    // ตัวเลขใหญ่อยู่เหนือคำอธิบายของตัวเอง ชิดซ้ายตรงกัน
    const big = on(0).filter((word) => word.height === 18 || word.height === 27);
    expect(big.length).toBeGreaterThan(2);
    for (const word of big) expect(on(0).some((label) => label.height === 9 && Math.abs(label.x - word.x) < 0.01 && label.y > word.y + word.height - 1 && label.y < word.y + 40)).toBe(true);
  });
});
