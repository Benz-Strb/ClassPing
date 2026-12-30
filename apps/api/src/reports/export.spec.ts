import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { sampleSource } from '../../test/export-sample.js';
import { renderCsv } from './export-csv.js';
import { exportOptionsSchema, type ExportFormat } from './export-options.js';
import { renderPdf } from './export-pdf.js';
import { toPreview } from './export-preview.js';
import { buildExport, cellText, paginate, PART_NAMES, type ExportSource } from './export-tables.js';
import { renderXlsx } from './export-xlsx.js';

const now = new Date('2026-12-25T02:40:00Z');
// คนที่ 1: มา สาย ขาด ลา · คนที่ 2: มา มา มา มา · คนที่ 3: ขาด ขาด รอตรวจ ไม่มีผล
const source = () =>
  sampleSource([
    ['present', 'late', 'absent', 'leave'],
    ['present', 'present', 'present', 'present'],
    ['absent', 'absent', 'pending', 'unrecorded'],
  ]);
const build = (query: Record<string, unknown> = {}, format: ExportFormat = 'xlsx', from: ExportSource = source()) =>
  buildExport(from, exportOptionsSchema.parse(query), format, now);
const table = (part: string, query: Record<string, unknown> = {}, from?: ExportSource) =>
  build({ ...query, parts: part }, 'xlsx', from).tables[0];
const text = (rows: Parameters<typeof cellText>[0][][]) => rows.map((row) => row.map(cellText));
const codes = (query: Record<string, unknown>) => table('students', query).rows.map((row) => row[1].v);
const dates = (query: Record<string, unknown>) => table('sessions', query).rows.map((row) => row[1].v);

describe('ตารางเช็กชื่อ', () => {
  it('ด้านขวาบอกจำนวนครั้งที่เข้าก่อนอัตรา ลาไม่นับเป็นเข้าแต่นับในอัตรา', () => {
    const grid = table('grid');
    expect(grid.columns.slice(-2).map((column) => column.label)).toEqual(['เข้า (ครั้ง)', 'อัตรา']);
    expect(text(grid.rows).map((row) => row.slice(-2))).toEqual([
      ['2/4', '75%'],
      ['4/4', '100%'],
      ['0/2', '0%'],
    ]);
  });

  it('สองแถวล่างคือจำนวนนักศึกษาที่มาและอัตราของแต่ละวัน', () => {
    const [came, rate] = text(table('grid').foot);
    expect(came).toEqual(['นักศึกษาที่มา (คน)', '', '2', '2', '1', '1', '6/10', '']);
    expect(rate).toEqual(['อัตราของวัน', '', '66.7%', '66.7%', '50%', '100%', '', '70%']);
  });

  it('คาบที่ไม่มีผลเลยแสดง - ไม่ใช่ 0', () => {
    const [came, rate] = text(table('grid', {}, sampleSource([['present', 'unrecorded'], ['late', 'pending']])).foot);
    expect(came.slice(2, 4)).toEqual(['2', '-']);
    expect(rate.slice(2, 4)).toEqual(['100%', '-']);
  });

  it('PDF แบ่งครั้งละ 14 คาบ สรุปของแต่ละคนอยู่ชุดสุดท้าย และแถวรายวันอยู่ท้ายทุกชุด', () => {
    const marks = Array.from({ length: 30 }, () => Array.from({ length: 16 }, () => 'present' as const));
    const pages = paginate(build({ parts: 'grid' }, 'pdf', sampleSource(marks)));
    expect(pages).toHaveLength(4);
    const shape = pages.map((page) => ('columns' in page ? [page.columns.length, page.rows.length, page.foot.length] : []));
    expect(shape).toEqual([[16, 21, 0], [16, 9, 2], [6, 21, 0], [6, 9, 2]]);
  });
});

