"use client";

import Link from "next/link";
import { DeleteCourseButton } from "@/components/delete-course-button";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { AdminUser, Course } from "@/lib/types";

const EMPTY = { code: "", name: "", section: "", teacherId: "" };
export default function AdminCoursesPage() {
  const router = useRouter();
  const [data, setData] = useState<{ courses: Course[]; users: AdminUser[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([apiFetch<Course[]>("/courses"), apiFetch<AdminUser[]>("/admin/users")])
      .then(([courses, users]) => { if (!cancelled) setData({ courses, users }); })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setError(message); });
    return () => { cancelled = true; };
  }, [router]);
  async function save(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError(null); setStatus("");
    try {
      const course = await apiFetch<Course>(editing ? `/courses/${editing}` : "/courses", { method: editing ? "PATCH" : "POST", body: JSON.stringify(form) });
      setData((current) => current && ({ ...current, courses: [...current.courses.filter((item) => item.id !== course.id), course].sort((a, b) => a.code.localeCompare(b.code)) }));
      setStatus(editing ? "แก้ไขรายวิชาแล้ว" : "เพิ่มรายวิชาแล้ว");
      setEditing(null); setForm(EMPTY);
    } catch (value) { setError(await handleApiError(value, router)); }
    finally { setSaving(false); }
  }
  return <section className="space-y-5 cp-enter" aria-labelledby="admin-courses-title">
    <div className={ui.pageHeader}>
      <div>
        <h2 id="admin-courses-title">รายวิชาและผู้สอน</h2>
        <p className="mt-1 text-sm text-cp-muted">จัดการกลุ่มเรียน มอบหมายอาจารย์ และแก้ตารางเรียนแทนอาจารย์</p>
      </div>
      {data && <span className={badgeClass("info")}>{data.courses.length} รายวิชา</span>}
    </div>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status" className={badgeClass("success")}>{status}</p>}
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]">
      <div>{!data ? !error && <p role="status" className={ui.feedback}>กำลังโหลดรายวิชา...</p> : !data.courses.length ? <p className={ui.feedback}>ยังไม่มีรายวิชา</p> :
        <ul className="divide-y divide-cp-border overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm">{data.courses.map((course) => {
          const teacher = data.users.find((user) => user.id === course.teacherId);
          return <li key={course.id} className="space-y-3 p-5 hover:bg-cp-surface-subtle">
            <div className="flex flex-wrap items-center gap-2">
              <span className={ui.codePill}>{course.code}</span>
              <h3 className="font-semibold text-cp-ink">{course.name}</h3>
            </div>
            <p className="text-sm text-cp-muted">
              กลุ่ม {course.section || "—"} · ผู้สอน {teacher?.fullName || teacher?.email || "ไม่พบบัญชีผู้สอน"}
              {teacher && teacher.role !== "teacher" && (
                <span className="ml-1 font-medium text-cp-warning">(บทบาทบัญชีไม่ใช่อาจารย์ กรุณามอบหมายใหม่)</span>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <button disabled={saving} className={ui.btnSecondarySm} onClick={() => { setEditing(course.id); setForm({ code: course.code, name: course.name, section: course.section ?? "", teacherId: teacher?.role === "teacher" ? teacher.id : "" }); setStatus(""); codeInput.current?.focus(); }}>แก้ไขรายวิชา</button>
              <Link href={`/courses/${course.id}/schedule`} className={ui.btnSecondarySm}>ตารางเรียน</Link>
              <Link href={`/courses/${course.id}/students`} className={ui.btnSecondarySm}>นักศึกษา</Link>
              <DeleteCourseButton course={course} disabled={saving} onError={setError} onDeleted={() => { setData(value => value ? { ...value, courses: value.courses.filter(item => item.id !== course.id) } : null); if (editing === course.id) { setEditing(null); setForm(EMPTY); } setStatus(`ลบวิชา ${course.code} แล้ว`); }} />
            </div>
          </li>;
        })}</ul>}
      </div>
      <form onSubmit={save} className={`${ui.surface} space-y-4`}>
        <h3 className="text-lg font-semibold text-cp-ink">{editing ? "แก้ไขรายวิชา" : "เพิ่มรายวิชา"}</h3>
        <fieldset disabled={saving || !data} className="space-y-3.5 disabled:opacity-60">
          <label className={ui.fieldLabel}><span>รหัสวิชา</span><input ref={codeInput} required maxLength={30} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} placeholder="เช่น CS101" /></label>
          <label className={ui.fieldLabel}><span>ชื่อวิชา</span><input required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="ชื่อรายวิชา" /></label>
          <label className={ui.fieldLabel}><span>กลุ่มเรียน</span><input maxLength={30} value={form.section} onChange={(event) => setForm({ ...form, section: event.target.value })} placeholder="เช่น 01" /></label>
          <label className={ui.fieldLabel}><span>อาจารย์ผู้สอน</span><select required value={form.teacherId} onChange={(event) => setForm({ ...form, teacherId: event.target.value })}>
            <option value="">เลือกอาจารย์</option>{data?.users.filter((user) => user.role === "teacher").map((user) => <option key={user.id} value={user.id}>{user.fullName || user.email}</option>)}
          </select></label>
          {data && !data.users.some((user) => user.role === "teacher") && <p className={badgeClass("warning")}>ยังไม่มีบัญชีอาจารย์ กรุณาตรวจบทบาทที่หน้าผู้ใช้ก่อน</p>}
          <div className="flex flex-wrap gap-2.5 pt-1"><button className="action-filled flex-1 rounded-lg px-4 py-2 text-sm">{saving ? "กำลังบันทึก..." : "บันทึก"}</button>
            {editing && <button type="button" onClick={() => { setEditing(null); setForm(EMPTY); }} className={ui.btnSecondary}>ยกเลิก</button>}</div>
        </fieldset>
      </form>
    </div>
  </section>;
}
