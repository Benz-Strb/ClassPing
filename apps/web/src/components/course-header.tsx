"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { Course } from "@/lib/types";

const TABS = [
  { path: "checkin", label: "เช็คชื่อ" },
  { path: "students", label: "นักศึกษา" },
  { path: "schedule", label: "ตารางเรียน" },
  { path: "exams", label: "สอบ" },
  { path: "rules", label: "เกณฑ์" },
  { path: "reports", label: "รายงาน" },
];

export function CourseHeader() {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const [course, setCourse] = useState<Course | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Course>(`/courses/${id}`)
      .then(setCourse)
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router]);

  return (
    <header className="shrink-0 space-y-3 pb-1">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/courses" className={ui.backLink}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="m12 5-7 7 7 7M5 12h14" />
          </svg>
          ย้อนกลับไปรายวิชา
        </Link>
        {course && (
          <span className={ui.codePill}>
            {course.code}
            {course.section && ` · กลุ่ม ${course.section}`}
          </span>
        )}
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : (
        <h1 className="text-2xl sm:text-3xl font-semibold">
          {course ? `${course.code} ${course.name}` : "กำลังโหลด..."}
          {course?.section && (
            <span className="font-normal text-cp-muted"> · กลุ่ม {course.section}</span>
          )}
        </h1>
      )}
      <nav aria-label="เมนูรายวิชา" className="flex items-stretch gap-1.5 overflow-x-auto border-b border-cp-border pb-0">
        {TABS.map((tab) => {
          const href = `/courses/${id}/${tab.path}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={tab.path}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 shrink-0 items-center rounded-t-lg border-b-2 px-3.5 py-2.5 text-sm no-underline ${
                active
                  ? "border-cp-action bg-cp-selected/65 font-semibold text-cp-action-hover"
                  : "border-transparent font-medium text-cp-muted hover:bg-cp-selected/55 hover:text-cp-ink"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}
