"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import { Icon } from "./icon";
import { useWebUser } from "./web-access";
import type { Course } from "@/lib/types";
import { Bone, Skeleton } from "./skeleton";

const TABS = [
  { path: "checkin", label: "เช็กชื่อ" },
  { path: "reports", label: "รายงาน" },
  { path: "students", label: "นักศึกษา" },
  { path: "schedule", label: "ตารางเรียน" },
  { path: "exams", label: "สอบ" },
  { path: "rules", label: "เกณฑ์" },
];

export function CourseHeader() {
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const me = useWebUser();
  const tabs = useRef<HTMLElement>(null);
  const [course, setCourse] = useRemembered<Course>(`course:${id}`);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Course>(`/courses/${id}`)
      .then(setCourse)
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, setCourse]);

  // จอแคบแท็บเลื่อนได้ เลื่อนให้เห็นแท็บที่เปิดอยู่
  useEffect(() => {
    const current = tabs.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (current) tabs.current!.scrollLeft = current.offsetLeft - (tabs.current!.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  return (
    <header className="cp-band grid gap-3">
      <div>
        <Link href={me?.role === "admin" ? "/admin/courses" : "/courses"} className={ui.backLink}>
          <Icon name="left" className="size-4" />
          รายวิชา
        </Link>
        {error && !course ? (
          <p role="alert">{error}</p>
        ) : (
          <div className="flex flex-wrap items-baseline gap-x-4">
            {course ? <h1>{course.name}</h1> : <Skeleton className="cp-bone-band flex h-10 items-center"><Bone className="h-7 w-64" /></Skeleton>}
            {course && <p className="text-base text-cp-on-band">{course.code}{course.section && ` กลุ่ม ${course.section}`}</p>}
          </div>
        )}
      </div>
      <nav ref={tabs} aria-label="เมนูรายวิชา" className="cp-tabs relative -mx-4 px-4 sm:mx-0 sm:px-0" data-navy="true">
        {TABS.map((tab) => {
          const href = `/courses/${id}/${tab.path}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return <Link key={tab.path} href={href} aria-current={active ? "page" : undefined}>{tab.label}</Link>;
        })}
      </nav>
    </header>
  );
}
