"use client";

import Image from 'next/image';
import type { ReactNode } from 'react';
import { LoginBackdrop } from './login-backdrop';
import { useT } from "@/lib/i18n";

export function LoginScene({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <main
      id="main-content"
      className="signin-page relative isolate flex min-h-svh flex-col bg-[#102133] px-5 py-6 sm:p-8 lg:px-24"
    >
      <LoginBackdrop />
      <div className="relative z-1 mx-auto grid w-full max-w-[420px] flex-1 items-center py-4 sm:py-12">
        <div className="signin-card-motion w-full">
          <section
            className="signin-form relative w-full overflow-hidden rounded-[26px] border border-[#cde1f5]/24 bg-[#0d1d2f]/80 px-7 pt-10 pb-8 text-center text-white shadow-[0_30px_70px_rgba(6,16,28,0.62),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-xl focus-within:outline-2 focus-within:outline-offset-[5px] focus-within:outline-[#d6e7f7] sm:px-9"
            aria-label={t("เข้าสู่ระบบบัญชีมหาวิทยาลัย")}
          >
            {children}
          </section>
        </div>
      </div>
      <div
        className="signin-clock-intro pointer-events-none absolute inset-0 z-2 place-items-center overflow-hidden bg-[radial-gradient(circle,#f3f6fa_12%,#e6f0fa_58%,#d5e5f6)]"
        aria-hidden="true"
      >
        <div className="signin-clock-face relative aspect-square w-[clamp(135px,40vw,220px)]">
          <Image src="/login/classping-clock-face.png" alt="" width={550} height={550} preload unoptimized className="block h-auto w-full" />
          <span
            className="signin-clock-hand signin-clock-hour absolute top-[52.45%] left-1/2 w-[3.2%] origin-bottom -translate-x-1/2 -translate-y-full rounded-full bg-cp-ink"
            style={{ height: 'var(--hand-length)' }}
          />
          <span
            className="signin-clock-hand signin-clock-minute absolute top-[52.45%] left-1/2 w-[3.2%] origin-bottom -translate-x-1/2 -translate-y-full rounded-full bg-cp-ink"
            style={{ height: 'var(--hand-length)' }}
          />
          <span className="absolute top-[52.45%] left-1/2 aspect-square w-[7%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cp-ink" />
        </div>
      </div>
    </main>
  );
}
