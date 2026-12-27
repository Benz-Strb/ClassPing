"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { courseLabel } from "@/lib/text";
import { WEEKDAYS } from "@/lib/time";
import { ui } from "@/lib/ui";
import type { Course, Room } from "@/lib/types";
import { FileInput, Select, TimeInput } from "./controls";
import { Dialog } from "./dialog";
import { WeeklyTimetable } from "./weekly-timetable";
import { useT } from "@/lib/i18n";

interface Row {
  courseCode: string; courseName: string; section: string; teacherName: string;
  weekday: number | null; startTime: string; endTime: string; roomName: string;
}
interface Result { index: number; status: string; message: string }
const blank = (): Row => ({ courseCode: '', courseName: '', section: '', teacherName: '', weekday: null, startTime: '', endTime: '', roomName: '' });

// ไม่เลือกวิชาจะสร้างวิชาตามที่อยู่ในไฟล์
export function TimetableImport({ courses, onImported }: { courses: Course[]; onImported: () => void }) {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const endpoint = courseId ? `/courses/${courseId}/timetable` : '/teacher/timetable';
  const [warnings, setWarnings] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  // นักศึกษาที่อัปโหลดตารางไว้ก่อน ระบบเพิ่มเข้าวิชาให้แล้ว
  const [joined, setJoined] = useState(0);
  const [busy, setBusy] = useState<'read' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const saved = results.length > 0 && results.every(result => result.status !== 'failed');
  useEffect(() => {
    if (!open) return;
    let active = true;
    apiFetch<Room[]>('/rooms').then(value => { if (active) setRooms(value); })
      .catch(async cause => { const message = await handleApiError(cause, router); if (active) setError(message); });
    return () => { active = false; };
  }, [open, router]);
  function clear() {
    setFile(null); setRows([]); setResults([]); setJoined(0); setWarnings([]); setError(null);
  }
  function close() {
    if (busy) return;
    // บันทึกครบแล้ว เปิดครั้งหน้าเริ่มใหม่
    if (saved) clear();
    setOpen(false);
  }
  function update(index: number, patch: Partial<Row>) {
    setRows(value => value.map((row, i) => i === index ? { ...row, ...patch } : row));
    setResults([]);
  }
  async function read(document: File) {
    if (document.size > 10 * 1024 * 1024) { setError('ไฟล์ต้องไม่เกิน 10 MB'); return; }
    setError(null); setBusy('read'); setResults([]);
    try {
      const body = new FormData(); body.append('document', document);
      const draft = await apiFetch<{ rows: Row[]; warnings: string[] }>(`${endpoint}/preview`, { method: 'POST', body });
      setRows(draft.rows); setWarnings(draft.warnings);
    } catch (cause) { setError(await handleApiError(cause, router)); }
    finally { setBusy(null); }
  }
  async function save() {
    setBusy('save'); setError(null);
    try {
      const response = await apiFetch<{ results: Result[]; joined: number }>(`${endpoint}/import`, { method: 'POST', body: JSON.stringify({ rows }) });
      setResults(response.results); setJoined(response.joined);
      onImported();
    } catch (cause) { setError(await handleApiError(cause, router)); }
    finally { setBusy(null); }
  }
  return (
    <>
      <button type="button" className={ui.btnSecondary} onClick={() => setOpen(true)}>{t("อัปโหลดตารางเรียน")}</button>
      <Dialog wide open={open} title={t("อัปโหลดตารางเรียน")} onClose={close}>
        <div className="grid min-w-0 gap-5">
          {courses.length > 0 && (
            <label className={ui.fieldLabel}>
              {t("นำเข้าไปที่")}
              <Select value={courseId} disabled={!!busy} onChange={event => { setCourseId(event.target.value); clear(); }}>
                <option value="">{t("ใช้รหัสวิชาและกลุ่มในไฟล์")}</option>
                {courses.map(course => <option key={course.id} value={course.id}>{t(courseLabel(course))} {course.name}</option>)}
              </Select>
              {!courseId && <span className="text-sm font-normal text-cp-muted">{t("วิชาที่ยังไม่มีจะสร้างให้ วิชาที่มีแล้วจะเพิ่มเฉพาะคาบใหม่")}</span>}
            </label>
          )}
          <FileInput key={courseId} aria-label={t("ไฟล์ตารางเรียน")} fileName={file?.name} hint={t("PDF, JPG หรือ PNG ไม่เกิน 10 MB")} accept="application/pdf,image/jpeg,image/png" disabled={!!busy} onChange={event => {
            const selected = event.target.files?.[0];
            if (!selected) return;
            clear(); setFile(selected);
            void read(selected);
          }} />
          {error && <p role="alert">{t(error)}</p>}
          {file && !busy && error && !rows.length && <button type="button" className={`${ui.btnSecondary} justify-self-start`} onClick={() => void read(file)}>{t("อ่านไฟล์อีกครั้ง")}</button>}
          {busy && <p role="status">{t(busy === 'read' ? 'กำลังอ่านไฟล์ รอสักครู่...' : 'กำลังบันทึก...')}</p>}
          {warnings.map(warning => <p className="text-sm text-cp-warning" key={warning}>{t(warning)}</p>)}
          <WeeklyTimetable title={t("ภาพตัวอย่างก่อนบันทึก")} rows={rows} />
          {results.some(item => item.status === 'failed') && <p role="alert">{t("บางคาบยังไม่บันทึก แก้รายการด้านล่างแล้วบันทึกอีกครั้ง")}</p>}
          {results.length > 0 && joined > 0 && <p role="status">{t(`เพิ่มนักศึกษาที่ตารางเรียนตรงกันให้แล้ว ${joined} คน`)}</p>}
          {rows.length > 0 && <h3 className="text-lg">{t(`ตรวจก่อนบันทึก ${rows.length} คาบ`)}</h3>}
          {rows.map((row, index) => {
            const result = results.find(item => item.index === index);
            return (
              <fieldset key={index} disabled={!!busy} className="min-w-0 border-t border-cp-border pt-4">
                <legend className="sr-only">{t(`คาบที่ ${index + 1}`)}</legend>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className={ui.fieldLabel}>{t("รหัสวิชา")}<input value={row.courseCode} onChange={e => update(index, { courseCode: e.target.value })} /></label>
                  <label className={ui.fieldLabel}>{t("กลุ่ม")}<input value={row.section} onChange={e => update(index, { section: e.target.value })} /></label>
                  {!courseId && <label className={`${ui.fieldLabel} col-span-2`}>{t("ชื่อวิชา")}<input value={row.courseName} onChange={e => update(index, { courseName: e.target.value })} /></label>}
                  <label className={ui.fieldLabel}>{t("วัน")}<Select value={row.weekday ?? ''} onChange={e => update(index, { weekday: e.target.value === '' ? null : Number(e.target.value) })}><option value="">{t("เลือกวัน")}</option>{WEEKDAYS.map((day, n) => <option key={day} value={n}>{t(day)}</option>)}</Select></label>
                  <label className={ui.fieldLabel}>{t("ห้อง")}<Select value={row.roomName} onChange={e => update(index, { roomName: e.target.value })}>
                    <option value="">{t("เลือกห้อง")}</option>
                    {row.roomName && !rooms.some(room => room.name === row.roomName) && <option value={row.roomName}>{t(`${row.roomName} (ยังไม่มีห้องนี้)`)}</option>}
                    {rooms.map(room => <option key={room.id} value={room.name}>{room.name}</option>)}
                  </Select></label>
                  <label className={ui.fieldLabel}>{t("เวลาเริ่ม")}<TimeInput value={row.startTime} onChange={e => update(index, { startTime: e.target.value })} /></label>
                  <label className={ui.fieldLabel}>{t("เวลาจบ")}<TimeInput value={row.endTime} onChange={e => update(index, { endTime: e.target.value })} /></label>
                </div>
                <div className="mt-2 flex min-h-10 flex-wrap items-center justify-between gap-2">
                  <p role="status" className={result?.status === 'failed' ? '!text-cp-danger' : '!text-cp-success'}>{t(result?.message ?? "")}</p>
                  <button type="button" aria-label={t(`ลบแถว ${index + 1}`)} onClick={() => { setRows(value => value.filter((_, i) => i !== index)); setResults([]); }} className={`${ui.link} -mr-2.5`} data-tone="quiet">{t("ลบแถว")}</button>
                </div>
              </fieldset>
            );
          })}
          <div className="flex flex-wrap justify-between gap-2.5">
            <button type="button" disabled={!!busy || rows.length >= 100} className={ui.btnSecondary} onClick={() => { setRows(value => [...value, blank()]); setResults([]); }}>{t("เพิ่มแถว")}</button>
            <div className="flex flex-wrap gap-2.5">
              {results.length > 0 && <Link className={ui.btnSecondary} href="/courses" onClick={close}>{t("ดูรายวิชาของฉัน")}</Link>}
              <button type="button" disabled={!!busy || !rows.length || saved} className={ui.btnPrimary} onClick={() => void save()}>{t(courseId ? "ยืนยันและบันทึกตาราง" : "ยืนยันสร้างวิชาและบันทึกคาบ")}</button>
            </div>
          </div>
        </div>
      </Dialog>
    </>
  );
}
