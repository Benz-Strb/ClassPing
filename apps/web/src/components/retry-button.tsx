"use client";

import { ui } from "@/lib/ui";

// โหลดข้อมูลไม่สำเร็จ แสดงปุ่มแทนข้อความกำลังโหลด กดแล้วโหลดหน้าใหม่
export function RetryButton() {
  return (
    <button onClick={() => window.location.reload()} className={ui.btnSecondary}>
      ลองใหม่
    </button>
  );
}