describe('ตัวกรองของไฟล์', () => {
  it.each([
    [{ students: '66000001,66000003' }, ['66000001', '66000003']],
    [{ studentCode: '66000002' }, ['66000002']],
    [{ rateBelow: '80' }, ['66000001', '66000003']],
    // คนที่อัตรา 75% พอดีไม่ใช่ต่ำกว่า 75%
    [{ rateBelow: '75' }, ['66000003']],
    [{ rateFrom: '75' }, ['66000001', '66000002']],
    [{ minAbsent: '2' }, ['66000003']],
    [{ minLate: '1' }, ['66000001']],
    [{ sort: 'rate' }, ['66000003', '66000001', '66000002']],
  ])('นักศึกษา %j', (query, expected) => {
    expect(codes(query)).toEqual(expected);
  });

  it.each([
    [{ kind: 'exam' }, ['2026-09-08']],
    [{ startDate: '2026-09-08', endDate: '2026-09-15' }, ['2026-09-08', '2026-09-15']],
    [{ days: '1' }, []],
    [{ days: '2,3' }, ['2026-09-01', '2026-09-08', '2026-09-15', '2026-09-22']],
    [{ rooms: 'ห้อง 2, อาคาร 5' }, ['2026-09-08', '2026-09-22']],
    [{ rooms: ['ห้อง 1', 'ห้อง 2, อาคาร 5'], kind: 'class' }, ['2026-09-01', '2026-09-15', '2026-09-22']],
    [{ sessions: '00000000-0000-4000-8000-000000000003' }, ['2026-09-15']],
  ])('คาบ %j', (query, expected) => {
    expect(dates(query)).toEqual(expected);
  });

  it('จำนวนและอัตราคิดใหม่เฉพาะคาบที่เลือก', () => {
    const [first] = text(table('students', { kind: 'exam' }).rows);
    expect(first.slice(3)).toEqual(['0', '1', '0', '0', '0', '1/1', '100%']);
  });

  it('เวลานอกห้องคิดรวมก่อนปัด และใช้กรองได้', () => {
    const from = source();
    from.report.students[1].sessions[0].outOfRoomSeconds = 90;
    from.report.students[1].sessions[1].outOfRoomSeconds = 90;
    const rows = table('students', { minOut: '3', extra: 'out' }, from).rows;
    expect(rows.map((row) => [row[1].v, row.at(-1)!.v])).toEqual([['66000002', 3]]);
  });

  it('คาบที่ยังไม่เริ่มไม่อยู่ในไฟล์', () => {
    const doc = buildExport(source(), exportOptionsSchema.parse({}), 'xlsx', new Date('2026-09-10T00:00:00Z'));
    expect(doc.sessions).toBe(2);
  });

  it('ผลและที่มาใช้กับตารางรายครั้งเท่านั้น', () => {
    const from = source();
    const at = (session: number, student: number) => `${from.report.sessions[session].sessionId}|${from.report.students[student].studentCode}`;
    from.edited.add(at(0, 0)).add(at(3, 0)).add(at(3, 1));
    from.leaveReasons.set(at(3, 0), 'ป่วย');
    const log = (query: Record<string, unknown>) => text(table('log', { extra: 'source', ...query }, from).rows).map((row) => [row[0], row[2], row[4], row[5]]);

    expect(log({ results: 'leave,late' })).toEqual([
      ['8 ก.ย. 2569', '66000001', 'สาย', 'กล้อง'],
      ['22 ก.ย. 2569', '66000001', 'ลา', 'ใบลา'],
    ]);
    expect(log({ source: 'teacher' })).toEqual([
      ['1 ก.ย. 2569', '66000001', 'มา', 'อาจารย์แก้'],
      ['22 ก.ย. 2569', '66000002', 'มา', 'อาจารย์แก้'],
    ]);
    expect(table('students', { results: 'leave' }, from).rows).toHaveLength(3);
  });

  it('เหตุผลการลาอยู่ในไฟล์เมื่อเลือกเท่านั้น', () => {
    const from = source();
    from.leaveReasons.set(`${from.report.sessions[3].sessionId}|66000001`, 'เรื่องส่วนตัว');
    expect(JSON.stringify(build({ extra: 'out,late,seen,source' }, 'xlsx', from))).not.toContain('เรื่องส่วนตัว');
    expect(JSON.stringify(build({ extra: 'reason' }, 'xlsx', from))).toContain('เรื่องส่วนตัว');
  });

  it('บอกตัวกรองที่ใช้ไว้ในหน้าสรุป', () => {
    const { info } = build({ rateBelow: '80', minAbsent: '1', days: '0,2', startDate: '2026-09-01', kind: 'class', rooms: ['ห้อง 1', 'ห้อง 2, อาคาร 5'] }).summary;
    expect(info).toEqual(expect.arrayContaining([
      ['อัตรา', 'ต่ำกว่า 80%'],
      ['ขาด', 'ตั้งแต่ 1 ครั้ง'],
      ['ช่วงวันที่', 'ตั้งแต่ 1 ก.ย. 2569'],
      ['วันที่สอน', 'อังคาร, อาทิตย์'],
      ['ประเภท', 'คาบเรียน'],
      ['ห้อง', 'ห้อง 1, ห้อง 2, อาคาร 5'],
    ]));
    expect(build().summary.info).toContainEqual(['ตัวกรอง', 'ไม่ได้กรอง']);
  });

  it.each([{ days: '7' }, { results: 'xx' }, { rateBelow: '101' }, { minAbsent: '-1' }, { parts: 'all' }, { sessions: 'x' }])(
    'ไม่รับค่าที่ผิด %j',
    (query) => expect(exportOptionsSchema.safeParse(query).success).toBe(false),
  );
});

