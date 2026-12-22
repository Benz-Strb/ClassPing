"use client";

import { ui } from "@/lib/ui";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <section className={`${ui.surface} w-full max-w-md`}>
        <h1 className="!text-2xl">โหลดหน้าไม่สำเร็จ</h1>
        <p role="alert" className="mt-3">ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง</p>
        <button type="button" className={`${ui.btnPrimary} mt-5`} onClick={() => retry()}>ลองใหม่</button>
      </section>
    </main>
  );
}
