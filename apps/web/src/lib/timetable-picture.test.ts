import { expect, test, vi } from "vitest";
import { buildTimetableGrid } from "../../../mobile/src/lib/timetable-grid";
import { drawTable, fullPicture, pictureFonts, pictureScale, tableOnly, toPng } from "./timetable-picture";

const row = { courseCode: "CE360", courseName: "บล็อกเชน", section: "511", roomName: "51106", teacherName: "ผู้สอน", weekday: 1, startTime: "09:00", endTime: "10:30" };

test("ตารางรวมเรียงวันตามที่ขอ และไม่บอกชื่อผู้สอนซ้ำทุกคาบ", () => {
  const { xml, placements } = drawTable([{ ...row, weekday: 0 }, row], (text) => text, { days: [1, 2, 3, 4, 5, 6, 0], compact: true });
  expect(placements.map((item) => item.weekday)).toEqual([1, 0]);
  expect(xml).toContain("09:00 – 10:30 ห้อง 51106");
  expect(xml).not.toContain("ผู้สอน");
});

test("รูปที่บันทึกมีหัวของตัวเองและตารางครบ ไม่เอาหัวข้อเดิมมาซ้ำ", () => {
  const grid = buildTimetableGrid([row]);
  const table = tableOnly(grid);
  expect(table.xml).toContain(`viewBox="0 56 ${grid.width} ${table.height}"`);
  const picture = fullPicture(grid, "CE360 <บล็อก>", "กลุ่ม 511");
  expect(picture.xml).toContain("CE360 &lt;บล็อก&gt;");
  expect(picture.width).toBeGreaterThan(grid.width);
  expect(picture.xml.match(/<svg/g)).toHaveLength(2);
});

test("คมสองเท่า แต่ตารางใหญ่มากไม่เกินที่มือถือวาดได้", () => {
  expect(pictureScale(1996, 1000)).toBe(2);
  const scale = pictureScale(4400, 3000);
  expect(4400 * 3000 * scale ** 2).toBeLessThanOrEqual(16_000_001);
});

test("โหลดฟอนต์ไม่ได้ก็ยังบันทึกรูปได้ และครั้งต่อไปลองโหลดใหม่", async () => {
  vi.stubGlobal("FileReader", class {
    result = "data:font/ttf;base64,AA";
    onload = () => {};
    readAsDataURL() { this.onload(); }
  });
  const fetchFont = vi.fn(async () => ({ ok: false, blob: async () => new Blob() }));
  vi.stubGlobal("fetch", fetchFont);
  expect(await pictureFonts()).toBe("");
  fetchFont.mockImplementation(async () => ({ ok: true, blob: async () => new Blob() }));
  expect(await pictureFonts()).toMatch(/^<style>@font-face.*font-weight:400.*font-weight:600.*<\/style>$/);
  await pictureFonts();
  expect(fetchFont).toHaveBeenCalledTimes(4);
  vi.unstubAllGlobals();
});

test("หัวและตารางในรูปที่บันทึกอยู่ในกรอบ ไม่ทับกัน ชื่อยาวย่อให้พอดี", () => {
  const grid = buildTimetableGrid([row]);
  const read = (title: string) => {
    const { xml, width, height } = fullPicture(grid, title, "กลุ่ม 511");
    const [name, note] = [...xml.matchAll(/<text x="(\d+)" y="(\d+)" font-size="(\d+)"/g)].map((match) => match.slice(1).map(Number));
    const [, left, top, wide, tall] = /<svg xmlns="[^"]+" x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/.exec(xml)!.map(Number);
    const frame = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="none"/.exec(xml)!.slice(1).map(Number);
    return { width, height, name, note, table: [left, top, wide, tall], frame };
  };
  const { width, height, name, note, table: [left, top, wide, tall], frame } = read("CE360");
  expect(frame).toEqual([left, top, wide, tall]);
  // ขอบรอบเท่ากันทุกด้าน หัวอยู่เหนือตาราง
  expect([width - left - wide, height - top - tall, name[0], note[0]]).toEqual([left, left, left, left]);
  expect(name[1]).toBeGreaterThan(left);
  expect(note[1]).toBeGreaterThan(name[1] + 22);
  expect(top).toBeGreaterThan(note[1]);
  expect(name[2]).toBe(40);
  const long = read("ชื่อวิชายาวมาก".repeat(12)).name[2];
  expect(long * 0.62 * 14 * 12).toBeLessThanOrEqual(wide);
});

test("บันทึกเป็น PNG ขนาดสองเท่า รอภาพพร้อมก่อนวาด วาดไม่ได้ไม่ส่งไฟล์เปล่า", async () => {
  const steps: string[] = [];
  let context: object | null = { drawImage: (_image: unknown, x: number, y: number, width: number, height: number) => steps.push(`วาด ${x} ${y} ${width} ${height}`) };
  let file: Blob | null = new Blob(["png"]);
  const canvas = { width: 0, height: 0, getContext: () => context, toBlob: (done: (blob: Blob | null) => void, type: string) => { steps.push(type); done(file); } };
  vi.stubGlobal("Image", class { src = ""; async decode() { await null; steps.push(decodeURIComponent(this.src.split(",")[1])); } });
  vi.stubGlobal("document", { createElement: () => canvas });
  const picture = { xml: "<svg/>", width: 300, height: 200 };
  expect(await toPng(picture)).toBe(file);
  expect(steps).toEqual(["<svg/>", "วาด 0 0 600 400", "image/png"]);
  file = null;
  await expect(toPng(picture)).rejects.toThrow();
  context = null;
  file = new Blob();
  await expect(toPng(picture)).rejects.toThrow();
  vi.unstubAllGlobals();
});
