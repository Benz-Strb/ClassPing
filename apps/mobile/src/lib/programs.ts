import type { Lang } from './translate';
import type { Me } from './types';

// ชื่อทางการจากเว็บ dpu.ac.th หน้าค้นหาหลักสูตร ตรี โท เอก (25 ธ.ค. 2569)
// ใส่เฉพาะชื่อที่เว็บมีทั้งสองภาษา หลักสูตรของ International College เว็บไทยก็ใช้ชื่ออังกฤษ
const FACULTIES: [string, string][] = [
  ['วิทยาลัยบริหารธุรกิจนวัตกรรมและการบัญชี', 'College of Innovative Business and Accountancy'],
  ['วิทยาลัยครีเอทีฟดีไซน์ แอนด์ เอ็นเตอร์เทนเมนต์ เทคโนโลยี', 'College of Creative Design and Entertainment Technology'],
  ['วิทยาลัยวิศวกรรมศาสตร์และเทคโนโลยี', 'College of Engineering and Technology'],
  ['วิทยาลัยการพัฒนาและฝึกอบรมด้านการบิน', 'College of Aviation Development and Training'],
  ['วิทยาลัยการแพทย์แบบบูรณาการ', 'College of Integrative Medicine'],
  ['วิทยาลัยพยาบาลศาสตร์', 'College of Nursing'],
  ['วิทยาลัยทัศนมาตรศาสตร์', 'College of Optometry'],
  ['วิทยาลัยครุศาสตร์', 'College of Education Sciences'],
  ['วิทยาลัยนานาชาติจีน', 'Chinese International College'],
  ['คณะบริหารธุรกิจ', 'Faculty of Business Administration'],
  ['คณะการบัญชี', 'Faculty of Accountancy'],
  ['คณะนิเทศศาสตร์', 'Faculty of Communication Arts'],
  ['คณะศิลปกรรมศาสตร์', 'Faculty of Fine and Applied Arts'],
  ['คณะศิลปศาสตร์', 'Faculty of Arts'],
  ['คณะนิติศาสตร์ปรีดี พนมยงค์', 'Pridi Banomyong Faculty of Law'],
  ['คณะรัฐประศาสนศาสตร์', 'Faculty of Public Administration'],
  ['คณะการท่องเที่ยวและการโรงแรม', 'Faculty of Tourism and Hospitality'],
  ['คณะวิทยาศาสตร์', 'Faculty of Science'],
  ['คณะวิทยาศาสตร์การกีฬาสุขภาพ', 'Faculty of Sports Science'],
  ['คณะการแพทย์แผนตะวันออกบูรณาการ', 'Faculty of Integrative Oriental Medicine'],
  ['คณะเทคนิคการแพทย์', 'Faculty of Medical Technology'],
  ['คณะกายภาพบำบัด', 'Faculty of Physical Therapy'],
];

