"use client";

import Image from "next/image";
import Link from "next/link";
import { useWebUser } from "@/components/web-access";
import { TodayAgenda } from "@/components/today-agenda";
import { TeacherHome } from "@/components/teacher-home";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/i18n";

export default function Home() {
  const t = useT();
  const me = useWebUser();

  if (me?.role === "teacher") return <TeacherHome key={me.id} />;
  if (me) return <main><TodayAgenda /></main>;

  return (
    <main className="grid min-h-dvh place-items-center bg-cp-band px-4">
      <section className="w-full max-w-[460px] rounded-[20px] bg-cp-surface p-7 shadow-cp-card sm:p-10">
        <div className="flex items-center gap-3">
          <Image src="/login/classping-logo.png" alt="" width={44} height={44} unoptimized aria-hidden="true" className="size-11 shrink-0 object-contain" />
          <h1>ClassPing</h1>
        </div>
        <p className="mt-4 text-cp-muted">{t("เช็กชื่อ ตารางสอน และใบลา สำหรับอาจารย์และผู้ดูแลระบบ มหาวิทยาลัยธุรกิจบัณฑิตย์")}</p>
        <Link href="/login" className={`${ui.btnPrimary} mt-6 w-full`}>
          {t("เข้าสู่ระบบด้วยบัญชีมหาวิทยาลัย")}
        </Link>
      </section>
    </main>
  );
}
