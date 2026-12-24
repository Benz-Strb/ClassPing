"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Select } from "@/components/controls";
import { CourseFields, CourseRow } from "@/components/course-list";
import { DeleteCourseButton } from "@/components/delete-course-button";
import { Dialog } from "@/components/dialog";
import { notify } from "@/components/notifications";
import { RetryButton } from "@/components/retry-button";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import type { AdminUser, Course } from "@/lib/types";
import { badgeClass, ui } from "@/lib/ui";
import { useCourseReports } from "@/lib/use-course-reports";
import { CoursesSkeleton } from "@/components/skeleton";
import { useT } from "@/lib/i18n";

const EMPTY = { code: "", name: "", section: "", teacherId: "" };

export default function AdminCoursesPage() {
  const t = useT();
  const router = useRouter();
  const [data, setData] = useRemembered<{ courses: Course[]; users: AdminUser[] }>("admin-courses");
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState(EMPTY);
  // "new" = กำลังเพิ่ม, id = กำลังแก้วิชานั้น
  const [editing, setEditing] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const { reports } = useCourseReports(data?.courses ?? null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([apiGet<Course[]>("/courses"), apiGet<AdminUser[]>("/admin/users")])
      .then(([courses, users]) => { if (!cancelled) setData({ courses, users }); })
      .catch(async (value: unknown) => { const message = await handleApiError(value, router); if (!cancelled) setError(message); });
    return () => { cancelled = true; };
  }, [router, setData]);

  const teachers = data?.users.filter((user) => user.role === "teacher") ?? [];
  const rows = (data?.courses ?? []).map((course) => ({ course, teacher: data!.users.find((user) => user.id === course.teacherId) }));
  const search = query.trim().toLowerCase();
  const shown = rows.filter(({ course, teacher }) => `${course.code} ${course.name} ${teacher?.fullName ?? ""} ${teacher?.email ?? ""}`.toLowerCase().includes(search));

  function open(course: Course | null, teacher?: AdminUser) {
    setForm(course ? { code: course.code, name: course.name, section: course.section ?? "", teacherId: teacher?.role === "teacher" ? teacher.id : "" } : EMPTY);
    setFormError(null);
    setEditing(course?.id ?? "new");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const creating = editing === "new";
    setSaving(true);
    setFormError(null);
    try {
      const course = await apiFetch<Course>(creating ? "/courses" : `/courses/${editing}`, { method: creating ? "POST" : "PATCH", body: JSON.stringify(form) });
      setData((current) => current && ({ ...current, courses: [...current.courses.filter((item) => item.id !== course.id), course].sort((a, b) => a.code.localeCompare(b.code)) }));
      notify(creating ? `เพิ่มวิชา ${course.code} แล้ว` : `แก้ไขวิชา ${course.code} แล้ว`);
      setEditing(null);
    } catch (value) {
      setFormError(await handleApiError(value, router));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className={ui.pageHeader}>
        <h1>{t("รายวิชาและตารางเรียน")}</h1>
        <div className="flex flex-wrap gap-2.5">
          {(!data || rows.length > 0) && <input type="search" className="w-60 max-sm:flex-1" placeholder={t("ค้นวิชาหรืออาจารย์")} aria-label={t("ค้นวิชาหรืออาจารย์")} value={query} onChange={(event) => setQuery(event.target.value)} />}
          <button type="button" className={ui.btnPrimary} disabled={!data} onClick={() => open(null)}>{t("เพิ่มรายวิชา")}</button>
        </div>
      </header>
      {error && <p role="alert">{t(error)}</p>}
      {!data ? (error ? <div><RetryButton /></div> : <CoursesSkeleton />)
        : rows.length === 0 ? <p className={ui.feedback}>{t("ยังไม่มีรายวิชา")}</p>
        : shown.length === 0 ? <p className={ui.feedback}>{t("ไม่พบ")}</p>
        : (
          <section className={ui.surface} aria-label={t("รายวิชาทั้งหมด")}>
            <ul className="cp-rows">
              {shown.map(({ course, teacher }) => (
                <CourseRow
                  key={course.id}
                  course={course}
                  index={data.courses.indexOf(course)}
                  href={`/courses/${course.id}/reports`}
                  report={reports[course.id]}
                  detail={
                    <>
                      {course.section && t(`กลุ่ม ${course.section}, `)}{teacher ? teacher.fullName || teacher.email : t("ไม่พบบัญชีผู้สอน")}
                      {teacher && teacher.role !== "teacher" && <span className={`${badgeClass("warning")} mt-1 ml-2 !whitespace-normal`}>{t("บัญชีนี้ไม่ใช่อาจารย์ เลือกผู้สอนใหม่")}</span>}
                    </>
                  }
                  actions={
                    <>
                      <Link href={`/courses/${course.id}/schedule`} className={ui.link}>{t("ตารางเรียน")}</Link>
                      <Link href={`/courses/${course.id}/students`} className={ui.link}>{t("นักศึกษา")}</Link>
                      <button type="button" className={ui.link} aria-label={t(`แก้ไขวิชา ${course.code}`)} onClick={() => open(course, teacher)}>{t("แก้ไข")}</button>
                      <DeleteCourseButton course={course} onError={setError} onDeleted={() => setData((value) => value && ({ ...value, courses: value.courses.filter((item) => item.id !== course.id) }))} />
                    </>
                  }
                />
              ))}
            </ul>
          </section>
        )}

      <Dialog open={editing !== null} title={t(editing === "new" ? "เพิ่มรายวิชา" : "แก้ไขรายวิชา")} onClose={() => { if (!saving) setEditing(null); }}>
        <form onSubmit={save} className="grid gap-4">
          <CourseFields form={form} onChange={(value) => setForm({ ...form, ...value })} />
          <label className={ui.fieldLabel}>
            {t("อาจารย์ผู้สอน")}
            <Select required value={form.teacherId} onChange={(event) => setForm({ ...form, teacherId: event.target.value })}>
              <option value="">{t("เลือกอาจารย์")}</option>
              {teachers.map((user) => <option key={user.id} value={user.id}>{user.fullName || user.email}</option>)}
            </Select>
            {data && teachers.length === 0 && <span className="text-sm font-normal text-cp-warning">{t("ยังไม่มีบัญชีอาจารย์ เปลี่ยนบทบาทได้ที่หน้าผู้ใช้")}</span>}
          </label>
          {formError && <p role="alert">{t(formError)}</p>}
          <div className="mt-1 flex flex-wrap justify-end gap-2.5">
            <button type="button" className={ui.btnSecondary} disabled={saving} onClick={() => setEditing(null)}>{t("ยกเลิก")}</button>
            <button className={ui.btnPrimary} disabled={saving}>{t(saving ? "กำลังบันทึก..." : "บันทึก")}</button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
