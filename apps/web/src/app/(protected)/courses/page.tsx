"use client";

import Link from "next/link";
import { notify } from "@/components/notifications";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { Course, Me } from "@/lib/types";
import { RetryButton } from "@/components/retry-button";
import { TimetableImport } from "@/components/timetable-import";
import { DeleteCourseButton } from "@/components/delete-course-button";

export default function CoursesPage() {
  const router = useRouter();
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ code: "", name: "", section: "" });
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [version, setVersion] = useState(0);

  useEffect(() => {
    Promise.all([apiFetch<Course[]>("/courses"), apiFetch<Me>("/me")])
      .then(([rows, me]) => {
        if (me.role === "admin") router.replace("/admin/courses");
        else setCourses(rows);
      })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [router, version]);

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await apiFetch<Course>(editing ? `/courses/${editing}` : "/courses", { method: editing ? "PATCH" : "POST", body: JSON.stringify(form) });
      notify(`${editing ? "แก้ไข" : "สร้าง"}วิชา ${form.code} แล้ว`);
      setEditing(null);
      setForm({ code: "", name: "", section: "" });
      setVersion((v) => v + 1);
    } catch (e) {
      setError(await handleApiError(e, router));
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex flex-col gap-6 xl:h-full xl:overflow-hidden cp-enter">
      <header className={`${ui.pageHeader} shrink-0`}>
        <div>
          <h1>รายวิชาของฉัน</h1>
          <p className="mt-1 text-sm text-cp-muted">จัดการรายวิชา ตารางเรียน รายชื่อนักศึกษา และการเช็คชื่อ</p>
        </div>
        {courses && <span className={badgeClass("info")}>{courses.length} รายวิชา</span>}
      </header>

      {error && <p role="alert">{error}</p>}

      <div className="grid items-start gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1fr)_340px] xl:items-stretch xl:overflow-hidden">
        <div className="grid min-w-0 gap-6 xl:min-h-0 xl:content-start xl:overflow-y-auto xl:overscroll-y-contain">
          <section className={ui.surface} aria-labelledby="my-courses-title">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
              <h2 id="my-courses-title">รายวิชา</h2>
              <span className="text-xs font-medium text-cp-muted">{courses ? `${courses.length} รายวิชา` : ""}</span>
            </div>
            {courses === null ? (
              error ? <RetryButton /> : <p role="status" className={ui.feedback}>กำลังโหลดรายวิชา...</p>
            ) : courses.length === 0 ? (
              <p className={ui.feedback}>ยังไม่มีวิชา</p>
            ) : (
              <ul className="divide-y divide-cp-border">
                {courses.map((course) => (
                  <li key={course.id} className="grid grid-cols-1 items-center gap-3 rounded-[10px] px-2 hover:bg-cp-surface-subtle max-sm:gap-0 max-sm:pb-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <Link
                      href={`/courses/${course.id}/students`}
                      className="grid min-h-12 grid-cols-[72px_minmax(0,1fr)_16px] items-center gap-2.5 py-4.5 px-1 text-cp-ink no-underline sm:grid-cols-[88px_minmax(0,1fr)_auto] sm:gap-4"
                    >
                      <span className={ui.codePill}>{course.code}</span>
                      <span className="grid gap-0.5 min-w-0">
                        <h2 className="text-base font-semibold text-cp-ink [overflow-wrap:anywhere]">{course.name}</h2>
                        {course.section && <small className="text-xs text-cp-muted">กลุ่ม {course.section}</small>}
                      </span>
                      <span className="text-xl text-cp-action" aria-hidden="true">&rsaquo;</span>
                    </Link>
                    <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                      <button className={ui.btnSecondarySm} disabled={saving} aria-label={`แก้ไขวิชา ${course.code}`} onClick={() => {
                        setEditing(course.id);
                        setForm({ code: course.code, name: course.name, section: course.section ?? "" });
                        document.getElementById("course-code")?.focus();
                      }}>แก้ไข</button>
                      <Link href={`/courses/${course.id}/checkin`} className={ui.btnSecondarySm}>
                        เช็คชื่อ
                      </Link>
                      <DeleteCourseButton
                        course={course}
                        onDeleted={() => {
                          setCourses(value => value?.filter(item => item.id !== course.id) ?? null);
                          if (editing === course.id) {
                            setEditing(null);
                            setForm({ code: "", name: "", section: "" });
                          }
                        }}
                        onError={setError}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside
          className="grid min-w-0 gap-5 sm:grid-cols-2 xl:min-h-0 xl:grid-cols-1 xl:content-start xl:overflow-y-auto xl:overscroll-y-contain"
          aria-label="เครื่องมือรายวิชา"
        >
          <section className={ui.surface}>
            <h2 className="mb-3">งานที่ต้องตรวจ</h2>
            <Link href="/leave/review" className={ui.toolLink}>
              <span>ตรวจคำขอลา</span>
              <span aria-hidden="true" className="text-cp-action">&rsaquo;</span>
            </Link>
            <Link href="/live" className={ui.toolLink}>
              <span>คาบเรียนและกล้อง</span>
              <span aria-hidden="true" className="text-cp-action">&rsaquo;</span>
            </Link>
          </section>

          <section className={`${ui.surface} space-y-4`}>
            <div>
              <h2>{editing ? "แก้ไขวิชา" : "สร้างวิชา"}</h2>
              <p className="mt-1 text-[13.5px] leading-relaxed text-cp-muted">เพิ่มรายวิชาใหม่หรือนำเข้าตารางจากเอกสาร</p>
            </div>
            {courses && <TimetableImport courses={courses} onImported={() => setVersion(v => v + 1)} />}
            <form onSubmit={create} className="space-y-4 border-t border-cp-border pt-3">
              <div className="grid gap-3">
                <label className={ui.fieldLabel}>
                  <span>รหัสวิชา</span>
                  <input
                    required
                    id="course-code"
                    aria-label="รหัสวิชา"
                    placeholder="รหัสวิชา เช่น CS101"
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value })}
                  />
                </label>
                <label className={ui.fieldLabel}>
                  <span>ชื่อวิชา</span>
                  <input
                    required
                    aria-label="ชื่อวิชา"
                    placeholder="ชื่อวิชา"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                  />
                </label>
                <label className={ui.fieldLabel}>
                  <span>กลุ่มเรียน</span>
                  <input
                    aria-label="กลุ่มเรียน"
                    placeholder="กลุ่มเรียน"
                    value={form.section}
                    onChange={(e) => setForm({ ...form, section: e.target.value })}
                  />
                </label>
              </div>
              <button
                disabled={saving}
                className="w-full rounded-lg action-filled px-4 py-2.5 disabled:opacity-50"
              >
                {saving ? "กำลังบันทึก..." : editing ? "บันทึกการแก้ไข" : "สร้างวิชา"}
              </button>
              {editing && <button type="button" className={ui.btnSecondary} disabled={saving} onClick={() => {
                setEditing(null); setForm({ code: "", name: "", section: "" });
              }}>ยกเลิกการแก้ไข</button>}
            </form>
          </section>
        </aside>
      </div>
    </main>
  );
}
