import { checkCard, readStudyInfo, type CardLine } from './card-check.js';

// ข้อความที่ OCR อ่านได้จากบัตรจริงตอนวัด (ตัดชื่อภาษาไทยที่อ่านเพี้ยนออกบางส่วน)
const CARD: CardLine[] = [
  { text: 'DPU', score: 1 },
  { text: '66112106', score: 0.9999 },
  { text: 'DHURAKIJ PUNDIT', score: 0.999 },
  { text: 'rucn', score: 0.591 },
  { text: 'Ušryrynas rvnuna 1/2569', score: 0.769 },
  { text: 'System Generate Date : 23-10-2569', score: 0.978 },
  { text: 'OFFICIAL STUDENT VIRTUAL ID', score: 0.998 },
  { text: '5uənas : 27-05-2566', score: 0.904 },
];

const expect106 = { studentCode: '66112106', today: new Date('2026-10-23T03:00:00Z') };

const replace = (from: string, to: CardLine) => CARD.map((l) => (l.text === from ? to : l));
const without = (text: string) => CARD.filter((l) => l.text !== text);

describe('checkCard', () => {
  it('บัตรของเจ้าของบัญชี ออกวันนี้ ผ่าน', () => {
    expect(checkCard(CARD, expect106)).toEqual({ ok: true });
  });

  it('ไม่ใช่บัตรนักศึกษาออนไลน์ อ่านไม่ออก', () => {
    expect(checkCard(without('OFFICIAL STUDENT VIRTUAL ID'), expect106)).toMatchObject({
      ok: false,
      code: 'CARD_UNREADABLE',
    });
  });

  // OCR อาจตัดบรรทัดตรงช่องว่างก่อน ID
  it('OCR ตัด OFFICIAL STUDENT VIRTUAL ID เป็นหลายบรรทัดติดกัน ยังผ่าน', () => {
    const card = CARD.flatMap((l) =>
      l.text === 'OFFICIAL STUDENT VIRTUAL ID'
        ? [
            { text: 'OFFICIAL', score: 0.957 },
            { text: 'STUDENT VIRTUAL', score: 0.99 },
            { text: 'ID', score: 0.997 },
          ]
        : [l],
    );
    expect(checkCard(card, expect106)).toEqual({ ok: true });
  });

  it('ชิ้นส่วนของ marker ที่ OCR ไม่มั่นใจ ไม่นับ', () => {
    const card = CARD.flatMap((l) =>
      l.text === 'OFFICIAL STUDENT VIRTUAL ID'
        ? [
            { text: 'OFFICIAL STUDENT VIRTUAL', score: 0.994 },
            { text: 'ID', score: 0.5 },
          ]
        : [l],
    );
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_UNREADABLE' });
  });

  it('รหัสบนบัตรเป็นของคนอื่น', () => {
    const card = replace('66112106', { text: '66112126', score: 0.9999 });
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_NOT_YOURS' });
  });

  it('OCR อ่านรหัสผิดหลักเดียวก็ไม่ผ่าน', () => {
    const card = replace('66112106', { text: '66112186', score: 0.95 });
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_NOT_YOURS' });
  });

  it('มีรหัสสองชุดในภาพ ไม่ผ่านแม้ชุดหนึ่งตรง', () => {
    const card = [...CARD, { text: '66112126', score: 1 }];
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_NOT_YOURS' });
  });

  it('ไม่เจอรหัสเลย อ่านไม่ออก', () => {
    expect(checkCard(without('66112106'), expect106)).toMatchObject({
      ok: false,
      code: 'CARD_UNREADABLE',
    });
  });

  it('บรรทัดที่ OCR ไม่มั่นใจไม่เอามาอ่านรหัส', () => {
    const card = replace('66112106', { text: '66112106', score: 0.6 });
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_UNREADABLE' });
  });

  it('ภาพบัตรของเมื่อวาน ไม่ผ่าน', () => {
    const card = replace('System Generate Date : 23-10-2569', {
      text: 'System Generate Date : 22-10-2569',
      score: 0.98,
    });
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_NOT_TODAY' });
  });

  it('ไม่มีวันที่สร้างบัตร อ่านไม่ออก', () => {
    expect(checkCard(without('System Generate Date : 23-10-2569'), expect106)).toMatchObject({
      ok: false,
      code: 'CARD_UNREADABLE',
    });
  });

  it('นับวันตามเวลาไทย ตีครึ่งวันที่ 24 ใช้บัตรวันที่ 24', () => {
    const card = replace('System Generate Date : 23-10-2569', {
      text: 'System Generate Date : 24-10-2569',
      score: 0.98,
    });
    const today = new Date('2026-10-23T17:30:00Z');
    expect(checkCard(card, { ...expect106, today })).toEqual({ ok: true });
  });

  it('วันที่บนบัตรไม่ถูกนับเป็นรหัส แม้ OCR อ่านขีดหาย', () => {
    const card = replace('System Generate Date : 23-10-2569', {
      text: 'System Generate Date : 23102569',
      score: 0.98,
    });
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_UNREADABLE' });
  });

  it('วันออกบัตรที่ OCR อ่านขีดหาย ไม่ถูกนับเป็นรหัสคนอื่น', () => {
    const card = replace('5uənas : 27-05-2566', { text: '5uənas : 27052566', score: 0.95 });
    expect(checkCard(card, expect106)).toEqual({ ok: true });
    // เลขอื่นที่อยู่บรรทัดเดียวกับวันที่ก็ไม่ใช่รหัส
    const serial = replace('5uənas : 27-05-2566', { text: '5uənas : 27-05-2566 99110001', score: 0.95 });
    expect(checkCard(serial, expect106)).toEqual({ ok: true });
  });

  it('วันที่ไม่มีขีดแยกอยู่คนละบรรทัด ไม่ถูกนับเป็นรหัส', () => {
    const card = [...CARD, { text: '23102569', score: 0.99 }];
    expect(checkCard(card, expect106)).toEqual({ ok: true });
  });

  it('บรรทัดวันที่สร้างบัตรถูกอ่านขึ้นมาก่อนบรรทัดอื่น ก็ยังอ่านได้', () => {
    const line = CARD.find((l) => l.text.startsWith('System Generate'))!;
    const cards = [line, ...CARD.filter((l) => l !== line)];
    expect(checkCard(cards, expect106)).toEqual({ ok: true });
    expect(checkCard(cards, { ...expect106, today: new Date('2026-10-24T03:00:00Z') })).toMatchObject({ ok: false });
  });

  it('OCR แยกวันที่ออกจากบรรทัด Generate ยังอ่านได้', () => {
    const card = CARD.flatMap((l) =>
      l.text.startsWith('System Generate')
        ? [
            { text: 'System Generate Date :', score: 0.98 },
            { text: '23-10-2569', score: 0.98 },
          ]
        : [l],
    );
    expect(checkCard(card, expect106)).toEqual({ ok: true });
  });
});

