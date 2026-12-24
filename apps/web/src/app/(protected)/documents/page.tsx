"use client";

import { redirect } from "next/navigation";
import { RowLink } from "@/components/teacher-home";
import { useWebUser } from "@/components/web-access";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/i18n";

export default function DocumentsPage() {
  const t = useT();
  // ใบลาเป็นเรื่องของอาจารย์ผู้สอนกับนักศึกษา
  if (useWebUser()?.role === "admin") redirect("/admin");
  return (
    <main>
      <header className={ui.pageHeader}><h1>{t("เอกสาร")}</h1></header>
      <section className={ui.surface} aria-label={t("ประเภทเอกสาร")}>
        <ul className="cp-rows">
          <RowLink href="/leave/review" title={t("ใบลา")} detail={t("ตรวจใบลาของนักศึกษา")} />
        </ul>
      </section>
    </main>
  );
}
