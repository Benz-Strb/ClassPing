"use client";

import { ui } from "@/lib/ui";
import { useT } from "@/lib/i18n";

// โหลดข้อมูลไม่สำเร็จ แสดงปุ่มแทนข้อความกำลังโหลด กดแล้วโหลดหน้าใหม่
export function RetryButton() {
  const t = useT();
  return (
    <button onClick={() => window.location.reload()} className={ui.btnSecondary}>
      {t("ลองใหม่")}
    </button>
  );
}
