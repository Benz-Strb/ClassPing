"use client";

import Image from "next/image";
import Link from "next/link";
import { useWebUser } from "@/components/web-access";
import { TodayAgenda } from "@/components/today-agenda";
import { TeacherHome } from "@/components/teacher-home";

const HIGHLIGHTS = [
  { title: "เช็คชื่อด้วยใบหน้า", desc: "ติดตามการเข้าเรียนและตรวจสอบสถานะรายคาบ" },
  { title: "ตรวจใบลา & OCR", desc: "อ่านหลักฐานอัตโนมัติพร้อมพิจารณาคำขอลา" },
  { title: "กล้องสดและรายงาน", desc: "ดูห้องเรียนแบบเรียลไทม์และส่งออก CSV / PDF" },
];

export default function Home() {
  const me = useWebUser();

  if (me?.role === "teacher") return <TeacherHome key={me.id} />;

  if (me) return (
    <main className="space-y-8 cp-enter">
      <TodayAgenda />
    </main>
  );

  return (
    <main className="grid min-h-dvh place-items-center cp-enter">
      <section className="w-full max-w-[620px] space-y-6 rounded-2xl border border-cp-border bg-cp-surface p-6 shadow-cp-card sm:p-10">
        <div className="flex items-center gap-3">
          <Image
            src="/login/classping-logo.png"
            alt=""
            width={40}
            height={40}
            unoptimized
            aria-hidden="true"
            className="size-10 shrink-0 object-contain"
          />
          <div>
            <h1 className="text-2xl font-semibold">ClassPing</h1>
            <p className="text-xs font-medium text-cp-muted">ระบบบริหารจัดการรายวิชาและเวลาเรียน</p>
          </div>
        </div>
        <p className="text-[15px] leading-relaxed text-cp-muted">
          ระบบจัดการรายวิชา ตารางเรียน และการเข้าเรียนด้วยใบหน้า สำหรับผู้ดูแลระบบและอาจารย์มหาวิทยาลัยธุรกิจบัณฑิตย์
        </p>
        <ul className="grid gap-3 sm:grid-cols-3">
          {HIGHLIGHTS.map((item) => (
            <li key={item.title} className="rounded-xl border border-cp-border bg-cp-surface-subtle p-3.5">
              <strong className="block text-sm font-semibold text-cp-ink">{item.title}</strong>
              <span className="mt-1 block text-xs leading-relaxed text-cp-muted">{item.desc}</span>
            </li>
          ))}
        </ul>
        <Link
          href="/login"
          className="inline-flex min-h-[50px] w-full items-center justify-center gap-2.5 rounded-xl bg-cp-action px-5 py-3 text-center font-medium text-white no-underline shadow-[0_2px_6px_rgba(22,42,62,0.14),0_6px_16px_rgba(39,83,128,0.22)] hover:bg-cp-action-hover"
        >
          <span>เข้าสู่ระบบด้วยบัญชีมหาวิทยาลัย</span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 12h14m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
      </section>
    </main>
  );
}