describe('checkCard กับ Typhoon', () => {
  // Typhoon ไม่ส่งความมั่นใจ และอาจคืนส่วนของบัตรเป็นตาราง HTML หรือ markdown
  const TYPHOON: CardLine[] = [
    { text: 'DHURAKIJ PUNDIT UNIVERSITY', score: null },
    { text: '<table><tr><td>รหัสนักศึกษา</td><td>66112106</td></tr></table>', score: null },
    { text: '| System Generate Date : | 23-10-2569 |', score: null },
    { text: 'OFFICIAL STUDENT VIRTUAL ID', score: null },
  ];

  it('บรรทัดไม่มีคะแนนใช้ได้ทุกบรรทัด และเอาแท็กตารางออกก่อนอ่าน', () => {
    expect(checkCard(TYPHOON, expect106)).toEqual({ ok: true });
  });

  it('รหัสคนอื่นในตารางยังจับได้', () => {
    const card = TYPHOON.map((l) => ({ ...l, text: l.text.replace('66112106', '66112126') }));
    expect(checkCard(card, expect106)).toMatchObject({ ok: false, code: 'CARD_NOT_YOURS' });
  });

  it('วันที่ที่ใช้ขีดยาวยังอ่านได้', () => {
    const card = TYPHOON.map((l) => ({ ...l, text: l.text.replace('23-10-2569', '23–10–2569') }));
    expect(checkCard(card, expect106)).toEqual({ ok: true });
  });

  it('อ่านคณะและสาขาในเซลล์ตารางได้', () => {
    expect(
      readStudyInfo([
        { text: '<td>วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี</td>', score: null },
        { text: '| สาขาวิชาวิศวกรรมคอมพิวเตอร์ |', score: null },
      ]),
    ).toMatchObject({
      faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
      major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
    });
  });
});

