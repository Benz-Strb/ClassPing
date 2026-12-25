import { buildTimetableGrid, type TimetableEntry, type TimetableLook } from "../../../mobile/src/lib/timetable-grid";
import { pictureTints } from "./course-tint";

// หัวข้อที่อยู่ในภาพตาราง (สูง 56) กับที่ว่างท้ายภาพ ตัดออกเพราะหน้าต่างขยายและรูปที่บันทึกมีหัวของตัวเอง
const TOP = 56;
const BOTTOM = 24;
const PAD = 48;
const HEAD = 104;

type Grid = { xml: string; width: number; height: number };

const escapeXml = (value: string) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!);

// วาดตารางตามภาษาที่เลือก ชื่อวันภาษาอังกฤษย่อเหลือสามตัว
export function drawTable(rows: TimetableEntry[], t: (text: string) => string, look: TimetableLook = {}) {
  const grid = buildTimetableGrid(rows, undefined, undefined, { slotColors: pictureTints, ...look });
  return { ...grid, xml: grid.xml.replace(/>([^<]+)</g, (_, text: string) => `>${t(text).replace(/^(\w{3})\w*day$/, "$1")}<`) };
}

// เฉพาะตัวตาราง ใช้ในหน้าต่างขยาย
export function tableOnly({ xml, width, height }: Grid, place = "", fonts = "") {
  const tall = height - TOP - BOTTOM;
  return {
    width, height: tall,
    xml: xml.replace(/^<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" ${place} width="${width}" height="${tall}" viewBox="0 ${TOP} ${width} ${tall}" font-family="Kanit-Regular, sans-serif">${fonts}`),
  };
}

// รูปที่บันทึก มีขอบรอบ หัวบอกว่าเป็นตารางของใคร แล้วตามด้วยตาราง
export function fullPicture(grid: Grid, title: string, note: string, fonts = "") {
  const table = tableOnly(grid, `x="${PAD}" y="${PAD + HEAD}"`);
  const width = table.width + PAD * 2;
  const height = table.height + PAD * 2 + HEAD;
  const size = Math.min(40, Math.floor(table.width / (title.length * 0.62)));
  return {
    width, height,
    xml: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Kanit-Regular, sans-serif">${fonts}<rect width="${width}" height="${height}" fill="#FFFFFF"/>`
      + `<text x="${PAD}" y="${PAD + 34}" font-size="${size}" font-weight="600" fill="#162A3E">${escapeXml(title)}</text>`
      + `<text x="${PAD}" y="${PAD + 74}" font-size="22" fill="#4A6076">${escapeXml(note)}</text>${table.xml}`
      + `<rect x="${PAD}" y="${PAD + HEAD}" width="${table.width}" height="${table.height}" fill="none" stroke="#C9DCF1" stroke-width="2"/></svg>`,
  };
}

export const svgUrl = (xml: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;

const dataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

let fonts: Promise<string> | null = null;

// ภาพ SVG ใช้ฟอนต์ของหน้าเว็บไม่ได้ ต้องฝังไปในภาพ โหลดไม่ได้ก็ใช้ฟอนต์ของเครื่องแทน
export function pictureFonts() {
  fonts ??= Promise.all([400, 600].map(async (weight) => {
    const response = await fetch(`/fonts/Kanit-${weight}.ttf`);
    if (!response.ok) throw new Error();
    return `@font-face{font-family:Kanit-Regular;font-weight:${weight};src:url(${await dataUrl(await response.blob())})}`;
  })).then((faces) => `<style>${faces.join("")}</style>`).catch(() => { fonts = null; return ""; });
  return fonts;
}

// คมเป็นสองเท่า แต่ไม่เกินขนาดที่เบราว์เซอร์มือถือวาดได้
export const pictureScale = (width: number, height: number) => Math.min(2, Math.sqrt(16_000_000 / (width * height)));

export async function toPng({ xml, width, height }: Grid) {
  const image = new Image();
  image.src = svgUrl(xml);
  await image.decode();
  const scale = pictureScale(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error();
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error();
  return blob;
}