describe('สิทธิ์สอบในไฟล์', () => {
  // คาบที่สองเป็นคาบสอบ ขาดหรือลาคาบเรียน: คนที่ 1 สองครั้ง คนที่ 2 ไม่เคย คนที่ 3 หนึ่งครั้ง
  const marks = [
    ['present', 'late', 'absent', 'leave'],
    ['present', 'present', 'present', 'present'],
    ['absent', 'absent', 'pending', 'unrecorded'],
  ] as const;
  const limited = (maxMissed: number | null) => sampleSource(marks.map((row) => [...row]), { maxMissed });
  const rights = (query: Record<string, unknown>, maxMissed = 1) => text(table('students', query, limited(maxMissed)).rows).map((row) => row.slice(-2));

  it('วิชาที่ตั้งไว้มีจำนวนครั้งและสิทธิ์สอบต่อท้าย ครบพอดียังมีสิทธิ์', () => {
    expect(table('students', {}, limited(1)).columns.slice(-2).map((column) => column.label)).toEqual(['ขาด+ลา (ครั้ง)', 'สิทธิ์สอบ']);
    expect(rights({})).toEqual([['2', 'หมดสิทธิ์'], ['0', 'มีสิทธิ์'], ['1', 'มีสิทธิ์']]);
    expect(rights({}, 0)).toEqual([['2', 'หมดสิทธิ์'], ['0', 'มีสิทธิ์'], ['1', 'หมดสิทธิ์']]);
  });

  it('เลือกช่วงวันหรือคาบไหน สิทธิ์สอบยังคิดจากทั้งวิชา', () => {
    expect(rights({ endDate: '2026-09-01' })[0]).toEqual(['2', 'หมดสิทธิ์']);
  });

  it('หน้าสรุปบอกเกณฑ์และจำนวนคนที่หมดสิทธิ์', () => {
    const { info, rules } = build({}, 'xlsx', limited(1)).summary;
    expect(rules).toContainEqual(['สิทธิ์สอบ', 'ขาดและลารวมกันไม่เกิน 1 ครั้ง ไม่นับคาบสอบ']);
    expect(info).toContainEqual(['หมดสิทธิ์สอบ', '1 คน']);
  });

  it('วิชาที่ไม่จำกัดไม่มีเรื่องสิทธิ์สอบในไฟล์', () => {
    expect(JSON.stringify(build({}, 'xlsx', limited(null)))).not.toMatch(/สิทธิ์|ขาด\+ลา/);
  });

  it('CSV หัวกับข้อมูลจำนวนช่องเท่ากัน', () => {
    const [head, first] = renderCsv(build({}, 'csv', limited(1))).split('\r\n');
    expect(head).toMatch(/,ขาด\+ลา \(ครั้ง\),สิทธิ์สอบ$/);
    expect(first).toMatch(/,2,หมดสิทธิ์$/);
    expect(first.split(',')).toHaveLength(head.split(',').length);
  });
});

describe('CSV', () => {
  const csv = (query: Record<string, unknown>, from?: ExportSource) => renderCsv(build(query, 'csv', from));
  const lines = (query: Record<string, unknown>, from?: ExportSource) => csv(query, from).replace('\uFEFF', '').split('\r\n');

  it('มีตารางเดียว หัวอยู่แถวแรก ขึ้นต้นด้วย BOM', () => {
    expect(csv({})).toMatch(/^\uFEFFลำดับ,รหัสนักศึกษา,/);
    expect(lines({})).toHaveLength(4);
    expect(lines({})[1]).toBe('1,66000001,นักศึกษา ก,1,1,1,1,0,2,4,75');
  });

  it('จำนวนครั้งแยกสองช่อง จะได้ไม่กลายเป็นวันที่ใน Excel', () => {
    const [head, first] = lines({ parts: 'grid' });
    expect(head).toContain('เข้า (ครั้ง),ครั้งที่มีผล,อัตรา (%)');
    expect(first).toBe('66000001,นักศึกษา ก,มา,สาย,ขาด,ลา,2,4,75');
    for (const line of lines({ parts: 'grid' })) expect(line.split(',')).toHaveLength(9);
  });

  it('หัวคอลัมน์ของแต่ละคาบมีวันและเวลา คาบวันเดียวกันไม่ซ้ำกัน', () => {
    expect(lines({ parts: 'grid' })[0]).toContain('2026-09-01 09:00,2026-09-08 09:00 สอบ');
  });

  it.each([
    ['=HYPERLINK("x")', `"'=HYPERLINK(""x"")"`],
    ['-1+1', "'-1+1"],
    ['\n=1+1', `"'\n=1+1"`],
    ['@cmd', "'@cmd"],
  ])('กันสูตรในชื่อ %j', (name, expected) => {
    const from = source();
    from.report.students[0].fullName = name;
    expect(csv({}, from)).toContain(`66000001,${expected},`);
  });

  it('ไม่มีชื่อและยังไม่มีผลแสดง -', () => {
    const from = sampleSource([['pending']]);
    from.report.students[0].fullName = null;
    expect(lines({}, from)[1]).toBe('1,66000001,-,0,0,0,0,1,-,-,-');
  });
});

