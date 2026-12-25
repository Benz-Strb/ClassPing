export type CameraKind = "front" | "door" | "overview";
export interface Camera {
  id: string;
  roomId: string;
  roomName: string;
  kind: CameraKind;
  lastSeenAt: string | null;
  hasToken: boolean;
}

// กล้องที่ทำงานอยู่ถาม API ตลอด เวลาติดต่อล่าสุดบันทึกนาทีละครั้ง
const CAMERA_ONLINE_MS = 5 * 60_000;

// กล้องภาพรวมส่งแค่ภาพ ไม่ได้ติดต่อ API จึงบอกสถานะไม่ได้
export function cameraState(camera: Camera, now: number): "online" | "offline" | "unknown" {
  if (!camera.hasToken) return "unknown";
  return camera.lastSeenAt && now - Date.parse(camera.lastSeenAt) < CAMERA_ONLINE_MS ? "online" : "offline";
}

export async function readAdminText(file: File): Promise<string> {
  if (file.size > 200_000) throw new Error("ไฟล์ต้องไม่เกิน 200 KB");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
  } catch {
    throw new Error("อ่านไฟล์ไม่ได้ กรุณาบันทึกไฟล์เป็น UTF-8");
  }
}

export interface VideoView {
  viewedAt: string;
  // ดูต่อเนื่องถึงเวลานี้
  until: string;
  kind: "live" | "playback" | "download";
  viewerName: string | null;
  viewerEmail: string;
  courseCode: string;
  courseName: string;
  roomName: string;
  startsAt: string;
  endsAt: string;
  sessionKind: "class" | "exam";
  sessionTitle: string | null;
  isTeacherOfCourse: boolean;
}
