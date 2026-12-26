export interface DocumentDetails {
  facility: string;
  documentDate: string;
  leaveStartDate: string;
  leaveEndDate: string;
}
export const DOCUMENT_FIELDS = [
  ['facility', 'สถานพยาบาล'],
  ['documentDate', 'วันที่ออกเอกสาร'],
  ['leaveStartDate', 'วันเริ่มลา'],
  ['leaveEndDate', 'วันสิ้นสุดลา'],
] as const;

export type LeaveStatus = "pending" | "approved" | "rejected";
export type OcrStatus = "pending" | "completed" | "failed";

export type LeaveSession = {
  id: string;
  courseId: string;
  courseCode: string;
  courseName: string;
  section: string | null;
  kind: "class" | "exam";
  title: string | null;
  onDate: string;
  startsAt: string;
  endsAt: string;
  roomName: string;
  cancelled: boolean;
};

export type LeaveRequest = {
  id: string;
  sessionId: string;
  session: LeaveSession;
  student: { id: string; studentId: string | null; fullName: string | null };
  reason: string;
  documentDetails?: DocumentDetails;
  status: LeaveStatus;
  reviewNote: string | null;
  ocrText: string;
  warnings?: string[];
  // เช็กชื่อคาบนี้แล้ว อนุมัติแล้วผลจะเปลี่ยนเป็นลา
  checkIn?: { status: "present" | "late"; firstSeenAt: string | null } | null;
  ocrStatus: OcrStatus;
  createdAt: string;
  attachments: { fileName: string; mime: string; size: number }[];
};

// ใบที่รอตรวจชุดเดียวกัน อ่านเอกสารถึงขั้นเดียวกัน และผลเช็กชื่อเท่าเดิม ได้ค่าเดียวกัน
export const pendingKey = (requests: LeaveRequest[]) =>
  requests.filter((request) => request.status === "pending").map((request) => `${request.id}:${request.ocrStatus}:${request.checkIn?.status ?? ""}`).sort().join();

export const STATUS_LABEL: Record<LeaveStatus, string> = {
  pending: "รอตรวจ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
};

export const OCR_STATUS_LABEL: Record<OcrStatus, string> = {
  pending: "กำลังอ่านข้อความ",
  completed: "อ่านข้อความแล้ว",
  failed: "อ่านข้อความไม่สำเร็จ กรุณาตรวจหลักฐานโดยตรง",
};

const EVIDENCE_EXTENSION: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
};

// ชื่อไฟล์มาจากนักศึกษา นามสกุลจึงต้องมาจากชนิดไฟล์ที่ระบบตรวจแล้ว ไม่ให้เซฟเป็น .html หรือ .exe ได้
export function evidenceFileName(fileName: string, mime: string) {
  const name = fileName.replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\.[a-z0-9]{1,8}$/i, "").trim();
  return `${name || "หลักฐานการลา"}.${EVIDENCE_EXTENSION[mime] ?? "bin"}`;
}

const dateTime = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Bangkok",
});

export function formatSubmittedAt(value: string) {
  return dateTime.format(new Date(value));
}
