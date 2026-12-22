import { badgeClass } from "@/lib/ui";

// ป้ายบอกว่าเป็นคาบสอบ ใช้ในรายการคาบ
export function ExamBadge({ title }: { title: string | null }) {
  return <span className={badgeClass("info")}>{title || "สอบ"}</span>;
}
