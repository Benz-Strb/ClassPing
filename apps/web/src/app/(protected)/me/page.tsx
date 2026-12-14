"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { WeeklyTimetable, type TimetableEntry } from "@/components/weekly-timetable";
import Link from "next/link";
import { TimetableImport } from "@/components/timetable-import";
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

  const [rows, setRows] = useState<TimetableEntry[]>([]);
  const [importing, setImporting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [revision, setRevision] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (me?.role !== "teacher") return;
    let active = true;
    apiFetch<TimetableEntry[]>("/teacher/timetable").then(value => {
      if (active) { setRows(value); setLoadFailed(false); }
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [me?.role, me?.id, revision, refresh]);

  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState(false);

  async function resetTimetable() {
    if (!window.confirm("ล้างตารางประจำทุกวิชาและการเปลี่ยนคาบเฉพาะวันทั้งหมดของคุณ? รายวิชาและประวัติเช็กชื่อจะยังอยู่ แต่กู้คืนตารางเดิมไม่ได้")) return;
    setResetting(true);
    setResetError(false);
    try {
      await apiFetch("/teacher/timetable", { method: "DELETE" });
      setRows([]);
      setRevision(v => v + 1);
    } catch {
      setResetError(true);
    } finally {
      setRefresh(v => v + 1);
      setResetting(false);
    }
  }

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
      {me.role === "teacher" && <section className={`${ui.surface} space-y-4`}>
        <h2>ตารางสอนของฉัน</h2>
        <p className="text-sm text-cp-muted">นำเข้าตารางสอนเพื่อสร้างรายวิชาและคาบเรียนจากไฟล์เดียว</p>
        {loadFailed ? <button className={ui.btnSecondarySm} onClick={() => setRevision(v => v + 1)}>โหลดตารางสอนอีกครั้ง</button>
          : <WeeklyTimetable title="ตารางสอนที่บันทึกแล้ว" rows={rows} />}
        <fieldset disabled={resetting} className="flex min-w-0 flex-wrap items-center gap-3">
          <TimetableImport key={revision} onBusyChange={setImporting}
            onImported={() => { setResetError(false); setRefresh(v => v + 1); }} />
          <button type="button" className={ui.btnDanger} onClick={resetTimetable}
            disabled={resetting || importing || loadFailed || !rows.length}>
            {resetting ? "กำลังรีเซ็ต…" : "รีเซ็ตตารางเรียน"}
          </button>
        </fieldset>
        {resetError && <p role="alert" className="text-sm text-cp-danger">รีเซ็ตไม่สำเร็จ กรุณาตรวจสอบตารางแล้วลองอีกครั้ง</p>}
        <Link href="/courses" className="block text-sm font-medium text-cp-action">เพิ่มหรือแก้ไขรายวิชา →</Link>
      </section>}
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
