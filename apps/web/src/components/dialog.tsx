"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icon";
import { useT } from "@/lib/i18n";

// หน้าต่างกลางจอสำหรับฟอร์ม ปิดแล้วเก็บเนื้อหาไว้จนเล่น effect จบ
export function Dialog({ open, title, onClose, className = "", wide = false, actions, children }: { open: boolean; title: string; onClose: () => void; className?: string; wide?: boolean; actions?: ReactNode; children: ReactNode }) {
  const t = useT();
  const dialog = useRef<HTMLDialogElement>(null);
  const [mounted, setMounted] = useState(open);
  const titleId = useId();
  if (open && !mounted) setMounted(true);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open) {
      if (!element.open) element.showModal();
      return;
    }
    element.close();
    const timer = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(timer);
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={`cp-dialog ${className}`}
      data-wide={wide}
      aria-labelledby={titleId}
      // ช่องเลือกไฟล์ก็ส่ง cancel ขึ้นมาถึงนี่ตอนกดไม่เลือกไฟล์ ปิดเฉพาะที่มาจากหน้าต่างเอง
      onCancel={(event) => { if (event.target !== event.currentTarget) return; event.preventDefault(); onClose(); }}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      {mounted && (
        <div className="p-5 sm:p-6.5">
          <div className="mb-4 flex items-center justify-between gap-4">
            <h2 id={titleId}>{title}</h2>
            <div className="flex items-center gap-2">
            {actions}
            <button type="button" aria-label={t("ปิด")} className="-mr-2 grid size-10 min-h-0 shrink-0 place-items-center text-cp-muted hover:bg-cp-selected hover:text-cp-ink" onClick={onClose}>
              <Icon name="close" />
            </button>
            </div>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
