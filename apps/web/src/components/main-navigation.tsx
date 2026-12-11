"use client";

import Image from "next/image";
import Link from "next/link";
import { ProfileAvatar } from "@/components/profile-avatar";

import { useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useWebUser } from "@/components/web-access";
import { navigationFor } from "@/lib/navigation";

export function MainNavigation() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [indicatorReady, setIndicatorReady] = useState(false);
  const itemsRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const me = useWebUser();
  const links = navigationFor(me?.role ?? null);
  const role = me?.role;

  useLayoutEffect(() => {
    const items = itemsRef.current;
    const indicator = indicatorRef.current;
    if (!items || !indicator) return;
    const active = items.querySelector<HTMLElement>('[aria-current="page"]');
    if (!active) {
      setIndicatorReady(false);
      return;
    }

    const positionIndicator = () => {
      if (!active.offsetHeight) {
        setIndicatorReady(false);
        return;
      }
      indicator.style.height = `${active.offsetHeight}px`;
      indicator.style.transform = `translateY(${active.offsetTop}px)`;
      setIndicatorReady(true);
    };

    positionIndicator();
    const observer = new ResizeObserver(positionIndicator);
    observer.observe(items);
    for (const link of items.querySelectorAll("[data-nav-link]")) observer.observe(link);
    return () => observer.disconnect();
  }, [open, pathname, role]);

  if (pathname === "/login" || pathname.startsWith("/auth/")) return null;
  const iconFor = (href: string) =>
    href.includes("courses")
      ? "courses"
      : href.includes("leave")
        ? "leave"
        : href === "/me" || href.includes("users")
          ? "user"
          : href.startsWith("/live") || href.includes("cameras") || href.includes("video")
            ? "camera"
            : href.includes("rooms")
              ? "home"
              : href.startsWith("/admin")
                ? "admin"
                : href === "/login"
                  ? "login"
                  : "home";

  return (
    <nav
      aria-label="เมนูหลัก"
      className="sticky top-0 z-30 flex flex-col border-b border-cp-border bg-white/92 px-4 py-3 backdrop-blur-md lg:h-dvh lg:border-r lg:border-b-0 lg:bg-cp-surface lg:px-4 lg:pt-6 lg:pb-5 lg:shadow-[1px_0_0_rgba(220,229,240,0.55)] lg:backdrop-blur-none"
    >
      <div className="flex items-center justify-between gap-4">
        <div>
          <Link
            href={me?.role === "admin" ? "/admin" : "/"}
            className="inline-flex items-center gap-2.5 text-xl font-bold tracking-tight text-cp-ink no-underline"
          >
            <Image
              src="/login/classping-logo.png"
              alt=""
              width={36}
              height={36}
              unoptimized
              aria-hidden="true"
              className="size-9 shrink-0 object-contain"
            />
            ClassPing
          </Link>
          <p className="mt-1 ml-11 inline-flex items-center gap-1.5 rounded-full bg-cp-selected px-2.5 py-0.5 text-[11px] font-semibold text-cp-action-hover">
            {me?.role === "admin" ? "พื้นที่ผู้ดูแลระบบ" : me?.role === "teacher" ? "พื้นที่อาจารย์" : "ระบบจัดการการเข้าเรียน"}
          </p>
        </div>
        <button
          className="inline-flex min-h-11 items-center gap-2 rounded-[10px] border border-cp-border-strong bg-cp-surface px-3.5 py-2 text-sm font-medium text-cp-ink hover:bg-cp-selected lg:hidden"
          type="button"
          aria-expanded={open}
          aria-controls="main-navigation-links"
          onClick={() => setOpen(!open)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            {open ? <path d="M6 6l12 12M6 18L18 6" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
          {open ? "ปิดเมนู" : "เมนู"}
        </button>
      </div>
      <div
        id="main-navigation-links"
        data-open={open}
        className={`${open ? "flex" : "hidden"} max-h-[calc(100dvh-6.5rem)] flex-col gap-2 overflow-y-auto pt-4 lg:mt-4 lg:flex lg:min-h-0 lg:max-h-none lg:flex-1 lg:border-t lg:border-cp-border lg:px-0.5 lg:pt-3.5`}
      >
        <div ref={itemsRef} className="relative isolate grid gap-1">
          <span
            ref={indicatorRef}
            className={`pointer-events-none absolute inset-x-0 top-0 -z-10 rounded-[10px] bg-cp-selected ring-1 ring-inset ring-cp-action/12 motion-safe:transition-[transform,height] motion-safe:duration-220 motion-safe:ease-out ${indicatorReady ? "block" : "hidden"}`}
            aria-hidden="true"
          />
          {links.map(({ href, label }) => {
            const active =
              pathname === href ||
              (href === "/documents" &&
                (pathname.startsWith("/documents/") ||
                  pathname.startsWith("/leave/") ||
                  pathname === "/admin/leave-statuses")) ||
              (href !== "/" && href !== "/admin" && pathname.startsWith(`${href}/`));

            return (
              <Link
                key={href}
                href={href}
                data-nav-link
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-11 items-center gap-3 rounded-[10px] px-3.5 py-2.5 text-[14.5px] no-underline [overflow-wrap:anywhere] ${
                  active
                    ? `${indicatorReady ? "bg-transparent" : "bg-cp-selected"} font-semibold text-cp-action-hover before:absolute before:top-2 before:bottom-2 before:left-0 before:w-[3px] before:rounded-r before:bg-cp-action`
                    : "font-medium text-cp-muted hover:bg-[#edf3fa] hover:text-cp-ink"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="block size-[19px] shrink-0 bg-current mask-contain mask-center mask-no-repeat"
                  style={{ maskImage: `url(/icons/${iconFor(href)}.svg)` }}
                />
                {label}
              </Link>
            );
          })}
        </div>
        <div className="mt-auto grid gap-2.5 border-t border-cp-border pt-3.5 text-[11px] text-cp-muted">
          {me && (
            <Link
              href="/me"
              className="flex min-h-[54px] items-center gap-2.5 rounded-xl border border-cp-border bg-cp-surface-subtle p-2.5 text-cp-ink no-underline hover:border-cp-selected-strong hover:bg-cp-selected"
              onClick={() => setOpen(false)}
            >
              <ProfileAvatar
                user={me}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-cp-selected-strong font-semibold text-cp-action-hover"
              />
              <span className="min-w-0 flex-1">
                <strong className="block text-[13px] font-semibold text-cp-ink [overflow-wrap:anywhere]">
                  {me.fullName ?? "บัญชีของฉัน"}
                </strong>
                <small className="text-[11.5px] text-cp-muted">
                  {me.role === "admin" ? "ผู้ดูแลระบบ" : "อาจารย์"}
                </small>
              </span>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className="shrink-0 text-cp-muted">
                <path d="m7.5 5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          )}
          <div className="flex items-center justify-between px-1 text-[11px] text-cp-muted">
            <span>DPU</span>
            <span>@dpu.ac.th</span>
          </div>
        </div>
      </div>
    </nav>
  );
}
