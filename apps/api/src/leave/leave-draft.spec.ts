import { describe, expect, it } from 'vitest';
import { extractLeaveDraft, documentDetailsSchema } from './leave-draft.js';

describe('structured leave draft', () => {
  it('extracts labelled facts, Buddhist dates and Thai digits without using the header as a reason', () => {
    const draft = extractLeaveDraft(`โรงพยาบาลตัวอย่าง
วันที่ ๒๙ ตุลาคม ๒๕๖๙
ใบรับรองแพทย์
พบว่า กล้ามเนื้ออักเสบ
เห็นควรให้หยุดพักเป็นจำนวน 2 วัน ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 30 ตุลาคม 2569`);
    expect(draft).toEqual({ reason: 'กล้ามเนื้ออักเสบ', documentDetails: {
      facility: 'โรงพยาบาลตัวอย่าง', documentDate: '2026-10-29', leaveStartDate: '2026-10-29', leaveEndDate: '2026-10-30',
    }, missingFields: [] });
  });
  it('leaves unknown fields empty and does not infer leave dates from issue date or duration', () => {
    const draft = extractLeaveDraft('บริษัท ตัวอย่าง\nวันที่ 8/11/2569\nเห็นควรให้พักรักษาตัว 2 วัน');
    expect(draft.documentDetails).toEqual({ facility: '', documentDate: '2026-11-08', leaveStartDate: '', leaveEndDate: '' });
    expect(extractLeaveDraft('ข้อความทั่วไป').reason).toBe('');
  });
  it('reads the issue date from the next line when the label stands alone', () => {
    const draft = extractLeaveDraft('ใบรับรองแพทย์\nวันที่\n29 ตุลาคม 2569\nได้รับการตรวจรักษา เมื่อวันที่ 29 ตุลาคม 2569');
    expect(draft.documentDetails.documentDate).toBe('2026-10-29');
    expect(extractLeaveDraft('วันที่\nชื่อ นายทดสอบ').documentDetails.documentDate).toBe('');
  });
  it('reads leave periods written in common certificate styles', () => {
    const period = (text: string) => {
      const { leaveStartDate, leaveEndDate } = extractLeaveDraft(text).documentDetails;
      return [leaveStartDate, leaveEndDate];
    };
    const both = ['2026-10-29', '2026-10-30'];
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึง 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึง วันที่ 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 จนถึง 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 - 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ต.ค. 2569 ถึงวันที่ 30 ต.ค. 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ต.ค. 69 ถึงวันที่ 30 ต.ค. 69')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29/10/2569 ถึงวันที่ 30/10/2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29/10/69 ถึง 30/10/69')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569\nถึงวันที่ 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29-30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม พ.ศ. 2569 ถึงวันที่ 30 ตุลาคม พ.ศ. 2569 รวม 2 วัน')).toEqual(both);
    // OCR ทำวรรณยุกต์หล่น
    expect(period('วัน ตั้งแตวันที่ 29 ตุลาคม 2569 ถึงวันที 30 ตุลาคม 2569')).toEqual(both);
    expect(extractLeaveDraft('วันที\n29 ตุลาคม 2569').documentDetails.documentDate).toBe('2026-10-29');
    // OCR อ่านเดือนหรือปีของวันสิ้นสุดเพี้ยน ใช้เดือนและปีของวันเริ่ม
    expect(period('วันตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 30 ุาคม 2669')).toEqual(both);
    expect(period('วันตั้งแต่วันที่ 29 ตุลาม 2569 ถึงวันที่ 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตลาคม 2569 ถึงวันที่ 30 ตุลาคม 2569')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 xxคม 2569 ถึงวันที่ 30 ตุลาคม 2569')).toEqual(['', '']);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึง 30')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 30 ตุลาคม 2669')).toEqual(both);
    expect(period('ตั้งแต่วันที่ 30 ธันวาคม 2569 ถึงวันที่ 2 มกราคม 2570')).toEqual(['2026-12-30', '2027-01-02']);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 2 ุศจิกายน 2569')).toEqual(['2026-10-29', '2026-11-02']);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึงวันที่ 2 xxxx 2569')).toEqual(['2026-10-29', '']);
    expect(period('ตั้งแต่วันที่ 30 ตุลาคม 2569 ถึง 29 ตุลาคม 2569')).toEqual(['2026-10-30', '']);
    expect(period('ตั้งแต่วันที่ 30-29 ตุลาคม 2569')).toEqual(['2026-10-30', '']);
  });
  it('reads short month names even when OCR drops the dots', () => {
    const short = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const month = (name: string) => extractLeaveDraft(`ตั้งแต่วันที่ 1 ${name} 2569`).documentDetails.leaveStartDate.slice(5, 7);
    const expected = short.map((_, i) => String(i + 1).padStart(2, '0'));
    expect(short.map(month)).toEqual(expected);
    expect(short.map((name) => month(name.replace(/\.$/, '')))).toEqual(expected);
    expect(short.map((name) => month(name.replace(/\./g, '')))).toEqual(expected);
  });
  it('picks the month nearest today only when a misread fits several months equally', () => {
    const start = (month: string, now: string) =>
      extractLeaveDraft(`ตั้งแต่วันที่ 1 ${month} 2569`, new Date(now)).documentDetails.leaveStartDate;
    // มาคม ห่างจาก มกราคม และ มีนาคม เท่ากัน
    expect(start('มาคม', '2026-11-09T00:00:00Z')).toBe('2026-03-01');
    expect(start('มาคม', '2026-01-05T00:00:00Z')).toBe('2026-01-01');
    // เดือนที่ตรงกว่าชนะเสมอ ไม่ว่าวันนี้เป็นวันไหน
    expect(start('มกาคม', '2026-11-09T00:00:00Z')).toBe('2026-01-01');
  });
  it('does not carry identity fields into an empty reason label', () => {
    expect(extractLeaveDraft('เหตุผล:\nชื่อ นายทดสอบ').reason).toBe('');
  });
  it('rejects impossible dates and reversed leave periods without crashing', () => {
    for (const documentDate of ['2026-02-30', '2026-99-99', '2569-11-08', 'tomorrow']) {
      expect(documentDetailsSchema.safeParse({ documentDate }).success).toBe(false);
    }
    expect(documentDetailsSchema.safeParse({ leaveStartDate: '2026-11-09', leaveEndDate: '2026-11-08' }).success).toBe(false);
    expect(extractLeaveDraft('วันที่ 31 กุมภาพันธ์ 2569').documentDetails.documentDate).toBe('');
  });
  it('caps only recognized reasons, not arbitrary raw OCR', () => {
    expect(extractLeaveDraft('เหตุผล: ' + 'ก'.repeat(1200)).reason).toHaveLength(1000);
  });
});

