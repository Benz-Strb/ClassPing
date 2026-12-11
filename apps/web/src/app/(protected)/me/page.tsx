"use client";

import Link from "next/link";
import { ProfileAvatar } from "@/components/profile-avatar";
import { useRouter } from "next/navigation";
import { useWebUser } from "@/components/web-access";
import { supabase } from "@/lib/supabase";
import { badgeClass, ui } from "@/lib/ui";

interface Me {
  id: string;
  email: string;
  fullName: string | null;
  avatarUrl?: string | null;
  role: "student" | "teacher" | "admin";
  studentId: string | null;
}

const ROLE_LABEL: Record<Me["role"], string> = {
  student: "อาจารย์",
  teacher: "อาจารย์",
  admin: "ผู้ดูแลระบบ",
};

export default function MePage() {
  const router = useRouter();
  const me = useWebUser();

  async function signOut() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  if (!me) return <p role="status" className="p-6">กำลังโหลด...</p>;

  return (
    <main className="mx-auto max-w-[800px] space-y-6 p-6 cp-enter">
      <header className={ui.pageHeader}>
        <div>
          <h1>บัญชีของฉัน</h1>
          <p className="mt-1 text-sm text-cp-muted">ข้อมูลบัญชีมหาวิทยาลัยของคุณ</p>
        </div>
        <span className={badgeClass("info")}>{ROLE_LABEL[me.role]}</span>
      </header>
      <section className="flex flex-col items-start gap-4 rounded-[18px] border border-cp-border bg-cp-surface p-4.5 shadow-cp-sm sm:flex-row sm:items-center sm:gap-5 sm:p-6" aria-label="ข้อมูลบัญชี">
        <ProfileAvatar
          user={me}
          className="grid size-16 shrink-0 place-items-center rounded-full border-2 border-cp-selected-strong bg-cp-selected text-2xl font-semibold text-cp-action-hover"
        />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-cp-ink">{me.fullName ?? me.email}</h2>
          <p className="text-sm break-all text-cp-muted">{me.email}</p>
        </div>
      </section>
      <dl className="divide-y divide-cp-border rounded-[18px] border border-cp-border bg-cp-surface px-6 py-1 shadow-cp-sm">
        <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 py-4">
          <dt className="text-sm text-cp-muted">บทบาท</dt>
          <dd className="font-semibold text-cp-ink">{ROLE_LABEL[me.role]}</dd>
        </div>
        {me.studentId && (
          <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 py-4">
            <dt className="text-sm text-cp-muted">รหัสอาจารย์</dt>
            <dd className="font-mono font-semibold text-cp-ink">{me.studentId}</dd>
          </div>
        )}
      </dl>
      <div className="flex flex-wrap gap-3">
        {me.role === "admin" && (
          <Link href="/admin" className={ui.btnPrimary}>
            ระบบผู้ดูแล
          </Link>
        )}
        <button onClick={signOut} className={ui.btnDanger}>
          ออกจากระบบ
        </button>
      </div>
    </main>
  );
}
