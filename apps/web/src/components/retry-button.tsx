"use client";

import { ui } from "@/lib/ui";
import { useT } from "@/lib/i18n";

// หน้าที่ยังไม่มีข้อมูลเลย บอกสาเหตุพร้อมปุ่มลองใหม่ ไม่ส่ง onRetry คือโหลดทั้งหน้าใหม่
export function LoadError({ message, onRetry = () => window.location.reload() }: { message: string; onRetry?: () => void }) {
  const t = useT();
  return (
    <div role="alert">
      <p>{t(message)}</p>
      <button type="button" className={`${ui.btnSecondarySm} mt-2`} onClick={onRetry}>{t("ลองใหม่")}</button>
    </div>
  );
}

// โหลดข้อมูลไม่สำเร็จ แสดงปุ่มแทนข้อความกำลังโหลด กดแล้วโหลดหน้าใหม่
export function RetryButton() {
  const t = useT();
  return (
    <button onClick={() => window.location.reload()} className={ui.btnSecondary}>
      {t("ลองใหม่")}
    </button>
  );
}
