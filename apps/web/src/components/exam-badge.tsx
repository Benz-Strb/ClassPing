"use client";

import { badgeClass } from "@/lib/ui";
import { useT } from "@/lib/i18n";

// ป้ายบอกว่าเป็นคาบสอบ ใช้ในรายการคาบ
export function ExamBadge({ title }: { title: string | null }) {
  const t = useT();
  return <span className={badgeClass("info")}>{title || t("สอบ")}</span>;
}
