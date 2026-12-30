"use client";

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
  const logo = useRef<HTMLHeadingElement>(null);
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
        setSignInError(error instanceof Error ? error.message : 'เข้าสู่ระบบไม่ได้ ลองใหม่');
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
    <LoginScene logo={logo}>
      <button
        type="button"
        className="signin-google cp-press flex min-h-14 w-full cursor-pointer items-center justify-center gap-3 rounded-xl bg-white px-4 py-3 text-[15px] font-semibold text-cp-on-bright hover:bg-[#e6f0f9] focus-visible:outline-[#a9cceb] disabled:cursor-wait disabled:opacity-75"
        onClick={signIn}
        disabled={loading}
        aria-busy={loading}
      >
        {loading
          ? <span className="signin-spinner size-5 shrink-0 rounded-full border-2 border-current border-r-transparent" aria-hidden="true" />
          : (
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="shrink-0">
              <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.9-1.75 2.98-4.33 2.98-7.36Z" />
              <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.04.96-3.38.96-2.6 0-4.81-1.76-5.6-4.13H3.05v2.59A10 10 0 0 0 12 22Z" />
              <path fill="#FBBC05" d="M6.4 13.91a6 6 0 0 1 0-3.82V7.5H3.05a10 10 0 0 0 0 9l3.35-2.59Z" />
              <path fill="#EA4335" d="M12 5.96c1.47 0 2.79.51 3.82 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.95 5.5l3.35 2.59C7.19 7.72 9.4 5.96 12 5.96Z" />
            </svg>
          )}
        {t(loading ? (opening ? 'กำลังเปิดหน้าแรก...' : 'กำลังเลือกบัญชี...') : 'เข้าสู่ระบบด้วย Google')}
      </button>

      {error && (
        <p role="alert" className="mt-3 rounded-xl border border-cp-danger-border bg-cp-danger-bg px-3.5 py-3 text-[13px] text-cp-danger [overflow-wrap:anywhere]">
          {t(error)}
        </p>
      )}

      {/* สองบรรทัดนี้ใช้ที่เดียวกัน ปุ่มข้างบนจะได้ไม่ขยับ */}
      <div className="mt-2 grid min-h-10 place-items-center text-[13px] text-balance md:mt-3">
        {loading && !opening
          ? <button type="button" className="min-h-10 cursor-pointer border-0 bg-transparent px-4 hover:text-white hover:underline focus-visible:outline-[#a9cceb]" onClick={cancelLogin}>{t("ยกเลิก")}</button>
          : <p>{t("อาจารย์และผู้ดูแลระบบ ใช้บัญชี @dpu.ac.th")}</p>}
      </div>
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