const MAJORS: [string, string][] = [
  ['การออกแบบเชิงโต้ตอบและการพัฒนาเกม', 'Game Design and Development'],
  ['อินเทอร์แอคทีฟดิจิทัลอาร์ต', 'Interactive Digital Arts'],
  ['แอนิเมชันและการออกแบบประสบการณ์', 'Animation and Experience Design'],
  ['วิศวกรรมโลจิสติกส์', 'Logistics Engineering'],
  ['วิศวกรรมคอมพิวเตอร์', 'Computer Engineering'],
  ['เทคโนโลยีสารสนเทศและปัญญาประดิษฐ์', 'Information Technology and Artificial Intelligence'],
  ['วิศวกรรมยานยนต์สมัยใหม่', 'Modern Automotive Engineering'],
  ['ธุรกิจการบิน', 'Aviation Business'],
  ['การจัดการเทคโนโลยีการบินและการอำนวยการบิน', 'Aviation Technology and Flight Operations Management'],
  ['บูรณาการสุขภาพและความงาม', 'Integration of Health and Beauty'],
  ['พยาบาลศาสตร์', 'Nursing Science'],
  ['การตลาดและการสร้างแบรนด์ในยุคดิจิทัล', 'Marketing and Branding in Digital Era'],
  ['การจัดการ', 'Management'],
  ['การจัดการโลจิสติกส์และโซ่อุปทาน', 'Logistics and Supply Chain Management'],
  ['การเงิน การลงทุน และเทคโนโลยีการเงิน', 'Finance, Investment and Financial Technology'],
  ['ระบบสารสนเทศเพื่อธุรกิจดิจิทัล', 'Information Systems for Digital Business'],
  ['ธุรกิจระหว่างประเทศ', 'International Business'],
  ['การบัญชียุคดิจิทัล', 'Accountancy in Digital Era'],
  ['ภาพยนตร์และสื่อดิจิทัล', 'Film and Digital Media'],
  ['การสื่อสารการแสดงดิจิทัล', 'Performing Arts in Digital Communication'],
  ['การสร้างสรรค์อีเวนต์และการจัดการอุตสาหกรรมบันเทิง', 'Event Creation and Entertainment Industry Management'],
  ['การสื่อสารแบรนด์', 'Brand Communication'],
  ['การออกแบบและธุรกิจแฟชั่น', 'Fashion Design and Fashion Business'],
  ['การออกแบบสภาพแวดล้อมภายใน', 'Interior Environmental Design'],
  ['การออกแบบกราฟิกและการกำกับงานสร้างสรรค์', 'Graphic Design and Creative Direction'],
  ['ภาษาอังกฤษธุรกิจ', 'Business English'],
  ['ภาษาจีนธุรกิจ', 'Business Chinese'],
  ['ภาษาตะวันออกเพื่อธุรกิจ (ภาษาญี่ปุ่น)', 'Eastern Languages for Business (Japanese)'],
  ['ภาษาตะวันออกเพื่อธุรกิจ (ภาษาเกาหลี)', 'Eastern Languages for Business (Korean)'],
  ['นิติศาสตร์', 'Laws'],
  ['รัฐประศาสนศาสตร์', 'Public Administration'],
  ['การโรงแรมและธุรกิจอาหาร', 'Hotel and Culinary Business'],
  ['การท่องเที่ยวและธุรกิจอีเวนต์', 'Tourism and Event Business'],
  ['ศิลปะการประกอบอาหาร', 'Culinary Arts'],
  ['วิทยาศาสตร์เครื่องสำอางและผลิตภัณฑ์เสริมอาหาร', 'Cosmetic Science and Dietary Supplement'],
  ['วิทยาศาสตร์การกีฬาและการออกกำลังกาย', 'Sports and Exercise Science'],
  ['การแพทย์แผนไทย', 'Thai Traditional Medicine'],
  ['เทคนิคการแพทย์', 'Medical Technology'],
  ['กายภาพบำบัด', 'Physical Therapy'],
  // โทและเอก
  ['บริหารธุรกิจ', 'Business Administration'],
  ['การบัญชี', 'Accountancy'],
  ['เทคโนโลยีดิจิทัลเชิงกลยุทธ์', 'Strategic Digital Technology'],
  ['การจัดการทางวิศวกรรมและเทคโนโลยี', 'Engineering and Technology Management'],
  ['เทคโนโลยีสารสนเทศ', 'Information Technology'],
  ['วิศวกรรมปัญญาประดิษฐ์และข้อมูล', 'Artificial Intelligence and Data Engineering'],
  ['เวชศาสตร์ความงาม', 'Aesthetic Medicine'],
  ['วิทยาการชะลอวัยและฟื้นฟูสุขภาพ', 'Anti-Aging and Regenerative Medicine'],
  ['โภชนศาสตร์บูรณาการในเชิงสมุทัยเวชศาสตร์', 'Integrative Nutrition in Functional Medicine'],
  ['การจัดการธุรกิจสุขภาพและความงาม', 'Management in Health and Beauty'],
  ['หลักสูตรและการสอน', 'Curriculum and Instruction'],
  ['การศึกษาปฐมวัยและประถมศึกษา', 'Early Childhood and Elementary Education'],
  ['กฎหมายอาญาและกระบวนการยุติธรรมทางอาญา', 'Criminal Law and Criminal Justice Process'],
  ['กฎหมายมหาชน', 'Public Law'],
  ['กฎหมายเอกชนและธุรกิจระหว่างประเทศ', 'Private Law and International Business Law'],
  ['กฎหมายการแพทย์', 'Medical Law'],
  ['การจัดการการท่องเที่ยว', 'Tourism Management'],
  ['วิทยาศาสตร์เครื่องสำอางและผลิตภัณฑ์จากธรรมชาติ', 'Cosmetic Science and Natural Products'],
  ['การแพทย์แผนไทยและแพทย์ทางเลือก', 'Thai Traditional and Alternative Medicine'],
];

const THAI = /[\u0e00-\u0e7f]/;
// OCR อาจเว้นวรรคหรือใช้ตัวพิมพ์ต่างจากเว็บ
const plain = (text: string) => text.replace(/\s+/g, '').toLowerCase();
const index = (pairs: [string, string][]) =>
  new Map(pairs.flatMap(([th, en]) => [[plain(th), { th, en }], [plain(en), { th, en }]] as const));
const faculties = index(FACULTIES);
const majors = index(MAJORS);

// จีนใช้ชื่ออังกฤษ บัตรและเว็บมหาวิทยาลัยไม่มีชื่อจีน ไม่มีคู่ให้แสดงตามบัตร
const side = (lang: Lang) => (lang === 'th' ? 'th' : 'en');

export function facultyName(value: string, lang: Lang): string {
  return faculties.get(plain(value))?.[side(lang)] ?? value;
}

export function majorName(value: string, lang: Lang): string {
  // หัวข้อบอกว่าเป็นสาขาแล้ว ไม่ต้องขึ้นคำว่าสาขาวิชาหรือ Program in ซ้ำ
  const name = value.replace(/^\s*(สาขาวิชา|สาขา|(program(me)?|department|major) (in|of) )\s*/i, '');
  return majors.get(plain(name))?.[side(lang)] ?? name;
}

// ชื่อจากบัตรกับชื่อใน Google อาจเป็นคนละภาษา เลือกชื่อที่ตรงกับภาษาของแอปก่อน
export function displayName(me: Pick<Me, 'fullName' | 'googleName' | 'email'>, lang: Lang): string {
  const names = [me.fullName, me.googleName].filter((name): name is string => !!name?.trim());
  return names.find(name => THAI.test(name) === (lang === 'th')) ?? names[0] ?? me.email;
}
