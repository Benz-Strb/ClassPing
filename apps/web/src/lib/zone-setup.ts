// ตั้งโซนของกล้องเช็คชื่อ: ชนิดข้อมูลตาม API /admin/cameras/:cameraId/... และฟังก์ชันล้วนที่เทสต์ได้

// กรอบซูมเป็นสัดส่วน 0-1 ของภาพมุมกว้างของโซน (ขนาดภาพจริง ไม่ใช่ขนาดบนจอ)
export interface ZoneRect { x1: number; y1: number; x2: number; y2: number }
export interface ZoneZoom { name: string; preset: string; rect: ZoneRect }
export interface CameraZone { name: string; widePreset: string; zooms: ZoneZoom[] }
export interface CameraZones { restPreset: string | null; zones: CameraZone[] }

// ระหว่างแก้ ซูมที่เพิ่งเพิ่มยังไม่มีกรอบ
export interface DraftZoom { name: string; preset: string; rect: ZoneRect | null }
export interface DraftZone { name: string; widePreset: string; zooms: DraftZoom[] }
export interface DraftZones { restPreset: string | null; zones: DraftZone[] }

export interface CameraPreset { token: string; name: string }
export interface PresetList { presets: CameraPreset[] | null; reportedAt: string | null }
export type CommandStatus = "queued" | "delivered" | "done" | "error" | "expired";
export interface CommandView {
  id: string;
  type: "presets" | "goto" | "snapshot";
  preset: string | null;
  status: CommandStatus;
  error: string | null;
  createdAt: string;
}

// API ส่งคำสั่งเก่าก่อน หน้าเว็บใช้ล่าสุดก่อน (เวลาเท่ากัน ตัวที่เพิ่มทีหลังอยู่ก่อน)
export function newestFirst(commands: CommandView[]): CommandView[] {
  return [...commands].reverse().sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

// คำสั่งล่าสุดของชนิดนี้ (รับรายการเรียงล่าสุดก่อน)
export const latestOf = (commands: CommandView[], type: CommandView["type"]) => commands.find((c) => c.type === type);

// ตรงกับ API (camera-setup.service.ts)
export const MAX_ZONES = 12;
export const MAX_ZOOMS = 8;
export const MAX_NAME = 64;
// กรอบที่แคบกว่านี้ (สัดส่วนของด้าน) น่าจะลากพลาด
export const MIN_RECT_SIDE = 0.02;

export interface Point { x: number; y: number }
export interface Box { left: number; top: number; width: number; height: number }
export interface Size { width: number; height: number }

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
// ตัดเศษให้ JSON สั้นและเทียบค่าได้ตรง (ละเอียดกว่า 1 พิกเซลของภาพ 2560 px)
const round = (value: number) => Math.round(value * 10000) / 10000;

// จุดบนจอ -> สัดส่วนของภาพจริง ภาพที่แสดงแบบ contain อาจมีขอบว่าง ใช้แค่ส่วนที่เป็นเนื้อภาพ
export function toImagePoint(point: Point, box: Box, natural: Size): Point | null {
  if (!(natural.width > 0 && natural.height > 0 && box.width > 0 && box.height > 0)) return null;
  const scale = Math.min(box.width / natural.width, box.height / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  const left = box.left + (box.width - width) / 2;
  const top = box.top + (box.height - height) / 2;
  return { x: round(clamp01((point.x - left) / width)), y: round(clamp01((point.y - top) / height)) };
}

// ลากจากจุดไหนไปทางไหนก็ได้ ได้กรอบซ้ายบน -> ขวาล่าง ตัดให้อยู่ในภาพ กรอบเล็กเกินคืน null
export function rectFromDrag(start: Point, end: Point, box: Box, natural: Size): ZoneRect | null {
  const a = toImagePoint(start, box, natural);
  const b = toImagePoint(end, box, natural);
  if (!a || !b) return null;
  const rect = { x1: Math.min(a.x, b.x), y1: Math.min(a.y, b.y), x2: Math.max(a.x, b.x), y2: Math.max(a.y, b.y) };
  return rectProblem(rect) ? null : rect;
}

// กรอบที่พิมพ์ตัวเลขเอง: ต้องอยู่ใน 0-1 ซ้าย < ขวา บน < ล่าง และไม่เล็กเกิน
export function rectProblem(rect: ZoneRect): string | null {
  const values = [rect.x1, rect.y1, rect.x2, rect.y2];
  if (values.some((v) => !Number.isFinite(v) || v < 0 || v > 1)) return "ค่ากรอบต้องอยู่ระหว่าง 0-1";
  if (rect.x1 >= rect.x2) return "ซ้ายต้องน้อยกว่าขวา";
  if (rect.y1 >= rect.y2) return "บนต้องน้อยกว่าล่าง";
  if (rect.x2 - rect.x1 < MIN_RECT_SIDE || rect.y2 - rect.y1 < MIN_RECT_SIDE) return "กรอบเล็กเกินไป";
  return null;
}

const nameProblem = (value: string, what: string) => {
  const name = value.trim();
  if (!name) return `กรุณาใส่${what}`;
  if (name.length > MAX_NAME) return `${what}ยาวเกิน ${MAX_NAME} ตัว`;
  return null;
};
const presetProblem = (value: string, what: string) => {
  if (!value.trim()) return `กรุณาเลือก preset ${what}`;
  if (value.trim().length > MAX_NAME) return `preset ${what} ยาวเกิน ${MAX_NAME} ตัว`;
  return null;
};

// ตรวจก่อนบันทึก ให้เหมือนที่ API ตรวจ คืนปัญหาแรกที่เจอ
export function zonesProblem(draft: DraftZones): string | null {
  if (draft.restPreset && draft.restPreset.trim().length > MAX_NAME) return `preset พักยาวเกิน ${MAX_NAME} ตัว`;
  if (draft.zones.length > MAX_ZONES) return `ตั้งได้ไม่เกิน ${MAX_ZONES} โซน`;
  for (const [i, zone] of draft.zones.entries()) {
    const label = `โซน ${i + 1}`;
    const problem = nameProblem(zone.name, "ชื่อโซน") ?? presetProblem(zone.widePreset, "มุมกว้าง");
    if (problem) return `${label}: ${problem}`;
    if (zone.zooms.length > MAX_ZOOMS) return `${label}: ซูมได้ไม่เกิน ${MAX_ZOOMS} จุดต่อโซน`;
    for (const [j, zoom] of zone.zooms.entries()) {
      const where = `${label} ซูม ${j + 1}`;
      const bad = nameProblem(zoom.name, "ชื่อซูม") ?? presetProblem(zoom.preset, "ซูม");
      if (bad) return `${where}: ${bad}`;
      if (!zoom.rect) return `${where}: ยังไม่ได้วาดกรอบ`;
      const rect = rectProblem(zoom.rect);
      if (rect) return `${where}: กรอบไม่ถูกต้อง (${rect})`;
    }
  }
  return null;
}

// ชุดที่ส่ง PUT (ส่ง restPreset เสมอ ไม่ส่ง = ลบ preset พัก)
export function toZonesBody(draft: DraftZones): CameraZones {
  return {
    restPreset: draft.restPreset?.trim() || null,
    zones: draft.zones.map((zone) => ({
      name: zone.name.trim(),
      widePreset: zone.widePreset.trim(),
      zooms: zone.zooms.map((zoom) => ({ name: zoom.name.trim(), preset: zoom.preset.trim(), rect: zoom.rect as ZoneRect })),
    })),
  };
}
