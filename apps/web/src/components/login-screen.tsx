"use client";

import Image from 'next/image';

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { signInWithGooglePopup } from "@/lib/popup-login";
import { useLoginTransition } from "./login-transition";
import { LoginScene } from "./login-scene";
import { useT } from "@/lib/i18n";

function LoginForm() {
  const t = useT();
  const router = useRouter();
  const transition = useLoginTransition();
  const attempt = useRef<AbortController | null>(null);
  const logo = useRef<HTMLImageElement>(null);
  const [opening, setOpening] = useState(false);
  useEffect(() => () => attempt.current?.abort(), []);
  // เพิ่งออกจากระบบมา หยดน้ำพุ่งกลับมาเป็นโลโก้
  useEffect(() => transition.land(logo.current), [transition]);
  const urlError = useSearchParams().get("error");
  const [loading, setLoading] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);
  const error = signInError ?? urlError;

  async function signIn() {
    if (attempt.current) return;
    const controller = new AbortController();
    attempt.current = controller;
    setLoading(true);
    setSignInError(null);
    try {
      const user = await signInWithGooglePopup(controller.signal);
      if (!user || controller.signal.aborted) return;
      setOpening(true);
      await transition.enter(logo.current);
      router.replace('/');
      router.refresh();
    } catch (error) {
      if (!controller.signal.aborted) {
        setSignInError(error instanceof Error ? error.message : 'เข้าสู่ระบบไม่ได้ กรุณาลองใหม่');
        setLoading(false);
      }
    } finally {
      if (attempt.current === controller) attempt.current = null;
    }
  }

  function cancelLogin() {
    attempt.current?.abort();
    attempt.current = null;
    setLoading(false);
  }

  return (
    <LoginScene>
      <div className="relative mx-auto mb-7 flex w-fit flex-col items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-full bg-[radial-gradient(circle,rgba(170,204,235,0.34),transparent_70%)] blur-xs"
        />
        <h1 className="relative m-0">
          <Image
            ref={logo}
            src="/login/classping-logo.png"
            alt="ClassPing"
            width={116}
            height={116}
            loading="eager"
            unoptimized
            className="signin-logo block size-[108px] bg-transparent object-contain drop-shadow-[0_8px_20px_rgba(6,16,28,0.55)] sm:size-[116px]"
          />
        </h1>
      </div>

      <button
        type="button"
        className="signin-google group relative isolate flex min-h-14 w-full cursor-pointer items-center justify-center gap-3 overflow-hidden rounded-xl border border-[#aacceb]/35 bg-gradient-to-r from-[#275583] to-[#346da6] px-4 py-3 text-[15px] font-semibold text-white shadow-[0_8px_24px_rgba(9,21,34,0.38)] hover:border-[#d5e8fa]/65 hover:from-[#2d6194] hover:to-[#3e7bb8] hover:shadow-[0_12px_28px_rgba(9,21,34,0.48)] active:scale-[0.985] disabled:cursor-wait disabled:opacity-75"
        onClick={signIn}
        disabled={loading}
        aria-busy={loading}
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-cp-on-bright shadow-xs">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path fill="currentColor" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36ZM12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.76-5.6-4.12H3.06v2.59A10 10 0 0 0 12 22ZM6.4 13.92a6 6 0 0 1 0-3.84V7.49H3.06a10 10 0 0 0 0 9.02l3.34-2.59ZM12 5.96c1.47 0 2.79.51 3.83 1.51l2.87-2.87A9.62 9.62 0 0 0 12 2a10 10 0 0 0-8.94 5.49l3.34 2.59A5.99 5.99 0 0 1 12 5.96Z" />
          </svg>
        </span>
        <span className="flex-1 text-left">{t(loading ? (opening ? 'กำลังเปิดหน้าแรก...' : 'กำลังเลือกบัญชี...') : 'เข้าสู่ระบบด้วย Google')}</span>
        {loading && <span className="signin-spinner size-[18px] shrink-0 rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />}
        {!loading && (
          <svg
            viewBox="0 0 24 24"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            aria-hidden="true"
            className="ml-auto size-7 shrink-0 rounded-full bg-white/14 p-1.5 text-white transition-transform group-hover:translate-x-1"
          >
            <path d="M5 12h14m-5-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>

      {loading && !opening && (
        <button
          type="button"
          className="mx-auto mt-3 block min-h-10 cursor-pointer border-0 bg-transparent px-4 py-2 text-[13px] text-[#d6e7f7] hover:text-white hover:underline"
          onClick={cancelLogin}
        >
          {t("ยกเลิก")}
        </button>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-xl border border-cp-danger-border bg-cp-danger-bg px-3.5 py-3 text-[13px] text-cp-danger [overflow-wrap:anywhere]">
          {t(error)}
        </p>
      )}

      <p className="group mt-6 border-t border-white/12 pt-5 text-center text-[13px] text-[#cde0f3]">
        {t("อาจารย์และผู้ดูแลระบบ ·")}{' '}
        <strong className="font-semibold text-white underline decoration-transparent underline-offset-4 transition-colors group-hover:decoration-[#aacceb]">
          @dpu.ac.th
        </strong>
      </p>
    </LoginScene>
  );
}

export default function LoginScreen() {
  const t = useT();
  return (
    <Suspense fallback={<LoginScene><p role="status">{t("กำลังเตรียมหน้าเข้าสู่ระบบ...")}</p></LoginScene>}>
      <LoginForm />
    </Suspense>
  );
}
