"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { setDarkMode, useDarkMode } from "@/lib/theme";
import type { Me } from "@/lib/types";
import { Icon } from "./icon";
import { useLoginTransition } from "./login-transition";
import { Popover, usePopover } from "./popover";
import { ProfileAvatar } from "./profile-avatar";
import { setLang, useLang, useT } from "@/lib/i18n";
import { LANGUAGES, type Lang } from "@/lib/translate";

// บทบาทของคนเดียว แยกไว้เพราะภาษาอังกฤษใช้คำต่างจากหัวข้อที่หมายถึงหลายคน
export const ROLE_NAME: Record<Lang, Record<Me["role"], string>> = {
  th: { admin: "ผู้ดูแล", teacher: "อาจารย์", student: "นักศึกษา" },
  en: { admin: "Admin", teacher: "Teacher", student: "Student" },
  zh: { admin: "管理员", teacher: "教师", student: "学生" },
};

const CLOSE_DELAY_MS = 220;

export function AccountMenu({ user, className, label, children }: { user: Me; className: string; label?: string; children: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const transition = useLoginTransition();
  const anchor = useRef<HTMLButtonElement>(null);
  const { open, show, hide, boxRef, keyboard } = usePopover();
  const dark = useDarkMode();
  const lang = useLang();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (keyboard.current) boxRef.current?.querySelector<HTMLElement>("button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // ในจอแคบไม่ให้ Esc ปิดแผ่นเมนูไปพร้อมกัน
      event.stopPropagation();
      hide(true);
      anchor.current?.focus();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, boxRef, keyboard, hide]);

  // เอาเมาส์ออกแล้วปิดเอง หน่วงไว้ให้เลื่อนข้ามช่องว่างระหว่างปุ่มกับเมนูทัน
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    let inside = !keyboard.current;
    const leave = () => {
      if (!inside) return;
      inside = false;
      timer = window.setTimeout(hide, CLOSE_DELAY_MS);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const target = event.target as Node;
      // ระหว่างสลับโหมด เมาส์จะไปโดนภาพที่คลุมทั้งหน้า ไม่นับว่าออกจากเมนู
      if (target === document.documentElement) return;
      if (!boxRef.current?.contains(target) && !anchor.current?.contains(target)) return leave();
      inside = true;
      window.clearTimeout(timer);
    };
    document.addEventListener("pointermove", onMove);
    document.documentElement.addEventListener("mouseleave", leave);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("mouseleave", leave);
    };
  }, [open, boxRef, keyboard, hide]);

  async function signOut() {
    setLeaving(true);
    hide();
    await transition.leave();
    await supabase.auth.signOut({ scope: "local" });
    router.replace("/login");
  }

  return (
    <>
      <button
        ref={anchor}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={className}
        onClick={(event) => (open ? hide() : show(event.detail === 0))}
      >
        {children}
      </button>
      {open && (
        <Popover anchor={anchor} boxRef={boxRef} keyboard={keyboard} onDismiss={hide} label={t("บัญชีและการตั้งค่า")}>
          <div
            className="cp-menu"
            onBlur={(event) => {
              const next = event.relatedTarget as Node | null;
              if (next && next !== anchor.current && !event.currentTarget.contains(next)) hide(true);
            }}
          >
            <div className="flex items-center gap-3 px-2.5 pt-2 pb-3">
              <ProfileAvatar user={user} className="grid size-11 shrink-0 place-items-center rounded-full bg-cp-selected-strong font-display text-lg font-semibold" />
              <div className="min-w-0">
                {user.fullName && <p className="font-semibold [overflow-wrap:anywhere]">{user.fullName}</p>}
                <p className="text-sm break-all text-cp-muted">{user.email}</p>
                <p className="text-sm text-cp-muted">{ROLE_NAME[lang][user.role]}</p>
              </div>
            </div>
            <div className="border-t border-cp-border py-1.5">
              <button type="button" role="switch" aria-checked={dark} onClick={(event) => setDarkMode(!dark, event.currentTarget.querySelector(".cp-switch") ?? event.currentTarget)}>
                <Icon name="moon" />
                {t("โหมดมืด")}
                <span className="cp-switch" aria-hidden="true" />
              </button>
              <div role="group" aria-label={t("ภาษา")} className="cp-langs">
                <span className="cp-langs-pill" style={{ translate: `${LANGUAGES.findIndex(({ code }) => code === lang) * 100}%` }} aria-hidden="true" />
                {LANGUAGES.map(({ code, name }) => (
                  <button key={code} type="button" lang={code} aria-pressed={lang === code} onClick={() => setLang(code)}>{name}</button>
                ))}
              </div>
            </div>
            <div className="border-t border-cp-border pt-1.5">
              <button type="button" className="leave" disabled={leaving} onClick={() => void signOut()}>
                <Icon name="logout" />
                {t(leaving ? "กำลังออก..." : "ออกจากระบบ")}
              </button>
            </div>
          </div>
        </Popover>
      )}
    </>
  );
}
