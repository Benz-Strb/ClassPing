import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { MESSAGES } from "./messages";
import { translate } from "./translate";

const THAI = /[\u0e00-\u0e7f]/;

describe("translate", () => {
  it.each([
    ["ขาด 1 ครั้ง", "Absent 1 time", "缺勤 1 次"],
    ["ขาด 3 ครั้ง", "Absent 3 times", "缺勤 3 次"],
    ["  ยกเลิก ", "  Cancel ", "  取消 "],
    ["ห้อง 593 · กลุ่ม 01", "Room 593 · Section 01", "593 教室 · 01 班"],
    ["พฤหัสบดี 24 ธ.ค.", "Thu 24 Dec", "12月24日 周四"],
    ["อังคารที่ 22 ธันวาคม", "Tuesday 22 December", "12月22日 周二"],
    ["21–27 ธ.ค.", "21–27 Dec", "12月21–27日"],
    ["14–18 ธ.ค. 2569", "14–18 Dec 2026", "2026年12月14–18日"],
    ["28 พ.ย. – 3 ธ.ค. 2569", "28 Nov – 3 Dec 2026", "11月28日 – 2026年12月3日"],
    ["วันลาในเอกสารคือ 25–27 ธ.ค. 2569 ไม่ตรงกับวันของคาบนี้ กรุณาตรวจเอกสาร", "The leave dates on the document are 25–27 Dec 2026, which don't match this session. Please check the document.", "文件上的请假日期为 2026年12月25–27日，与此课次日期不符，请核对文件"],
    ["30 ธ.ค. 2569 – 2 ม.ค. 2570", "30 Dec 2026 – 2 Jan 2027", "2026年12月30日 – 2027年1月2日"],
    ["ตั้งแต่ 1 พ.ย. 2569", "From 1 Nov 2026", "2026年11月1日 起"],
    ["ถึง 30 พ.ย. 2569", "Until 30 Nov 2026", "截至 2026年11月30日"],
    ["ตั้งแต่ 18:00", "From 18:00", "18:00 起"],
    ["มกราคม 2569", "January 2026", "2026年1月"],
    ["ทุกวันจันทร์ 09:00–12:00", "Every Monday 09:00–12:00", "每周一 09:00–12:00"],
    ["พุธ 23", "Wed 23", "周三 23"],
    ["เดือนก่อน", "Previous month", "上一月"],
    ["เวลาตัดสายต้องเป็นตัวเลข", "Late time must be a number", "迟到时限须为数字"],
    ["1 ครั้ง", "1 time", "1 次"],
    ["หมดสิทธิ์สอบ 2 คน", "2 not eligible", "2 人无考试资格"],
    ["หมดสิทธิ์สอบ ขาดและลา 4 ครั้ง", "Not eligible, 4 absent or on leave", "无考试资格，缺勤和请假 4 次"],
    ["ขาดและลาเกิน 3 ครั้ง นับเฉพาะคาบเรียนก่อนวันสอบ", "More than 3 absences and leave, counting only classes before the exam day", "缺勤和请假超过 3 次，只计算考试日之前的课程"],
    ["จำนวนครั้งที่ขาดและลาได้ใส่ได้ 0 ถึง 100 ครั้ง", "Absences and leave allowed must be 0 to 100", "允许缺勤和请假次数须为 0 至 100"],
    ["ลบ กลางภาค, รอบสอง แล้ว", "กลางภาค, รอบสอง deleted", "已删除 กลางภาค, รอบสอง"],
  ])("%s", (thai, en, zh) => {
    expect(translate(thai, "th")).toBe(thai);
    expect(translate(thai, "en")).toBe(en);
    expect(translate(thai, "zh")).toBe(zh);
  });

  it("ชื่อคนและข้อความที่ไม่รู้จักคงเดิม และแปลซ้ำได้ผลเท่าเดิม", () => {
    expect(translate("สมชาย ใจดี", "en")).toBe("สมชาย ใจดี");
    expect(translate("สถานะของ สมชาย ใจดี", "en")).toBe("Status of สมชาย ใจดี");
    for (const key of Object.keys(MESSAGES)) for (const lang of ["en", "zh"] as const) {
      const once = translate(key, lang);
      expect(translate(once, lang)).toBe(once);
    }
  });
});

const slots = (text: string) => [...new Set(text.match(/\{\d+/g))].sort();

it("คำแปลครบทั้งสองภาษาและใช้ช่องเติมชุดเดียวกัน", () => {
  for (const [key, both] of Object.entries(MESSAGES)) for (const text of both) {
    expect(text.trim(), key).not.toBe("");
    expect(slots(text), key).toEqual(slots(key));
  }
});

it("สะกดคำว่า เช็กชื่อ แบบเดียวกันทุกข้อความ", () => {
  expect(Object.keys(MESSAGES).filter((key) => key.includes("เช็ค"))).toEqual([]);
});

// ข้อความที่ไม่ได้แสดงบนเว็บหรือแปลด้วยวิธีอื่น
const SKIP_FILES = /messages\.ts$|translate\.ts$|\.(test|spec)\.tsx?$/;
const NOT_TEXT = new Set([
  "{0}ที่ {1} {2}",
  // ข้อความในไฟล์ส่งออก เป็นภาษาไทยเสมอ
  "ข้อมูลในไฟล์นี้", "ข้อมูลในรายงานนี้", "เกณฑ์ของวิชา", "อัตราเข้าเรียนต่ำสุด", "ยังไม่มีผล", "ไม่มีรายการ", "ClassPing · ส่งออกเมื่อ ",
]);

it("ข้อความไทยทุกคำในเว็บมีคำแปล", () => {
  const missing: string[] = [];
  for (const entry of readdirSync("src", { recursive: true, encoding: "utf8" })) {
    if (!/\.tsx?$/.test(entry) || SKIP_FILES.test(entry)) continue;
    const file = ts.createSourceFile(entry, readFileSync(join("src", entry), "utf8"), ts.ScriptTarget.Latest, true, entry.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      const text = ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isJsxText(node) ? node.text
        : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((span, index) => `{${index}}${span.literal.text}`).join("") : "";
      if (THAI.test(text) && !NOT_TEXT.has(text)) {
        const sample = text.replace(/\{(\d+)\}/g, (_all, index) => String(Number(index) + 2));
        if ([translate(sample, "en"), translate(sample, "zh")].some((result) => THAI.test(result.replaceAll("เลขห้อง", "")))) missing.push(`${entry}: ${text}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  expect(missing).toEqual([]);
});
