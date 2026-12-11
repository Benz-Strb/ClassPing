"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { Me } from "@/lib/types";

export default function DocumentsPage() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Me>("/me").then(setMe).catch(async (value: unknown) => {
      setError(await handleApiError(value, router));
    });
  }, [router]);

  if (error) return <p className="p-6 text-red-700" role="alert">{error}</p>;
  if (!me) return <p className="p-6" role="status">กำลังโหลดเอกสาร...</p>;

  return (
    <main className="mx-auto space-y-6 p-4 sm:p-6 cp-enter">
      <header className={ui.pageHeader}>
        <div>
          <h1>เอกสาร</h1>
          <p className="mt-1 text-sm text-cp-muted">จัดการคำขอลา</p>
        </div>
      </header>
      <section className={ui.surface} aria-label="ประเภทเอกสาร">
        <Link href={me.role === "admin" ? "/admin/leave-statuses" : "/leave/review"} className={`${ui.toolLink} !border-t-0`}>
          <span>
            <strong className="block text-cp-ink">การลา</strong>
            <small className="mt-0.5 block text-xs text-cp-muted">{me.role === "admin" ? "ติดตามสถานะการพิจารณาคำขอลา" : "ตรวจเอกสารและพิจารณาคำขอลา"}</small>
          </span>
          <span aria-hidden="true" className="text-lg text-cp-action">&rsaquo;</span>
        </Link>
      </section>
    </main>
  );
}