describe('Excel', () => {
  const open = async (query: Record<string, unknown> = {}, from?: ExportSource) => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await renderXlsx(build(query, 'xlsx', from))) as unknown as ArrayBuffer);
    return book;
  };

  it('แยกแผ่นตามที่เลือก', async () => {
    expect((await open()).worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'รายคน', 'รายคาบ', 'ตารางเช็กชื่อ', 'รายครั้ง']);
    expect((await open({ parts: 'log,summary' })).worksheets.map((sheet) => sheet.name)).toEqual(['สรุป', 'รายครั้ง']);
  });

  it('หมายเหตุอยู่ใต้ตาราง เฉพาะตารางที่มี', async () => {
    const { tables } = build();
    const book = await open();
    expect(tables.filter((table) => table.note)).not.toEqual([]);
    for (const table of tables) {
      const sheet = book.getWorksheet(PART_NAMES[table.part])!;
      expect(sheet.getCell(table.rows.length + table.foot.length + 3, 1).value).toBe(table.note ?? null);
    }
  });

  it('ตัวเลขและวันที่เป็นค่าจริง คำนวณและเรียงต่อได้', async () => {
    const book = await open();
    const grid = book.getWorksheet('ตารางเช็กชื่อ')!;
    expect(grid.getCell('G2').value).toBe(2);
    expect(grid.getCell('G2').numFmt).toBe('0"/4"');
    expect(grid.getCell('H2').value).toBe(0.75);
    expect(grid.getCell('C5').value).toBe(2);
    expect(grid.getCell('C2').fill).toMatchObject({ fgColor: { argb: 'FFE6F0F9' } });
    expect(book.getWorksheet('รายคาบ')!.getCell('B2').value).toEqual(new Date('2026-09-01T00:00:00Z'));
  });

  it('ชื่อที่หน้าตาเป็นสูตรเก็บเป็นข้อความ', async () => {
    const from = source();
    from.report.students[0].fullName = '=1+1';
    expect((await open({ parts: 'students' }, from)).worksheets[0].getCell('C2').value).toBe('=1+1');
  });

  it('ไม่มีข้อมูลก็ยังเปิดได้', async () => {
    expect((await open({ minAbsent: '99' })).worksheets).toHaveLength(5);
  });
});

describe('PDF', () => {
  const pdf = async (query: Record<string, unknown> = {}, from?: ExportSource) => (await renderPdf(build(query, 'pdf', from))).toString('latin1');
  const pages = (content: string) => content.match(/\/Type \/Page\b/g)?.length ?? 0;

  it('ฝังฟอนต์ไทยและไม่ใช้ฟอนต์สำรอง', async () => {
    const content = await pdf();
    expect(content.startsWith('%PDF-')).toBe(true);
    expect(content).toMatch(/\/FontFile\d?\b/);
    expect(content).not.toContain('/BaseFont /Helvetica');
  });

  it('จำนวนหน้าในไฟล์ตรงกับตัวอย่าง', async () => {
    const from = sampleSource(Array.from({ length: 50 }, () => Array.from({ length: 30 }, () => 'late' as const)));
    const query = { parts: 'summary,students,sessions,grid,log' };
    const doc = build(query, 'pdf', from);
    expect(pages(await pdf(query, from))).toBe(toPreview(doc, 'pdf').pageCount);
  });

  it('ไม่มีข้อมูลหรือชื่อยาวมากก็สร้างได้', async () => {
    const from = source();
    from.report.students[0].fullName = 'ชื่อยาวมาก'.repeat(40);
    from.report.course.name = 'วิชายาวมาก'.repeat(40);
    expect(pages(await pdf({}, from))).toBe(3);
    expect(pages(await pdf({ days: '1' }, from))).toBe(3);
  });
});