// ข้อความที่ Typhoon อ่านได้จริงจากเอกสารสมมติ โครงตามแบบฟอร์มเปล่าของแพทยสภา รพ.รัฐ มหาวิทยาลัย และแบบใบลาราชการ
describe('รูปแบบเอกสารลาที่ใช้จริง', () => {
  it.each([
    ["แพทยสภา-รพรัฐ", "ใบรับรองแพทย์\nแพทย์ผู้ตรวจ\n(นายแพทย์/ แพทย์หญิง) ทดสอบ ระบบ\nผู้ประกอบวิชาชีพเวชกรรมใบอนุญาตเลขที่ 00000\nสถานที่ประกอบวิชาชีพเวชกรรม หรือสถานที่ปฏิบัติงานประจำ โรงพยาบาลสมมติประชา\nหนังสือรับรองฉบับนี้ขอแสดงว่า ข้าพเจ้าได้ทำการตรวจร่างกายบุคคลดังต่อไปนี้\nชื่อ - นามสกุล สมมติ ตัวอย่าง อายุ 20 ปี\nณ โรงพยาบาลสมมติประชา หมู่ 1 ตำบลสมมติ\nเมื่อวันที่ 21 ธันวาคม 2569\nจากการตรวจร่างกายของผู้มีชื่อข้างต้นแล้ว ขอให้ความเห็นดังต่อไปนี้\nวินิจฉัยโรค\n(ควรบอกชื่อโรค บริเวณที่เป็นโรค และระยะเวลาของโรค)\nลำไส้อักเสบเฉียบพลัน\nสรุปความคิดเห็น\n(ควรหยุดงานกี่วัน - เพราะเหตุใด)\nควรหยุดพัก\n2 วัน ตั้งแต่วันที่ 21 ธันวาคม 2569 ถึงวันที่ 22 ธันวาคม 2569\nใบรับรองนี้ออกให้เมื่อวันที่ 21 ธันวาคม 2569\nขอรับรองว่าข้อความข้างต้นเป็นความจริง",
      { reason: "ลำไส้อักเสบเฉียบพลัน", facility: "โรงพยาบาลสมมติประชา", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["มหาลัย-เดือนพศ", "ใบรับรองแพทย์\nเขียนที่ โรงพยาบาลมหาวิทยาลัยสมมติ\nวันที่ 21 เดือน ธันวาคม พ.ศ. 2569\nข้าพเจ้า นายแพทย์ ทดสอบ ระบบ\nใบอนุญาตประกอบวิชาชีพเวชกรรม เลขที่ 00000\nสถานพยาบาลชื่อ โรงพยาบาลมหาวิทยาลัยสมมติ ที่อยู่ กรุงเทพฯ\nได้ทำการตรวจร่างกายของ นายสมมติ ตัวอย่าง\nเมื่อวันที่ 21 เดือน ธันวาคม พ.ศ. 2569\nปรากฏว่าป่วยเป็นไข้หวัดใหญ่สายพันธุ์เอ\nเห็นสมควรให้หยุดพักรักษาตัว มีกำหนด 2 วัน\nตั้งแต่วันที่ 21 เดือน ธันวาคม พ.ศ. 2569 ถึงวันที่ 22 เดือน ธันวาคม พ.ศ. 2569",
      { reason: "ไข้หวัดใหญ่สายพันธุ์เอ", facility: "โรงพยาบาลมหาวิทยาลัยสมมติ", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["เลขไทย", "กระทรวงสาธารณสุข\nโรงพยาบาลสมมติประชารักษ์\nใบรับรองแพทย์\nวันที่ ๒๑ เดือน ธันวาคม พ.ศ. ๒๕๖๙\nได้ทำการตรวจร่างกาย สมมติ ตัวอย่าง\nปรากฏว่าป่วยเป็น โรคกระเพาะอาหารอักเสบ\nสมควรหยุดพักรักษาตัว ๒ วัน\nตั้งแต่วันที่ ๒๑ เดือน ธันวาคม พ.ศ. ๒๕๖๙\nถึงวันที่ ๒๒ เดือน ธันวาคม พ.ศ. ๒๕๖๙",
      { reason: "โรคกระเพาะอาหารอักเสบ", facility: "โรงพยาบาลสมมติประชารักษ์", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["เส้นประ", "ใบรับรองแพทย์\nโรงพยาบาลสมมติการแพทย์\nวันที่ 21 เดือน ธันวาคม พ.ศ. 2569\nชื่อผู้ป่วย สมมติ ตัวอย่าง HN 00000\nการวินิจฉัยโรค หลอดลมอักเสบ\nควรหยุดพัก 2 วัน\nตั้งแต่วันที่ 21 เดือน ธันวาคม พ.ศ. 2569\nถึงวันที่ 22 เดือน ธันวาคม พ.ศ. 2569",
      { reason: "หลอดลมอักเสบ", facility: "โรงพยาบาลสมมติการแพทย์", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["เอกชน-สองภาษา", "โรงพยาบาลสมมติอินเตอร์\nEXAMPLE INTERNATIONAL HOSPITAL\nใบรับรองแพทย์ (Medical Certificate)\nวันที่ (Date): 21/12/2026\nขอรับรองว่า ผู้ป่วยชื่อ (Patient Name): สมมติ ตัวอย่าง\nการวินิจฉัย (Diagnosis): ไมเกรน\nเห็นสมควรให้ (Recommendation): หยุดพัก 2 วัน\nตั้งแต่วันที่ (From): 21/12/2026 ถึงวันที่ (To): 22/12/2026",
      { reason: "ไมเกรน", facility: "โรงพยาบาลสมมติอินเตอร์", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["คลินิก", "สมมติสุขคลินิกเวชกรรม\n99/1 ถนนสมมติ กรุงเทพฯ โทร. 02-000-0000\nใบรับรองแพทย์\nวันที่ 21 ธ.ค. 69\nผู้ป่วยชื่อ สมมติ ตัวอย่าง\nอาการ ท้องเสีย อ่อนเพลีย\nให้หยุดพัก 2 วัน ระหว่างวันที่ 21 ธ.ค. 69 - 22 ธ.ค. 69",
      { reason: "ท้องเสีย อ่อนเพลีย", facility: "สมมติสุขคลินิกเวชกรรม", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["อังกฤษ", "EXAMPLE INTERNATIONAL HOSPITAL\nMEDICAL CERTIFICATE\nDate: 21 December 2026\nPatient name: Mr. Sommut Tuayang\nDiagnosis: Acute bronchitis\nThe patient should rest for 2 days\nfrom 21 December 2026 to 22 December 2026\nPhysician: Dr. Example Test",
      { reason: "Acute bronchitis", facility: "EXAMPLE INTERNATIONAL HOSPITAL", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["อังกฤษ-อเมริกัน", "Example Medical Center\nMedical Certificate\nDate of issue: Dec 21, 2026\nThis is to certify that Mr. Sommut Tuayang was diagnosed with influenza A and should rest from December 21, 2026 to December 22, 2026",
      { reason: "influenza A", facility: "Example Medical Center", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["ใบลาราชการ", "แบบใบลาป่วย ลาคลอดบุตร ลากิจล่วนตัว\nเขียนที่ มหาวิทยาลัยสมมติ\nวันที่ 20 เดือน ธันวาคม พ.ศ. 2569\nเรื่อง ขอลาป่วย\nเรียน อาจารย์ประจำวิชา\nข้าพเจ้า สมมติ ตัวอย่าง รหัส 6600001\nขอลา ป่วย เนื่องจาก เป็นไข้และปวดศีรษะ\nตั้งแต่วันที่ 21 เดือน ธันวาคม พ.ศ. 2569 ถึงวันที่ 22 เดือน ธันวาคม พ.ศ. 2569 มีกำหนด 2 วัน",
      { reason: "เป็นไข้และปวดศีรษะ", facility: "", documentDate: "2026-12-20", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["คำร้องลาเรียน", "คำร้องลาเรียน\nเรื่อง: ขออนุญาตลาเรียน\nรหัสนักศึกษา: 66000001 สมมติ ตัวอย่าง\nประเภทการลาเรียน: ลากิจ\nสาเหตุ: ไปงานศพคุณตา\nวันที่ลา: 21/12/2569 - 22/12/2569\nนักศึกษาลงนาม สมมติ ตัวอย่าง\nวันที่: 20 / 12 / 2569",
      { reason: "ไปงานศพคุณตา", facility: "", documentDate: "2026-12-20", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["จดหมายลา", "บ้านเลขที่ 1 ถนนสมมติ\n20 ธันวาคม 2569\nเรื่อง ขอลากิจ\nเรียน อาจารย์ประจำวิชา\nเนื่องด้วยข้าพเจ้า สมมติ ตัวอย่าง ต้องไปธุระที่ต่างจังหวัด\nจึงขอลาหยุดเรียนในวันที่ 21 ถึง 22 ธันวาคม 2569",
      { reason: "ต้องไปธุระที่ต่างจังหวัด", facility: "", documentDate: "2026-12-20", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-22" }],
    ["ลาวันเดียว", "โรงพยาบาลสมมติเวช\nใบรับรองแพทย์\nวันที่ 21 ธันวาคม 2569\nตรวจ สมมติ ตัวอย่าง พบว่าเป็น ตาแดง\nควรหยุดพัก 1 วัน ในวันที่ 21 ธันวาคม 2569",
      { reason: "ตาแดง", facility: "โรงพยาบาลสมมติเวช", documentDate: "2026-12-21", leaveStartDate: "2026-12-21", leaveEndDate: "2026-12-21" }],
  ])('%s', (_, text, want) => {
    const draft = extractLeaveDraft(text, new Date('2026-12-22T00:00:00Z'));
    expect({ reason: draft.reason, ...draft.documentDetails }).toEqual(want);
  });

  it.each([
    "ควรหยุดพัก 2 วัน นับตั้งแต่วันที่ 21 ธันวาคม 2569",
    "ให้หยุดพักรักษาตัวเป็นเวลา 2 วัน ตั้งแต่ 21/12/69",
    "หยุดพักวันที่ 21-22 ธ.ค. 2569",
    "หยุดพักวันที่ 21 - 22/12/2569",
    "ลาวันที่ 21 และ 22 ธันวาคม 2569",
    "ระหว่างวันที่ 21 ธันวาคม 2569 ถึงวันที่ 22 ธันวาคม 2569",
    "ตั้งแต่วันที่ 21ธันวาคม2569 ถึงวันที่ 22ธันวาคม2569",
    "ตั้งแต่วันที่ 21.12.2569 ถึงวันที่ 22.12.2569",
    "ตั้งแต่วันที่ 21-12-2569 ถึงวันที่ 22-12-2569",
    "ตั้งแต่ วันจันทร์ที่ 21 ธันวาคม 2569 ถึง วันอังคารที่ 22 ธันวาคม 2569",
    "from 21/12/2026 to 22/12/2026",
    "from 21st December 2026 until 22nd December 2026",
    "rest for 2 days from 21 Dec 2026",
    "From Date: 21-Dec-2026 To Date: 22-Dec-2026",
    "ตั้งแต่วันที่ 21 ธันวาคม ถึงวันที่ 22 ธันวาคม 2569",
    "ตั้งแต่วันที่ 21 ถึงวันที่ 22 เดือน ธันวาคม พ.ศ. 2569",
    "ตั้งแต่วันที่ 2026-12-21 ถึงวันที่ 2026-12-22",
    "พักรักษาตัว 2 วัน (21/12/2569 - 22/12/2569)",
    "เริ่มวันที่ 21 ธันวาคม 2569 สิ้นสุดวันที่ 22 ธันวาคม 2569",
    "ตั้งแต่วันที่ 21 ธันวาคม 2569 เวลา 08.00 น. ถึงวันที่ 22 ธันวาคม 2569 เวลา 16.00 น.",
  ])('ช่วงลา 21-22 ธันวาคม: %s', (text) => {
    expect(extractLeaveDraft(text, new Date('2026-12-22T00:00:00Z')).documentDetails).toMatchObject({ leaveStartDate: '2026-12-21', leaveEndDate: '2026-12-22' });
  });

  it('นอนโรงพยาบาลแล้วให้พักต่อ นับเป็นช่วงเดียว', () => {
    const text = 'รักษาเป็นผู้ป่วยใน ตั้งแต่วันที่ 18 ธันวาคม 2569 ถึงวันที่ 20 ธันวาคม 2569 และให้หยุดพักต่อ ตั้งแต่วันที่ 21 ธันวาคม 2569 ถึงวันที่ 22 ธันวาคม 2569';
    expect(extractLeaveDraft(text).documentDetails).toMatchObject({ leaveStartDate: '2026-12-18', leaveEndDate: '2026-12-22' });
  });
});

describe('หนังสือขอตัวนักศึกษาไปกิจกรรม', () => {
  it.each([
    ['เรื่อง ขอความอนุเคราะห์ให้นักศึกษาเข้าร่วมการแข่งขัน', 'เข้าร่วมการแข่งขัน'],
    ['เรื่อง : ขออนุญาตให้นักศึกษา ไปศึกษาดูงาน', 'ไปศึกษาดูงาน'],
    ['เรือง ขอความอนุเคราะห์ให้นักศึกษาเขาร่วมกิจกรรม', 'เขาร่วมกิจกรรม'],
    ['เรื่อง ขอความอนุเคราะห์ใช้ห้องประชุม', ''],
    ['เรื่อง ขออนุญาตให้นักศึกษาลาเรียน', ''],
  ])('%s', (subject, reason) => {
    expect(extractLeaveDraft(`บันทึกข้อความ\n${subject}\nเรียน อาจารย์ประจำวิชา\nจึงเรียนมาเพื่อโปรดพิจารณา`).reason).toBe(reason);
  });

  it.each([
    ['ด้วยชมรมส่งนักศึกษาเข้าแข่งขันเขียนโปรแกรมในวันที่ 25 ธันวาคม\n2569 จึงขอความอนุเคราะห์', '2026-12-25', ''],
    ['โดยจะจัดกิจกรรมระหว่างวันที่ 25-27 ธันวาคม 2569', '2026-12-25', '2026-12-27'],
    ['จึงเรียนมาเพื่อโปรดพิจารณา', '', ''],
  ])('วันจัดกิจกรรมนับเป็นวันลา: %s', (body, leaveStartDate, leaveEndDate) => {
    const text = `บันทึกข้อความ\nวันที่ 20 ธันวาคม 2569\nเรื่อง ขอความอนุเคราะห์ให้นักศึกษาเข้าร่วมการแข่งขัน\n${body}`;
    expect(extractLeaveDraft(text).documentDetails).toMatchObject({ documentDate: '2026-12-20', leaveStartDate, leaveEndDate });
  });

  it('มีเหตุผลเขียนไว้ชัดกว่า ใช้อันนั้น', () => {
    expect(extractLeaveDraft('เรื่อง ขออนุญาตให้นักศึกษาเข้าร่วมกิจกรรม\nเหตุผล เป็นตัวแทนแข่งขันกีฬา').reason).toBe('เป็นตัวแทนแข่งขันกีฬา');
  });
});

it('ข้อความยาวผิดปกติต้องอ่านจบเร็ว', () => {
  const start = performance.now();
  for (const unit of ['12 / ', 'ตั้งแต่วันที่ 1 ', '21 ธันวาคม 2569 ']) extractLeaveDraft(unit.repeat(20_000));
  expect(performance.now() - start).toBeLessThan(1000);
});

describe('วันที่ที่เขียนไม่ครบหรืออยู่ปลายขอบ', () => {
  const read = (text: string) => extractLeaveDraft(text).documentDetails;
  const period = (text: string) => [read(text).leaveStartDate, read(text).leaveEndDate];

  it('เขียนปีไว้ที่วันสุดท้ายที่เดียว ลาข้ามปีได้ปีก่อนหน้าให้วันเริ่ม', () => {
    expect(period('ตั้งแต่วันที่ 21 ธันวาคม ถึงวันที่ 22 ธันวาคม 2569')).toEqual(['2026-12-21', '2026-12-22']);
    expect(period('ตั้งแต่วันที่ 28 ธันวาคม ถึงวันที่ 3 มกราคม 2570')).toEqual(['2026-12-28', '2027-01-03']);
  });

  it('วันสิ้นสุดอ่านได้แค่เลขวัน วันเดียวกับวันเริ่มใช้ได้ ก่อนวันเริ่มไม่ใช้', () => {
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึง 29')).toEqual(['2026-10-29', '2026-10-29']);
    expect(period('ตั้งแต่วันที่ 29 ตุลาคม 2569 ถึง 28')).toEqual(['2026-10-29', '']);
  });

  it('วันที่ออกเอกสารอยู่บรรทัดเดียวกับป้าย หรือท้ายบรรทัดแรกๆ ของจดหมาย', () => {
    expect(read('วันที่: 5 พฤศจิกายน 2569\n6 พฤศจิกายน 2569').documentDate).toBe('2026-11-05');
    const letter = (lines: number) => `${'บรรทัดหัวจดหมาย\n'.repeat(lines)}เขียนที่ บ้าน วันที่ 5 พฤศจิกายน 2569`;
    expect(read(letter(7)).documentDate).toBe('2026-11-05');
    // ลึกกว่านั้นเป็นเนื้อความ ไม่ใช่วันที่ออก
    expect(read(letter(8)).documentDate).toBe('');
  });

  it('รับเฉพาะปีที่เป็นไปได้', () => {
    const accepts = (documentDate: string) => documentDetailsSchema.safeParse({ documentDate }).success;
    expect(['1900-01-01', '2200-12-31', '1899-12-31', '2201-01-01', '2026-02-29'].map(accepts)).toEqual([true, true, false, false, false]);
  });
});

describe('หัวกระดาษใบลากับวันที่เขียนใบ', () => {
  const now = new Date('2026-12-30T05:00:00Z');
  const read = (head: string, body = 'ข้าพเจ้า นายสมมติ ทดลอง ขอลากิจตั้งแต่วันที่ 15 ธันวาคม 2569 ถึงวันที่ 16 ธันวาคม 2569 เนื่องจากไปงานแต่งงาน') =>
    extractLeaveDraft(`${head}\nเรียน อาจารย์ประจำวิชา\n${body}`, now).documentDetails;

  it.each([
    ['หัวใบลากิจติดกับวันที่', 'ใบลากิจ\nวันที่ 14 ธันวาคม 2569'],
    ['หัวใบลาป่วยติดกับวันที่', 'ใบลาป่วย\nวันที่ 14 ธันวาคม 2569'],
    ['แบบฟอร์มที่รวมหลายชนิดลา', 'แบบใบลาป่วย ลาคลอดบุตร ลากิจส่วนตัว\nวันที่ 14 ธันวาคม 2569'],
    ['มีที่เขียนสั้น ๆ คั่น', 'ใบลากิจ\nเขียนที่ มธบ.\nวันที่ 14 ธันวาคม 2569'],
    ['หัวกับวันที่อยู่บรรทัดเดียวกัน', 'ใบลากิจ วันที่ 14 ธันวาคม 2569'],
    ['บรรทัดเรื่องติดกับวันที่', 'บันทึกข้อความ\nเรื่อง ขอลากิจ\nวันที่ 14 ธันวาคม 2569'],
  ])('%s ไม่เอาวันที่เขียนใบมาเป็นวันเริ่มลา', (_, head) => {
    expect(read(head)).toMatchObject({ documentDate: '2026-12-14', leaveStartDate: '2026-12-15', leaveEndDate: '2026-12-16' });
  });

  it('ใบที่ไม่ได้เขียนวันลา ไม่เดาจากวันที่เขียนใบ', () => {
    expect(read('ใบลากิจ\nวันที่ 14 ธันวาคม 2569', 'ข้าพเจ้า นายสมมติ ทดลอง ขอลากิจเพราะไปงานแต่งงาน'))
      .toMatchObject({ documentDate: '2026-12-14', leaveStartDate: '', leaveEndDate: '' });
  });

  it.each([
    ['หัวใบลามีช่วงวันลา', 'ใบลากิจ ตั้งแต่วันที่ 15 ธันวาคม 2569 ถึงวันที่ 16 ธันวาคม 2569'],
    ['บรรทัดเรื่องมีวันลา', 'เรื่อง ขอลากิจวันที่ 15 ธันวาคม 2569 ถึงวันที่ 16 ธันวาคม 2569'],
    ['บรรทัดเรื่องยาวจนขึ้นบรรทัดใหม่', 'เรื่อง ขอลากิจ\nในวันที่ 15 ธันวาคม 2569 ถึงวันที่ 16 ธันวาคม 2569'],
  ])('%s ยังอ่านวันลาได้', (_, head) => {
    expect(read(head, 'จึงเรียนมาเพื่อโปรดพิจารณา')).toMatchObject({ leaveStartDate: '2026-12-15', leaveEndDate: '2026-12-16' });
  });
});
