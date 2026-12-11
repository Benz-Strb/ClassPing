"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { AdminUser, Course, Room } from "@/lib/types";

const tools = [
  { href: "/admin/users", title: "ผู้ใช้และสิทธิ์", description: "เปลี่ยนบทบาทและรีเซ็ตใบหน้า", icon: "user" },
  { href: "/admin/courses", title: "รายวิชาและตารางเรียน", description: "จัดกลุ่มเรียนและมอบหมายผู้สอน", icon: "courses" },
  { href: "/admin/rooms", title: "ห้องเรียน", description: "จัดการรายชื่อห้องเรียนสำหรับจัดตารางและกล้อง", icon: "home" },
  { href: "/admin/cameras", title: "กล้องประจำห้อง", description: "ตรวจสอบการเชื่อมต่อและออก token", icon: "camera" },
  { href: "/admin/video-views", title: "ประวัติการดูกล้อง", description: "ตรวจสอบการดูสด ดูย้อนหลัง และดาวน์โหลด", icon: "camera" },
  { href: "/admin/leave-statuses", title: "สถานะการลา", description: "ติดตามผลการพิจารณาคำขอลา", icon: "leave" },
] as const;

const totals = [
  { key: "users", label: "ผู้ใช้ในระบบ" },
  { key: "courses", label: "รายวิชา" },
  { key: "rooms", label: "ห้องเรียน" },
] as const;

interface Summary {
  users: number;
  courses: number;
  rooms: number;
}

export default function AdminDashboardPage() {
  const router = useRouter();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<AdminUser[]>("/admin/users"),
      apiFetch<Course[]>("/courses"),
      apiFetch<Room[]>("/admin/rooms"),
    ])
      .then(([users, courses, rooms]) =>
        setSummary({
          users: users.length,
          courses: courses.length,
          rooms: rooms.length,
        }),
      )
      .catch(async (value: unknown) =>
        setError(await handleApiError(value, router)),
      );
  }, [router]);

  return (
    <section aria-labelledby="dashboard-title" className="grid min-w-0 gap-5 sm:gap-7 cp-enter">
      <div className={ui.hero}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_86%_18%,rgba(184,211,238,0.24),transparent_45%)]"
        />
        <div className="relative z-1">
          <span className={`${ui.heroEyebrow} mb-3`}>ClassPing Admin Console</span>
          <h2 id="dashboard-title" className="text-[clamp(22px,2.8vw,30px)] leading-snug font-semibold text-white">
            ภาพรวมระบบ
          </h2>
          <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-white/16 pt-4.5 sm:mt-6 sm:grid-cols-3" aria-busy={!summary && !error}>
            {totals.map(({ key, label }) => (
              <div key={key} className={ui.heroStat}>
                <dt className="text-[13px] text-[#cfe2f5]">{label}</dt>
                <dd className="mt-1 text-[clamp(24px,3.6vw,36px)] leading-tight font-semibold text-white tabular-nums [overflow-wrap:anywhere]">
                  {summary ? summary[key].toLocaleString("th-TH") : "—"}
                </dd>
              </div>
            ))}
          </dl>
          {!summary && !error && (
            <p className="mt-3 text-sm text-[#dceaf7]" role="status">กำลังโหลดข้อมูล...</p>
          )}
        </div>
      </div>
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      <section aria-labelledby="admin-tools-title">
        <h3 id="admin-tools-title" className="mb-3.5 text-[19px] font-semibold text-cp-ink">จัดการระบบ</h3>
        <ul className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {tools.map(({ href, title, description, icon }) => (
            <li
              key={href}
              className="group min-w-0 overflow-hidden rounded-2xl border border-cp-border bg-cp-surface shadow-cp-sm transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-cp-action hover:shadow-cp-card"
            >
              <Link
                href={href}
                className="grid h-full min-h-[90px] grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3.5 p-4.5 text-cp-ink no-underline focus-visible:-outline-offset-3"
              >
                <span aria-hidden="true" className="grid size-11 place-items-center rounded-xl bg-cp-selected text-cp-action-hover">
                  <span
                    className="block size-[21px] bg-current mask-contain mask-center mask-no-repeat"
                    style={{ maskImage: `url(/icons/${icon}.svg)` }}
                  />
                </span>
                <span className="grid min-w-0 gap-0.5 [overflow-wrap:anywhere]">
                  <strong className="text-[15.5px] font-semibold text-cp-ink">{title}</strong>
                  <span className="text-[13px] text-cp-muted">{description}</span>
                </span>
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="text-cp-muted transition-[transform,color] group-hover:translate-x-0.5 group-hover:text-cp-action"
                >
                  <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}
