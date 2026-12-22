"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { RowLink } from "@/components/teacher-home";
import { apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import type { Me } from "@/lib/types";
import { ui } from "@/lib/ui";
import { CardSkeleton } from "@/components/skeleton";

export default function DocumentsPage() {
  const router = useRouter();
  const [me, setMe] = useRemembered<Me>("documents-me");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Me>("/me").then(setMe).catch(async (value: unknown) => {
      setError(await handleApiError(value, router));
    });
  }, [router, setMe]);

  return (
    <main>
      <header className={ui.pageHeader}><h1>เอกสาร</h1></header>
      {!me ? error ? <p role="alert">{error}</p> : <CardSkeleton rows={1} /> : (
        <section className={ui.surface} aria-label="ประเภทเอกสาร">
          <ul className="cp-rows">
            {me.role === "admin"
              ? <RowLink href="/admin/leave-statuses" title="ใบลา" detail="ดูว่าคำขอไหนตรวจแล้ว" />
              : <RowLink href="/leave/review" title="ใบลา" detail="ตรวจใบลาของนักศึกษา" />}
          </ul>
        </section>
      )}
    </main>
  );
}
