export interface DocumentDetails {
  facility: string;
  documentDate: string;
  leaveStartDate: string;
  leaveEndDate: string;
}
export const EMPTY_DOCUMENT_DETAILS: DocumentDetails = {
  facility: '', documentDate: '', leaveStartDate: '', leaveEndDate: '',
};
export interface LeaveDraft {
  text: string;
  reason: string;
  documentDetails: DocumentDetails;
  missingFields: string[];
  warnings?: string[];
  // mismatch คือชื่อในเอกสารไม่ตรงกับบัญชี API ไม่รับใบนี้
  nameCheck?: 'match' | 'mismatch' | 'unknown';
}
export const DOCUMENT_FIELDS = [
  ['facility', 'สถานพยาบาล'],
  ['documentDate', 'วันที่ออกเอกสาร'],
  ['leaveStartDate', 'วันเริ่มลา'],
  ['leaveEndDate', 'วันสิ้นสุดลา'],
] as const;

import { shortDate } from "./agenda";
import { formatBuddhistDate, inDays, parseFilterDate, type DayRange } from "./attendance";
import { File } from "expo-file-system";
import { apiFetch } from "./api";
import type { LeaveRequest, LeaveSession } from "./types";

const LEAVE_TIMEOUT_MS = 120_000;

export const LEAVE_STATUS_LABEL = {
  pending: "รอตรวจ",
  approved: "อนุมัติแล้ว",
  rejected: "ไม่อนุมัติ",
} as const;

export const OCR_STATUS_LABEL = {
  pending: "กำลังอ่านข้อความ",
  completed: "อ่านข้อความแล้ว",
  failed: "อ่านข้อความไม่สำเร็จ กรุณารออาจารย์ตรวจหลักฐาน",
} as const;

export interface LeaveFilter {
  status: LeaveRequest["status"] | "all";
  courseId: string | null;
  // วันที่ของคาบที่ลา ไม่ใช่วันที่ส่งคำขอ
  days: DayRange | null;
}
export const NO_LEAVE_FILTER: LeaveFilter = { status: "all", courseId: null, days: null };

export const filterLeaves = (requests: LeaveRequest[], { status, courseId, days }: LeaveFilter) =>
  requests.filter(({ status: is, session }) =>
    (status === "all" || is === status) && (!courseId || session.courseId === courseId) && inDays(session.onDate, days));

// วันที่ส่งตามเวลาไทย
export const sentOn = (createdAt: string) => new Date(Date.parse(createdAt) + 7 * 3_600_000).toISOString().slice(0, 10);

export function formatLeaveSession(session: LeaveSession) {
  const section = session.section ? ` กลุ่ม ${session.section}` : "";
  const room = session.roomName ? ` · ${session.roomName.startsWith('ห้อง') ? '' : 'ห้อง '}${session.roomName}` : "";
  // แอนดรอยด์ใส่ปีเป็น ค.ศ. ให้ จึงเขียนวันที่เอง
  const startsAt = `${formatBuddhistDate(session.onDate)} ${bangkokClock(session.startsAt)}`;
  const cancelled = session.cancelled ? "\nคาบนี้ถูกลบแล้ว" : "";
  return `${session.courseCode}${section} · ${session.courseName}\n${startsAt}${room}${cancelled}`;
}

const bangkokClock = (at: string) => new Date(Date.parse(at) + 7 * 3_600_000).toISOString().slice(11, 16);
export const sessionDay = (session: LeaveSession) => shortDate(session.onDate);
export const sessionHours = (session: LeaveSession) => `${bangkokClock(session.startsAt)}–${bangkokClock(session.endsAt)}`;

export type DocumentDateKey = Exclude<keyof DocumentDetails, "facility">;

// เปลี่ยนวันเริ่มไปหลังวันสิ้นสุดหรือล้างวันเริ่ม วันสิ้นสุดเดิมใช้ไม่ได้แล้ว
export function setDocumentDate(details: DocumentDetails, key: DocumentDateKey, day: string): DocumentDetails {
  const next = { ...details, [key]: day };
  if (key === "leaveStartDate" && next.leaveEndDate && (!day || day > next.leaveEndDate)) next.leaveEndDate = "";
  return next;
}

