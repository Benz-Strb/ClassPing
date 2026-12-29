"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { apiGet } from "@/lib/api";
import { useBack } from "@/lib/back";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import { Icon } from "./icon";
import { useWebUser } from "./web-access";
import type { Course } from "@/lib/types";
import { Skeleton, TextBone } from "./skeleton";
import { useT } from "@/lib/i18n";

const RETRY_MS = 15_000;

const TABS = [
  { path: "checkin", label: "เช็กชื่อ" },
  { path: "reports", label: "รายงาน" },
  { path: "students", label: "นักศึกษา" },
  { path: "schedule", label: "ตารางเรียน" },
  { path: "exams", label: "สอบ" },
  { path: "rules", label: "เกณฑ์" },
];

export function CourseHeader() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const me = useWebUser();
  const back = useBack("course", me?.role ?? null, { href: me?.role === "admin" ? "/admin/courses" : "/courses", label: "รายวิชา" });
  const tabs = useRef<HTMLElement>(null);
  const [course, setCourse] = useRemembered<Course>(`course:${id}`);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    apiGet<Course>(`/courses/${id}`)
      .then(setCourse)
      .catch(async (e: unknown) => { await handleApiError(e, router); setFailed(true); });
  }, [id, router, setCourse]);
  // เนื้อหาด้านล่างบอกสาเหตุแล้ว หัวแค่รอโหลดชื่อวิชาใหม่เอง
  useAutoRefresh(async () => setCourse(await apiGet<Course>(`/courses/${id}`, 0)), RETRY_MS, failed && !course);

  // จอแคบแท็บเลื่อนได้ เลื่อนให้เห็นแท็บที่เปิดอยู่
  useEffect(() => {
    const current = tabs.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (current) tabs.current!.scrollLeft = current.offsetLeft - (tabs.current!.clientWidth - current.offsetWidth) / 2;
  }, [pathname]);

  return (
    <header className="cp-band grid gap-3">
      <div>
        <Link href={back.href} className={ui.backLink}>
          <Icon name="left" className="size-4" />
          {t(back.label)}
        </Link>
        <div className="flex flex-wrap items-baseline gap-x-4">
          {course || failed ? <h1>{course?.name ?? t("รายวิชา")}</h1> : (
            <Skeleton className="cp-bone-band flex flex-wrap items-baseline gap-x-4">
              <p className="font-display text-[clamp(1.56rem,2.4vw,1.94rem)] leading-[1.35]"><TextBone className="w-64" /></p>
              <p className="text-base max-sm:hidden"><TextBone className="w-28" /></p>
            </Skeleton>
          )}
          {course && <p className="text-base text-cp-on-band">{course.code}{course.section && t(` กลุ่ม ${course.section}`)}</p>}
        </div>
      </div>
      <nav ref={tabs} aria-label={t("เมนูรายวิชา")} className="cp-tabs relative -mx-4 px-4 sm:mx-0 sm:px-0">
        {TABS.map((tab) => {
          const href = `/courses/${id}/${tab.path}`;
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return <Link key={tab.path} href={href} aria-current={active ? "page" : undefined}>{t(tab.label)}</Link>;
        })}
      </nav>
    </header>
  );
}
