"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CourseFields, CourseRow, type CourseFormValue } from "@/components/course-list";
import { DeleteCourseButton } from "@/components/delete-course-button";
import { Dialog } from "@/components/dialog";
import { notify } from "@/components/notifications";
import { RetryButton } from "@/components/retry-button";
import { TimetableImport } from "@/components/timetable-import";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { roomLabel } from "@/lib/text";
import { addDays, bangkokDate, formatDay, formatTime } from "@/lib/time";
import type { Course, Me, SessionView } from "@/lib/types";
import { ui } from "@/lib/ui";
import { useCourseReports } from "@/lib/use-course-reports";
import { CoursesSkeleton } from "@/components/skeleton";

const EMPTY: CourseFormValue = { code: "", name: "", section: "" };

// คาบถัดไปของแต่ละวิชาใน 7 วันนี้
function useNextSessions(courses: Course[] | null) {
  const [next, setNext] = useRemembered<Record<string, SessionView | null>>("next-sessions");
  useEffect(() => {
    if (!courses?.length) return;
    let active = true;
    const today = bangkokDate(new Date());
    for (const course of courses) {
      apiGet<SessionView[]>(`/courses/${course.id}/sessions?from=${today}&to=${addDays(today, 6)}`)
        .then((sessions) => {
          const session = sessions.filter((item) => !item.cancelled && Date.parse(item.endsAt) > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
          if (active) setNext((value) => ({ ...value, [course.id]: session ?? null }));
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [courses, setNext]);
  return next ?? {};
}

export default function CoursesPage() {
  const router = useRouter();
  const [courses, setCourses] = useRemembered<Course[]>("courses");
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY);
  // "new" = กำลังสร้าง, id = กำลังแก้วิชานั้น
  const [editing, setEditing] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [version, setVersion] = useState(0);
  const next = useNextSessions(courses);
  const { reports } = useCourseReports(courses);
  const [today] = useState(() => bangkokDate(new Date()));

  useEffect(() => {
    Promise.all([apiGet<Course[]>("/courses"), apiGet<Me>("/me")])
      .then(([rows, me]) => {
        if (me.role === "admin") router.replace("/admin/courses");
        else setCourses(rows);
      })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [router, version, setCourses]);

  function open(course: Course | null) {
    setForm(course ? { code: course.code, name: course.name, section: course.section ?? "" } : EMPTY);
    setFormError(null);
    setEditing(course?.id ?? "new");
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const creating = editing === "new";
    setSaving(true);
    setFormError(null);
    try {
      await apiFetch<Course>(creating ? "/courses" : `/courses/${editing}`, { method: creating ? "POST" : "PATCH", body: JSON.stringify(form) });
      notify(`${creating ? "สร้าง" : "แก้ไข"}วิชา ${form.code} แล้ว`);
      setEditing(null);
      setVersion((v) => v + 1);
    } catch (e) {
      setFormError(await handleApiError(e, router));
    } finally {
      setSaving(false);
    }
  }

  function detailOf(course: Course) {
    const session = next[course.id];
    return [
      course.section && `กลุ่ม ${course.section}`,
      session && `${session.onDate === today ? "วันนี้" : formatDay(session.onDate)} ${formatTime(session.startsAt)}`,
      session && roomLabel(session.roomName),
      session === null && "ไม่มีคาบใน 7 วันนี้",
    ].filter(Boolean).join(", ");
  }

  return (
    <main>
      <header className={ui.pageHeader}>
        <h1>รายวิชา</h1>
        <div className="flex flex-wrap gap-2.5">
          {courses ? <TimetableImport courses={courses} onImported={() => setVersion((v) => v + 1)} /> : <button type="button" disabled className={ui.btnSecondary}>อัปโหลดตารางเรียน</button>}
          <button type="button" className={ui.btnPrimary} disabled={!courses} onClick={() => open(null)}>สร้างวิชา</button>
        </div>
      </header>

      {error && <p role="alert">{error}</p>}
      {courses === null ? (
        error ? <div><RetryButton /></div> : <CoursesSkeleton />
      ) : courses.length === 0 ? (
        <section className={ui.surface}>
          <h2>ยังไม่มีวิชา</h2>
          <p className="mt-1 text-cp-muted">สร้างวิชาเอง หรืออัปโหลดตารางเรียนให้ระบบอ่านก็ได้</p>
        </section>
      ) : (
        <section className={ui.surface} aria-label="รายวิชาที่สอน">
          <ul className="cp-rows">
            {courses.map((course, index) => (
              <CourseRow
                key={course.id}
                course={course}
                index={index}
                href={`/courses/${course.id}/checkin`}
                detail={detailOf(course)}
                report={reports[course.id]}
                actions={
                  <>
                    <Link href={`/courses/${course.id}/students`} className={ui.link}>นักศึกษา</Link>
                    <Link href={`/courses/${course.id}/reports`} className={ui.link}>รายงาน</Link>
                    <button type="button" className={ui.link} aria-label={`แก้ไขวิชา ${course.code}`} onClick={() => open(course)}>แก้ไข</button>
                    <DeleteCourseButton
                      course={course}
                      onDeleted={() => setCourses((value) => value?.filter((item) => item.id !== course.id) ?? null)}
                      onError={setError}
                    />
                  </>
                }
              />
            ))}
          </ul>
        </section>
      )}

      <Dialog open={editing !== null} title={editing === "new" ? "สร้างวิชา" : "แก้ไขวิชา"} onClose={() => { if (!saving) setEditing(null); }}>
        <form onSubmit={save} className="grid gap-4">
          <CourseFields form={form} onChange={setForm} />
          {formError && <p role="alert">{formError}</p>}
          <div className="mt-1 flex flex-wrap justify-end gap-2.5">
            <button type="button" className={ui.btnSecondary} disabled={saving} onClick={() => setEditing(null)}>ยกเลิก</button>
            <button className={ui.btnPrimary} disabled={saving}>{saving ? "กำลังบันทึก..." : editing === "new" ? "สร้างวิชา" : "บันทึกการแก้ไข"}</button>
          </div>
        </form>
      </Dialog>
    </main>
  );
}