// วันที่ที่อ่านมาผิดรูปแบบขึ้นในปฏิทินไม่ได้ ปล่อยว่างให้เลือกเอง
export function readableDetails(details: DocumentDetails): DocumentDetails {
  const day = (text: string) => { const date = parseFilterDate(text); return date.ok ? date.value ?? "" : ""; };
  return { facility: details.facility, documentDate: day(details.documentDate), leaveStartDate: day(details.leaveStartDate), leaveEndDate: day(details.leaveEndDate) };
}

// เติมเฉพาะช่องที่ยังว่าง API ไม่รับวันสิ้นสุดที่ไม่มีวันเริ่มหรืออยู่ก่อนวันเริ่ม
export function fillDetails(current: DocumentDetails, read: DocumentDetails): DocumentDetails {
  const readable = readableDetails(read);
  const next = { ...readable };
  for (const [key] of DOCUMENT_FIELDS) next[key] = current[key] || readable[key];
  if (!next.leaveStartDate || next.leaveEndDate < next.leaveStartDate) next.leaveEndDate = "";
  return next;
}

// วันที่ที่นักศึกษากรอกรับทั้ง พ.ศ. และ ค.ศ. ส่งให้ API เป็น ค.ศ.
export function normalizeDocumentDates(
  details: DocumentDetails,
): { ok: true; value: DocumentDetails } | { ok: false; message: string } {
  const value = { ...details, facility: details.facility.trim() };
  for (const [key, label] of DOCUMENT_FIELDS) {
    if (key === "facility") continue;
    const date = parseFilterDate(details[key]);
    if (!date.ok) return { ok: false, message: `${label}: ${date.message}` };
    value[key] = date.value ?? "";
  }
  return { ok: true, value };
}

// คาบที่ไม่อยู่ในวันลา ไม่มีวันสิ้นสุดนับเป็นลาวันเดียว ไม่บอกวันลาเลยเทียบไม่ได้
export const outsideLeave = <T extends { onDate: string }>({ leaveStartDate: from, leaveEndDate }: DocumentDetails, sessions: T[]) =>
  from ? sessions.filter(({ onDate }) => onDate < from || onDate > (leaveEndDate || from)) : [];

// คำขอที่ยังไม่ถูกปฏิเสธครอบคลุมทุกคาบที่เลือกแล้ว แปลว่าส่งถึงแล้ว
export function coversSessions(
  requests: Pick<LeaveRequest, "status" | "sessionId">[],
  sessionIds: string[],
): boolean {
  const active = new Set(requests.filter((request) => request.status !== "rejected").map((request) => request.sessionId));
  return sessionIds.length > 0 && sessionIds.every((id) => active.has(id));
}

export async function submitLeave(
  sessionIds: string[],
  reason: string,
  evidence: { uri: string; fileName: string },
  documentDetails: DocumentDetails = EMPTY_DOCUMENT_DETAILS,
) {
  const form = new FormData();
  if (sessionIds.length === 1) {
    form.append("sessionId", sessionIds[0]);
  } else {
    form.append("sessionIds", JSON.stringify(sessionIds));
  }
  form.append("reason", reason);
  form.append("documentDetails", JSON.stringify(documentDetails));
  form.append("evidence", new File(evidence.uri));
  // ชื่อที่ติดไปกับไฟล์เป็นชื่อในแคช และชื่อไทยถูกแปลงเป็นรหัส จึงส่งชื่อจริงแยก
  form.append("fileName", evidence.fileName);
  return apiFetch<{
    id: string;
    status: "pending";
    ocrStatus: "pending" | "completed" | "failed";
  }>("/leave-requests", { method: "POST", body: form }, LEAVE_TIMEOUT_MS);
}

export async function previewLeave(sessionId: string, evidenceUri: string) {
  const form = new FormData();
  form.append("sessionId", sessionId);
  form.append("evidence", new File(evidenceUri));
  return apiFetch<LeaveDraft>(
    "/leave-requests/preview",
    { method: "POST", body: form },
    LEAVE_TIMEOUT_MS,
  );
}
