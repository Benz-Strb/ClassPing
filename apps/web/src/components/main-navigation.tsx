"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AccountMenu, ROLE_NAME } from "@/components/account-menu";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useWebUser } from "@/components/web-access";
import { apiFetch, apiGet } from "@/lib/api";
import { recordPage } from "@/lib/back";
import { isActiveLink, navigationFor } from "@/lib/navigation";
import type { LeaveRequest } from "@/lib/leave";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { Icon } from "./icon";
import { useLang, useT } from "@/lib/i18n";

export const LEAVE_REVIEWED = "classping:leave-reviewed";
// ใบที่รอตรวจล่าสุด ส่งให้หน้าที่เปิดอยู่ใช้ต่อ ไม่ต้องถามเซิร์ฟเวอร์ซ้ำ
export const LEAVE_PENDING = "classping:leave-pending";
const LEAVE_REFRESH_MS = 10_000;

function usePendingLeaves(enabled: boolean, pathname: string) {
  const [count, setCount] = useState(0);
  useAutoRefresh(async () => {
    const requests = await apiFetch<LeaveRequest[]>("/leave-requests/pending");
    setCount(requests.length);
    window.dispatchEvent(new CustomEvent(LEAVE_PENDING, { detail: requests }));
  }, LEAVE_REFRESH_MS, enabled);
  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const load = () => {
      apiGet<LeaveRequest[]>("/leave-requests/pending")
        .then((requests) => { if (!stale) setCount(requests.length); })
        // ตัวเลขข้างเมนูเท่านั้น โหลดไม่ได้ก็ไม่ต้องรบกวน
        .catch(() => {});
    };
    load();
    window.addEventListener(LEAVE_REVIEWED, load);
    return () => {
      stale = true;
      window.removeEventListener(LEAVE_REVIEWED, load);
    };
  }, [enabled, pathname]);
  return count;
}

function Logo({ href, compact = false }: { href: string; compact?: boolean }) {
  return (
    <Link href={href} className="cp-logo inline-flex min-h-11 items-center gap-2.5 font-display text-xl font-medium text-cp-ink no-underline">
      <Image src="/login/classping-logo.png" alt="" width={38} height={38} unoptimized aria-hidden="true" className={`${compact ? "size-8" : "size-[38px]"} shrink-0 object-contain`} />
      <span className="label">ClassPing</span>
    </Link>
  );
}

export function MainNavigation() {
  const t = useT();
  const lang = useLang();
  const pathname = usePathname();
  const me = useWebUser();
  const role = me?.role ?? null;
  const links = navigationFor(role);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const items = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const side = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const pending = usePendingLeaves(role === "teacher", pathname);

  useLayoutEffect(() => {
    const list = items.current;
    const marker = pill.current;
    if (!list || !marker) return;
    const position = () => {
      const active = list.querySelector<HTMLElement>('[aria-current="page"]');
      if (!active?.offsetHeight) return setReady(false);
      marker.style.height = `${active.offsetHeight}px`;
      marker.style.transform = `translateY(${active.offsetTop}px)`;
      setReady(true);
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(list);
    return () => observer.disconnect();
  }, [pathname, role]);

  useEffect(() => {
    if (!open) return;
    side.current?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => recordPage(pathname), [pathname]);

  if (pathname === "/login" || pathname.startsWith("/auth/")) return null;
  const home = role === "admin" ? "/admin" : "/";
  const close = () => setOpen(false);

  return (
    <>
      <div className="cp-topbar">
        <button ref={opener} type="button" aria-label={t("เปิดเมนู")} aria-expanded={open} aria-controls="main-menu" className="grid size-11 place-items-center hover:bg-cp-raise/50" onClick={() => setOpen(true)}>
          <Icon name="menu" className="size-6" />
        </button>
        <Logo href={home} compact />
        {me && (
          <AccountMenu user={me} label={t("บัญชี")} className="ml-auto grid size-11 place-items-center">
            <ProfileAvatar loginTarget user={me} className="grid size-9 place-items-center rounded-full bg-cp-raise font-semibold text-cp-ink" />
          </AccountMenu>
        )}
      </div>
      <button type="button" aria-label={t("ปิดเมนู")} tabIndex={open ? 0 : -1} className="cp-scrim" data-open={open} onClick={close} />
      <header ref={side} id="main-menu" className="cp-side" data-open={open}>
        <div className="mb-4 pl-1">
          <Logo href={home} />
        </div>
        <nav aria-label={t("เมนูหลัก")} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div ref={items} className="cp-nav" data-ready={ready}>
            <span ref={pill} className="cp-nav-pill" hidden={!ready} aria-hidden="true" />
            {links.map(({ href, label, icon, group }, index) => (
              <Fragment key={href}>
                {group && group !== links[index - 1]?.group && <p className="cp-group"><span>{t(group)}</span></p>}
                <Link href={href} onClick={close} aria-current={isActiveLink(href, pathname, role) ? "page" : undefined}>
                  <Icon name={icon} />
                  <span className="label">{t(label)}</span>
                  {href === "/leave/review" && pending > 0 && <span className="badge" aria-label={t(`รอตรวจ ${pending} ใบ`)}>{pending}</span>}
                </Link>
              </Fragment>
            ))}
          </div>
        </nav>
        <div className="mt-3 flex">
          {me && (
            <AccountMenu user={me} className="cp-account flex-1 !gap-3 !px-1.5 py-1.5 text-left">
              <ProfileAvatar loginTarget user={me} className="grid size-[34px] shrink-0 place-items-center rounded-full bg-cp-selected-strong/60 font-semibold text-cp-ink" />
              <span className="label min-w-0 text-[13px] leading-snug font-normal">
                <span className="block truncate text-cp-ink">{me.fullName ?? t("บัญชีของฉัน")}</span>
                <span className="text-cp-muted">{ROLE_NAME[lang][me.role]}</span>
              </span>
            </AccountMenu>
          )}
        </div>
      </header>
    </>
  );
}
