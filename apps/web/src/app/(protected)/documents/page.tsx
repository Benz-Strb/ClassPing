"use client";

import { redirect } from "next/navigation";
import { RowLink } from "@/components/teacher-home";
import { useWebUser } from "@/components/web-access";
import { ui } from "@/lib/ui";

export default function DocumentsPage() {
  // ใบลาเป็นเรื่องของอาจารย์ผู้สอนกับนักศึกษา
  if (useWebUser()?.role === "admin") redirect("/admin");
  return (
    <main>
      <header className={ui.pageHeader}><h1>เอกสาร</h1></header>
      <section className={ui.surface} aria-label="ประเภทเอกสาร">
        <ul className="cp-rows">
          <RowLink href="/leave/review" title="ใบลา" detail="ตรวจใบลาของนักศึกษา" />
        </ul>
      </section>
    </main>
  );
}
