"use client";

import { WeeklyTimetable } from "./weekly-timetable";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { WEEKDAYS } from "@/lib/time";
import { ui } from "@/lib/ui";
import type { Course, Room } from "@/lib/types";

interface Row {
  courseCode: string; courseName: string; section: string; teacherName: string;
  weekday: number | null; startTime: string; endTime: string; roomName: string;
}
interface Result { index: number; status: string; message: string }
const blank = (): Row => ({ courseCode: '', courseName: '', section: '', teacherName: '', weekday: null, startTime: '', endTime: '', roomName: '' });

export function TimetableImport({ courses = [], onImported, onBusyChange }: { onBusyChange?: (busy: boolean) => void; courses?: Course[]; onImported?: () => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [courseId, setCourseId] = useState('');
  const [rooms, setRooms] = useState<Room[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const endpoint = courseId ? `/courses/${courseId}/timetable` : '/teacher/timetable';
  const [warnings, setWarnings] = useState<string[]>([]);
  const [results, setResults] = useState<Result[]>([]);
  const [busy, setBusy] = useState<'read' | 'save' | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { onBusyChange?.(!!busy); }, [busy, onBusyChange]);
  useEffect(() => {
    if (!open) return;
    let active = true;
    apiFetch<Room[]>('/rooms').then(value => { if (active) setRooms(value); })
      .catch(async cause => { const message = await handleApiError(cause, router); if (active) setError(message); });
    return () => { active = false; };
  }, [open, router]);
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
      const response = await apiFetch<{ results: Result[] }>(`${endpoint}/import`, { method: 'POST', body: JSON.stringify({ rows }) });
      setResults(response.results);
      onImported?.();
    } catch (cause) { setError(await handleApiError(cause, router)); }
    finally { setBusy(null); }
  }
  if (!open) return <button type="button" className={ui.btnSecondary} onClick={() => setOpen(true)}>อัปโหลดตารางเรียน</button>;
  return <section className={`${ui.surface} space-y-4`} aria-label="นำเข้าตารางเรียน">
    <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><h2>อัปโหลดตารางเรียน</h2><button type="button" disabled={!!busy} className={ui.btnSecondarySm} onClick={() => setOpen(false)}>ปิด</button></div>
    <p className="text-sm leading-relaxed text-cp-muted">เลือก PDF, JPG หรือ PNG ไม่เกิน 10 MB ระบบจะอ่านไฟล์ทันที ตรวจแก้ข้อมูลก่อนยืนยัน</p>
    {courses.length > 0 && <label className={ui.fieldLabel}>วิธีนำเข้า
      <select value={courseId} disabled={!!busy} onChange={event => {
        setCourseId(event.target.value); setFile(null); setRows([]); setResults([]); setWarnings([]); setError(null);
      }}>
        <option value="">สร้างหรือใช้วิชาเดิมตามรหัสและกลุ่ม</option>
        {courses.map(course => <option key={course.id} value={course.id}>{course.code} · {course.name} {course.section}</option>)}
      </select>
    </label>}
    {!courseId && <p className={ui.feedback}>สร้างวิชาในบัญชีของคุณเท่านั้น รหัสและกลุ่มที่มีอยู่แล้วจะเพิ่มเฉพาะคาบใหม่ หากยังไม่มีห้องในระบบ จะสร้างวิชาไว้ให้เพิ่มคาบภายหลัง</p>}
    <label className={ui.fieldLabel}>ไฟล์ตารางเรียน
      <input key={courseId} type="file" accept="application/pdf,image/jpeg,image/png" disabled={!!busy} onChange={event => {
        const selected = event.target.files?.[0];
        if (!selected) return;
        setFile(selected); setRows([]); setResults([]); setWarnings([]); setError(null);
        void read(selected);
      }} />
    </label>
    {file && !busy && error && !rows.length && <button className={ui.btnSecondary} onClick={() => void read(file)}>อ่านไฟล์อีกครั้ง</button>}
    {error && <p role="alert" className={ui.feedback}>{error}</p>}
    {busy && <p role="status" className="text-xs text-cp-muted">{busy === 'read' ? 'กำลังอ่านข้อความ กรุณารอสักครู่' : 'กำลังบันทึกตาราง'}</p>}
    {warnings.map(warning => <p className="text-xs text-cp-muted" key={warning}>{warning}</p>)}
    <WeeklyTimetable title="ภาพตัวอย่างก่อนบันทึก" rows={rows} />
    {results.some(item => item.status === 'failed') && <p role="alert" className={ui.feedback}>ภาพตัวอย่างรวมคาบที่ยังไม่บันทึก ตรวจรายการที่แจ้งปัญหาด้านล่างแล้วบันทึกอีกครั้ง</p>}
    {rows.length > 0 && <h3 className="font-semibold">ตรวจสอบก่อนบันทึก · {rows.length} คาบ</h3>}
    {rows.map((row, index) => {
      const result = results.find(item => item.index === index);
      return <fieldset key={index} disabled={!!busy} className="@container min-w-0 rounded-xl border border-cp-border p-3">
        <legend className="px-2 text-sm font-medium text-cp-action">คาบที่ {index + 1}</legend>
        <div className="grid grid-cols-2 gap-3 @lg:grid-cols-4">
          <label className={ui.fieldLabel}>รหัสวิชา<input value={row.courseCode} onChange={e => update(index, { courseCode: e.target.value })} /></label>
          <label className={ui.fieldLabel}>กลุ่ม<input value={row.section} onChange={e => update(index, { section: e.target.value })} /></label>
          {!courseId && <label className={`${ui.fieldLabel} col-span-2`}>ชื่อวิชา<input value={row.courseName} onChange={e => update(index, { courseName: e.target.value })} /></label>}
          <label className={ui.fieldLabel}>วัน<select value={row.weekday ?? ''} onChange={e => update(index, { weekday: e.target.value === '' ? null : Number(e.target.value) })}><option value="">เลือกวัน</option>{WEEKDAYS.map((day, n) => <option key={day} value={n}>{day}</option>)}</select></label>
          <label className={ui.fieldLabel}>ห้อง<select value={row.roomName} onChange={e => update(index, { roomName: e.target.value })}>
            <option value="">เลือกห้อง</option>
            {row.roomName && !rooms.some(room => room.name === row.roomName) && <option value={row.roomName}>{row.roomName} (ตรวจสอบห้อง)</option>}
            {rooms.map(room => <option key={room.id} value={room.name}>{room.name}</option>)}
          </select></label>
          {(['startTime', 'endTime'] as const).map((key, i) => <label key={key} className={ui.fieldLabel}>{i ? 'เวลาจบ' : 'เวลาเริ่ม'}<input type="time" value={row[key]} onChange={e => update(index, { [key]: e.target.value })} /></label>)}
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p role="status" className={result?.status === 'failed' ? 'text-sm text-cp-danger' : 'text-sm text-cp-success'}>{result?.message}</p>
          <button type="button" aria-label={`ลบแถว ${index + 1}`} onClick={() => { setRows(value => value.filter((_, i) => i !== index)); setResults([]); }} className={ui.btnDangerSm}>ลบแถว</button>
        </div>
      </fieldset>;
    })}
    <div className="flex flex-wrap gap-3">
      <button type="button" disabled={!!busy || rows.length >= 100} className="rounded-lg border px-4 py-2" onClick={() => { setRows(value => [...value, blank()]); setResults([]); }}>เพิ่มแถว</button>
      <button type="button" disabled={!!busy || !rows.length || results.length > 0 && results.every(result => result.status !== 'failed')} className={ui.btnPrimary} onClick={() => void save()}>{courseId ? "ยืนยันและบันทึกตาราง" : "ยืนยันสร้างวิชาและบันทึกคาบ"}</button>
      {results.length > 0 && <Link className={ui.btnSecondary} href="/courses">ดูรายวิชาของฉัน</Link>}
    </div>
  </section>;
}