describe('readStudyInfo', () => {
  it('อ่านคณะและสาขาจากบรรทัดบนบัตร', () => {
    expect(
      readStudyInfo([
        ...CARD,
        { text: ' วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี ', score: 0.99 },
        { text: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์', score: 1 },
      ]),
    ).toMatchObject({
      faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
      major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
    });
  });

  it('บัตรที่ขึ้นต้นด้วยคณะหรือสถาบันก็อ่านได้', () => {
    expect(readStudyInfo([{ text: 'คณะบริหารธุรกิจ', score: 0.95 }]).faculty).toBe('คณะบริหารธุรกิจ');
    expect(readStudyInfo([{ text: 'สถาบันการเรียนรู้', score: 0.95 }]).faculty).toBe(
      'สถาบันการเรียนรู้',
    );
  });

  it('บรรทัดที่ OCR ไม่มั่นใจหรืออ่านไม่เจอ เก็บเป็นค่าว่าง', () => {
    expect(
      readStudyInfo([
        { text: 'วิทยาลัยวิศวกรรมศาสตร์', score: 0.6 },
        { text: 'สาขาวิชาคอมพิวเตอร์', score: 0.89 },
      ]),
    ).toMatchObject({ faculty: null, major: null });
    expect(readStudyInfo(CARD)).toEqual({ fullNameTh: null, faculty: null, major: null });
  });
});

// ข้อความที่ Typhoon (MLX ในเครื่อง) อ่านจากภาพหน้าจอบัตรจริงเมื่อ 2026-11-11
// ไม่มีคะแนนความมั่นใจ ชื่อกับนามสกุลแยกบรรทัด คณะกับสาขารวมบรรทัดเดียว
const TYPHOON_CARD: CardLine[] = [
  '<page_number>X</page_number>',
  '66112106',
  'ณัฐวุฒิ',
  'นาดอน',
  'ปริญญาตรี กำลังศึกษาอยู่ 1/2569',
  'System Generate Date : 11-11-2569',
  'OFFICIAL STUDENT VIRTUAL ID',
  'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี สาขาวิชาวิศวกรรมคอมพิวเตอร์',
  'วันออกบัตร : 27-05-2566',
  'แสดง QR Code',
].map((text) => ({ text, score: null }));

describe('บัตรจริงที่ Typhoon อ่าน', () => {
  it('ผ่านการตรวจบัตรของวันนั้น', () => {
    const today = new Date('2026-11-11T03:00:00Z');
    expect(checkCard(TYPHOON_CARD, { studentCode: '66112106', today })).toEqual({ ok: true });
  });

  it('อ่านชื่อไทย และแยกคณะกับสาขาที่อยู่บรรทัดเดียวกัน', () => {
    expect(readStudyInfo(TYPHOON_CARD, '66112106')).toEqual({
      fullNameTh: 'ณัฐวุฒิ นาดอน',
      faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
      major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
    });
  });

  it('ชื่อกับนามสกุลอยู่บรรทัดเดียวก็อ่านได้', () => {
    const card = TYPHOON_CARD.filter((l) => l.text !== 'นาดอน').map((l) =>
      l.text === 'ณัฐวุฒิ' ? { ...l, text: 'ณัฐวุฒิ นาดอน' } : l,
    );
    expect(readStudyInfo(card, '66112106').fullNameTh).toBe('ณัฐวุฒิ นาดอน');
  });

  it('OCR อ่านภาคเรียนหาย บรรทัดปริญญาไม่ถูกนับเป็นชื่อ', () => {
    const card = TYPHOON_CARD.filter((l) => l.text !== 'นาดอน').map((l) =>
      l.text.startsWith('ปริญญาตรี') ? { ...l, text: 'ปริญญาตรี กำลังศึกษาอยู่' } : l,
    );
    expect(readStudyInfo(card, '66112106').fullNameTh).toBeNull();
  });

  // อ่านจากภาพเดียวกันที่ตัดเหลือแค่บัตร Typhoon อ่านโลโก้แทรกระหว่างรหัสกับชื่อ และแยกคณะกับสาขาคนละบรรทัด
  it('โลโก้ที่อ่านแทรกก่อนชื่อไม่ทำให้อ่านชื่อไม่ได้', () => {
    const card = TYPHOON_CARD.flatMap((l) =>
      l.text === '66112106'
        ? [l, { text: 'DPU DHURAKHLI PUNDIT UNIVERSITY', score: null }]
        : l.text.startsWith('วิทยาลัย')
          ? [
              { text: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี', score: null },
              { text: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์', score: null },
            ]
          : [l],
    );
    expect(readStudyInfo(card, '66112106')).toEqual({
      fullNameTh: 'ณัฐวุฒิ นาดอน',
      faculty: 'วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี',
      major: 'สาขาวิชาวิศวกรรมคอมพิวเตอร์',
    });
  });

  it('ชื่อยาวผิดปกติหรือหลายคำเกินไป ไม่รับ คงชื่อเดิมไว้', () => {
    const named = (lines: string[]) =>
      readStudyInfo(
        [{ text: '66112106', score: null }, ...lines.map((text) => ({ text, score: null }))],
        '66112106',
      ).fullNameTh;
    expect(named(['ก'.repeat(60), 'ข'.repeat(41)])).toBeNull();
    expect(named(['ก'.repeat(50), 'ข'.repeat(49)])).toBe(`${'ก'.repeat(50)} ${'ข'.repeat(49)}`);
    expect(named(['หนึ่ง สอง', 'สาม สี่ ห้า'])).toBeNull();
    expect(named(['หนึ่ง สอง', 'สาม สี่'])).toBe('หนึ่ง สอง สาม สี่');
  });

  it('ไม่รู้รหัส หรือไม่เจอรหัสบนบัตร ไม่เดาชื่อ', () => {
    expect(readStudyInfo(TYPHOON_CARD).fullNameTh).toBeNull();
    expect(readStudyInfo(TYPHOON_CARD, '66112126').fullNameTh).toBeNull();
  });
});

// ข้อความตามหน้าตาบัตรที่กดปุ่ม EN ชื่อกับรหัสเป็นข้อมูลสมมติ ไม่มี OFFICIAL STUDENT VIRTUAL ID และไม่มีวันที่เปิดบัตร
const expectEn = { studentCode: '66000001', today: new Date('2026-10-23T03:00:00Z'), takenOn: '2026-10-23' };
const ENGLISH_CARD: CardLine[] = [
  'TH EN',
  '66000001',
  'DPU DHURAKIJ PUNDIT UNIVERSITY',
  'Somchai Jaidee',
  'Undergraduate Studying 1/2026',
  'College of Engineering and Technology',
  'Program in Computer Engineering',
  'Issue Card: 27/05/2023',
  'Generate QR CODE',
].map((text) => ({ text, score: null }));

describe('บัตรภาษาอังกฤษ', () => {
  const swap = (from: string, ...to: string[]) =>
    ENGLISH_CARD.flatMap((l) => (l.text === from ? to.map((text) => ({ text, score: null })) : [l]));

  it('รหัสตรงกับบัญชี ผ่าน', () => {
    expect(checkCard(ENGLISH_CARD, expectEn)).toEqual({ ok: true });
    // วันออกบัตรที่ขีดหายไม่ถูกนับเป็นรหัสอีกชุด
    expect(checkCard(swap('Issue Card: 27/05/2023', 'Issue Card: 27052023'), expectEn)).toEqual({ ok: true });
  });

  it('รหัสคนอื่น หรือไม่มีรหัส ไม่ผ่าน', () => {
    expect(checkCard(ENGLISH_CARD, { ...expectEn, studentCode: '66000002' })).toMatchObject({ code: 'CARD_NOT_YOURS' });
    expect(checkCard(swap('66000001'), expectEn)).toMatchObject({ code: 'CARD_UNREADABLE' });
  });

  it('ภาพที่ไม่ได้จับวันนี้ไม่ผ่าน ไม่รู้วันก็ไม่ผ่าน', () => {
    for (const takenOn of ['2026-10-22', '2026-10-24', '2025-10-23', 'today']) {
      expect(checkCard(ENGLISH_CARD, { ...expectEn, takenOn })).toMatchObject({ code: 'CARD_NOT_TODAY' });
    }
    for (const takenOn of [undefined, null, '', ['2026-10-23']]) {
      expect(checkCard(ENGLISH_CARD, { ...expectEn, takenOn })).toMatchObject({ code: 'CARD_DATE_MISSING' });
    }
  });

  it('นับวันตามเวลาไทย', () => {
    const today = new Date('2026-10-22T17:30:00Z');
    expect(checkCard(ENGLISH_CARD, { ...expectEn, today })).toEqual({ ok: true });
    expect(checkCard(ENGLISH_CARD, { ...expectEn, today, takenOn: '2026-10-22' })).toMatchObject({ code: 'CARD_NOT_TODAY' });
  });

  it('บัตรไทยเก่า แต่ภาพจับวันนี้ ก็ยังไม่ผ่าน', () => {
    expect(checkCard(TYPHOON_CARD, { ...expect106, takenOn: '2026-10-23' })).toMatchObject({ code: 'CARD_NOT_TODAY' });
  });

  it('ภาพอื่นที่มีแค่รหัสไม่ผ่าน', () => {
    expect(checkCard(swap('Issue Card: 27/05/2023'), expectEn)).toMatchObject({ code: 'CARD_UNREADABLE' });
    expect(checkCard([{ text: '66000001', score: null }, { text: 'Issue Card', score: null }], expectEn)).toMatchObject({
      code: 'CARD_UNREADABLE',
    });
  });

  it('บัตรไทยของวันอื่นไม่ผ่าน ถึงจะมีข้อความอังกฤษปน', () => {
    const old = [...TYPHOON_CARD, ...ENGLISH_CARD.filter((l) => /^(College|Issue)/.test(l.text))];
    expect(checkCard(old, expect106)).toMatchObject({ code: 'CARD_NOT_TODAY' });
    expect(checkCard(old.filter((l) => !l.text.startsWith('OFFICIAL')), expect106)).toMatchObject({ code: 'CARD_UNREADABLE' });
  });

  it('อ่านคณะและสาขา ทั้งแยกบรรทัดและรวมบรรทัด ไม่เอาชื่อ', () => {
    const info = {
      fullNameTh: null,
      faculty: 'College of Engineering and Technology',
      major: 'Program in Computer Engineering',
    };
    expect(readStudyInfo(ENGLISH_CARD, '66000001')).toEqual(info);
    const joined = swap('Program in Computer Engineering').map((l) =>
      l.text.startsWith('College') ? { ...l, text: `${l.text} Program in Computer Engineering` } : l,
    );
    expect(readStudyInfo(joined, '66000001')).toEqual(info);
    expect(readStudyInfo(swap('Program in Computer Engineering'), '66000001')).toEqual({ ...info, major: null });
  });
});

describe('จำนวนคำของชื่อไทยบนบัตร', () => {
  const nameOf = (...lines: string[]) => readStudyInfo(['66112106', ...lines].map((text): CardLine => ({ text, score: 1 })), '66112106').fullNameTh;
  it('ชื่อกับนามสกุลพอ คำเดียวไม่พอ ยาวเกินไปไม่ใช่ชื่อ', () => {
    expect(nameOf('สมชาย', 'ใจดี')).toBe('สมชาย ใจดี');
    expect(nameOf('สมชาย ใจดี')).toBe('สมชาย ใจดี');
    expect(nameOf('สมชาย')).toBeNull();
    expect(nameOf('ก ข ค ง จ ฉ ช ซ')).toBeNull();
    expect(nameOf(`${'ก'.repeat(200)} ใจดี`)).toBeNull();
  });

  it('คณะกับสาขาอยู่บรรทัดเดียวกันแยกกันได้ คำว่าสาขากลางประโยคไม่ใช่สาขาวิชา', () => {
    const study = (text: string) => { const { faculty, major } = readStudyInfo([{ text, score: 1 }]); return [faculty, major]; };
    expect(study('คณะบริหารธุรกิจ สาขาวิชาการตลาด')).toEqual(['คณะบริหารธุรกิจ', 'สาขาวิชาการตลาด']);
    expect(study('สาขาวิชาการตลาด')).toEqual([null, 'สาขาวิชาการตลาด']);
    expect(study('ติดต่อธนาคารทุกสาขา')).toEqual([null, null]);
  });
});