describe('ตัวอย่างบนเว็บ', () => {
  it('ข้อความตรงกับตารางในไฟล์ และบอกจำนวนแถวจริงเมื่อย่อ', () => {
    const from = sampleSource(Array.from({ length: 30 }, () => Array.from({ length: 10 }, () => 'present' as const)));
    const doc = build({}, 'xlsx', from);
    const preview = toPreview(doc, 'xlsx');
    const log = preview.tables.find((item) => item.part === 'log')!;
    expect([log.rows.length, log.total]).toEqual([250, 300]);
    const grid = preview.tables.find((item) => item.part === 'grid')!;
    expect(grid.rows[0].map((cell) => (typeof cell === 'string' ? cell : cell[0]))).toEqual(text(doc.tables[2].rows)[0]);
  });

  it('ตัวอย่าง CSV มีช่องเท่ากับไฟล์', () => {
    const doc = build({ parts: 'grid' }, 'csv');
    const [preview] = toPreview(doc, 'csv').tables;
    const file = renderCsv(doc).replace('\uFEFF', '').split('\r\n').map((line) => line.split(','));
    expect([preview.columns.map((column) => column.label), ...preview.rows, ...preview.foot]).toEqual(file);
  });
});

describe('บอกตัวกรองในไฟล์ครบทุกแบบ', () => {
  it.each([
    [{ minOut: '10' }, ['นอกห้อง', 'ตั้งแต่ 10 นาที']],
    [{ minLate: '2' }, ['สาย', 'ตั้งแต่ 2 ครั้ง']],
    [{ rateFrom: '75' }, ['อัตรา', 'ตั้งแต่ 75%']],
    [{ endDate: '2026-09-15' }, ['ช่วงวันที่', 'ถึง 15 ก.ย. 2569']],
    [{ startDate: '2026-09-01', endDate: '2026-09-15' }, ['ช่วงวันที่', '1 ก.ย. 2569 – 15 ก.ย. 2569']],
    [{ startDate: '2026-09-08', endDate: '2026-09-08' }, ['ช่วงวันที่', '8 ก.ย. 2569']],
  ])('%j', (query, line) => {
    expect(build(query).summary.info).toContainEqual(line);
  });

  it('หน้าสรุปเรียงคนที่เข้าเรียนน้อยสุดก่อน อัตราเท่ากันเรียงตามรหัส คนที่ยังไม่มีผลไม่อยู่', () => {
    const from = sampleSource([
      ['present', 'present'], ['present', 'absent'], ['absent', 'absent'], ['late', 'absent'], ['pending', 'unrecorded'],
    ]);
    expect(build({}, 'xlsx', from).summary.lowest.map(({ code, rate, absent }) => [code, rate, absent])).toEqual([
      ['66000003', '0%', 2], ['66000002', '50%', 1], ['66000004', '50%', 1], ['66000001', '100%', 0],
    ]);
  });

  it('ตารางรายครั้งบอกเวลาที่กล้องเห็นครั้งแรกตามเวลาไทย คนที่ไม่มาไม่มีเวลา', () => {
    const rows = text(table('log', { extra: 'seen', students: '66000001' }).rows);
    expect(rows.map((row) => row.at(-1))).toEqual(['09:03', '09:20', '-', '-']);
  });

  it('ไฟล์บอกวันเวลาไทยที่ส่งออก และแต่ละหน้าบอกว่าเป็นหน้าที่เท่าไรของตาราง', () => {
    expect(build().exportedAt).toBe('25 ธ.ค. 2569 09:40');
    const from = sampleSource(Array.from({ length: 30 }, () => ['present' as const]));
    expect(paginate(build({ parts: 'students' }, 'pdf', from)).map((page) => page.title.slice(-5))).toEqual(['(1/2)', '(2/2)']);
    expect(paginate(build({ parts: 'students' }, 'pdf')).map((page) => page.title)).toEqual([PART_NAMES.students]);
  });

  it('Excel ตรึงชื่อนักศึกษาไว้ตอนเลื่อนไปทางขวา เฉพาะตารางที่กว้าง', async () => {
    const book = new ExcelJS.Workbook();
    await book.xlsx.load((await renderXlsx(build())) as unknown as ArrayBuffer);
    const pinned = (name: string) => (book.getWorksheet(name)!.views[0] as { xSplit?: number }).xSplit ?? 0;
    expect([pinned('ตารางเช็กชื่อ'), pinned('รายคน'), pinned('รายคาบ'), pinned('รายครั้ง')]).toEqual([2, 3, 0, 0]);
  });
});
