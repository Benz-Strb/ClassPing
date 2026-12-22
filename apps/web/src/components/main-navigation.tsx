"use client";

import Image from "next/image";
import Link from "next/link";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useWebUser } from "@/components/web-access";
import { apiFetch } from "@/lib/api";
import { isActiveLink, navigationFor } from "@/lib/navigation";
import type { LeaveRequest } from "@/lib/leave";
import { Icon } from "./icon";

const ROLE_LABEL = { admin: "ผู้ดูแล", teacher: "อาจารย์", student: "นักศึกษา" } as const;
const RAIL_KEY = "classping-menu-rail";
export const LEAVE_REVIEWED = "classping:leave-reviewed";

// จอกลางย่อเมนูให้เอง ผู้ใช้กดเลือกเองแล้วจำไว้ตามนั้น
const railListeners = new Set<() => void>();
function subscribeRail(listener: () => void) {
  const query = window.matchMedia("(max-width: 1199.9px)");
  railListeners.add(listener);
  query.addEventListener("change", listener);
  return () => {
    railListeners.delete(listener);
    query.removeEventListener("change", listener);
  };
}
function readRail() {
  if (window.matchMedia("(max-width: 719.9px)").matches) return false;
  const saved = localStorage.getItem(RAIL_KEY);
  return saved ? saved === "1" : window.matchMedia("(max-width: 1199.9px)").matches;
}

function usePendingLeaves(enabled: boolean, pathname: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let stale = false;
    const load = () => {
      apiFetch<LeaveRequest[]>("/leave-requests/pending")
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
    <Link href={href} className="inline-flex min-h-11 items-center gap-2.5 font-display text-xl font-medium text-cp-ink no-underline">
      <Image src="/login/classping-logo.png" alt="" width={38} height={38} unoptimized aria-hidden="true" className={`${compact ? "size-8" : "size-[38px]"} shrink-0 object-contain`} />
      <span className="label">ClassPing</span>
    </Link>
  );
}

export function MainNavigation() {
  const pathname = usePathname();
  const me = useWebUser();
  const role = me?.role ?? null;
  const links = navigationFor(role);
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const rail = useSyncExternalStore(subscribeRail, readRail, () => false);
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

  if (pathname === "/login" || pathname.startsWith("/auth/")) return null;
  const home = role === "admin" ? "/admin" : "/";
  const close = () => setOpen(false);

  function toggleRail() {
    localStorage.setItem(RAIL_KEY, rail ? "0" : "1");
    railListeners.forEach((listener) => listener());
  }

  return (
    <>
      <div className="cp-topbar">
        <button ref={opener} type="button" aria-label="เปิดเมนู" aria-expanded={open} aria-controls="main-menu" className="grid size-11 place-items-center hover:bg-white/50" onClick={() => setOpen(true)}>
          <Icon name="menu" className="size-6" />
        </button>
        <Logo href={home} compact />
        {me && (
          <Link href="/me" aria-label="บัญชี" className="ml-auto grid size-11 place-items-center">
            <ProfileAvatar user={me} className="grid size-9 place-items-center rounded-full bg-white font-semibold text-cp-ink" />
          </Link>
        )}
      </div>
      <button type="button" aria-label="ปิดเมนู" tabIndex={open ? 0 : -1} className="cp-scrim" data-open={open} onClick={close} />
      <header ref={side} id="main-menu" className="cp-side" data-open={open} data-rail={rail}>
        <div className="mb-4 pl-1">
          <Logo href={home} />
        </div>
        <nav aria-label="เมนูหลัก" className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <div ref={items} className="cp-nav" data-ready={ready}>
            <span ref={pill} className="cp-nav-pill" hidden={!ready} aria-hidden="true" />
            {links.map(({ href, label, icon, group }, index) => (
              <Fragment key={href}>
                {group && group !== links[index - 1]?.group && <p className="cp-group"><span>{group}</span></p>}
                <Link href={href} onClick={close} aria-current={isActiveLink(href, pathname, role) ? "page" : undefined} data-tip={rail ? label : undefined}>
                  <Icon name={icon} />
                  <span className="label">{label}</span>
                  {href === "/leave/review" && pending > 0 && <span className="badge" aria-label={`รอตรวจ ${pending} ใบ`}>{pending}</span>}
                </Link>
              </Fragment>
            ))}
          </div>
        </nav>
        <div className="cp-foot mt-3 flex items-center gap-1">
          {me && (
            <Link href="/me" onClick={close} className="cp-account min-w-0 flex-1 !gap-3 !px-1.5 py-1.5" aria-current={pathname === "/me" ? "page" : undefined} data-tip={rail ? "บัญชี" : undefined}>
              <ProfileAvatar user={me} className="grid size-[34px] shrink-0 place-items-center rounded-full bg-cp-selected-strong/60 font-semibold text-cp-ink" />
              <span className="label min-w-0 text-[13.5px] leading-snug font-normal">
                <span className="block truncate text-cp-ink">{me.fullName ?? "บัญชีของฉัน"}</span>
                <span className="text-cp-muted">{ROLE_LABEL[me.role]}</span>
              </span>
            </Link>
          )}
          <button type="button" className="cp-fold grid size-8 min-h-0 shrink-0 place-items-center text-cp-muted hover:bg-cp-bg hover:text-cp-ink" aria-label={rail ? "ขยายเมนู" : "ย่อเมนู"} data-tip={rail ? "ขยายเมนู" : undefined} onClick={toggleRail}>
            <Icon name="fold" className="size-[17px]" />
          </button>
        </div>
      </header>
    </>
  );
}
