"use client";

import Image from 'next/image';
import type { PointerEvent, ReactNode, Ref } from 'react';
import { ringLogo } from "@/lib/login-room";
import { LoginBackdrop } from './login-backdrop';
import { LoginRoom } from './login-room';
import { useT } from "@/lib/i18n";

const HAND = "absolute top-[52.45%] left-1/2 w-[3.2%] origin-bottom -translate-x-1/2 -translate-y-full rounded-full bg-cp-ink";
const HUB = "absolute top-[52.45%] left-1/2 aspect-square w-[7%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-cp-ink";

// โลโก้เป็นนาฬิกาแขวนเหนือกระดาน หน้าปัดกับเข็มแยกชิ้นกัน เข็มจะได้หมุนได้
function LoginLogo({ at }: { at?: Ref<HTMLHeadingElement> }) {
  const ring = (event: PointerEvent<HTMLHeadingElement>) => ringLogo(event.currentTarget);
  return (
    <h1 ref={at} className="signin-logo relative mx-auto" onPointerEnter={ring} onPointerDown={ring}>
      <span data-logo="wave" className="signin-logo-wave" />
      <span data-logo="wave" className="signin-logo-wave" />
      <span data-logo="clock" className="relative block size-full">
        <Image src="/login/classping-clock-face.png" alt="ClassPing" width={550} height={550} loading="eager" unoptimized className="block size-full" />
        <span data-logo="hand" className="absolute inset-0 origin-[50%_52.45%]"><span className={`${HAND} h-[26%]`} /></span>
        <span className={HUB} />
      </span>
    </h1>
  );
}

export function LoginScene({ logo, children }: { logo?: Ref<HTMLHeadingElement>; children: ReactNode }) {
  const t = useT();
  return (
    <main id="main-content" className="signin-page relative isolate min-h-svh overflow-x-clip pb-6">
      <LoginBackdrop />
      <LoginRoom />
      <LoginLogo at={logo} />
      <div className="signin-board pointer-events-none relative mx-auto grid items-center">
        <div className="signin-card-motion">
          <section className="signin-form text-center text-[#dcebf8] *:pointer-events-auto" aria-label={t("เข้าสู่ระบบบัญชีมหาวิทยาลัย")}>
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
            className={`signin-clock-hand signin-clock-hour ${HAND}`}
            style={{ height: 'var(--hand-length)' }}
          />
          <span
            className={`signin-clock-hand signin-clock-minute ${HAND}`}
            style={{ height: 'var(--hand-length)' }}
          />
          <span className={HUB} />
        </div>
      </div>
    </main>
  );
}
