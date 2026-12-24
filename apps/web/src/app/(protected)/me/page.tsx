"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { confirmAction, notify } from "@/components/notifications";
import { ProfileAvatar } from "@/components/profile-avatar";
import { TimetableImport } from "@/components/timetable-import";
import { useWebUser } from "@/components/web-access";
import { WeeklyTimetable, type TimetableEntry } from "@/components/weekly-timetable";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { supabase } from "@/lib/supabase";
import type { Role } from "@/lib/types";
import { ui } from "@/lib/ui";
import { PageSkeleton } from "@/components/skeleton";

const ROLE_LABEL: Record<Role, string> = { student: "นักศึกษา", teacher: "อาจารย์", admin: "ผู้ดูแล" };

export default function MePage() {
  const router = useRouter();
  const me = useWebUser();

  async function signOut() {
    await supabase.auth.signOut({ scope: "local" });
    router.replace("/login");
  }

  if (!me) return <main><PageSkeleton /></main>;

  return (
    <main>
      <header className={ui.pageHeader}><h1>บัญชี</h1></header>
      <section className={`${ui.surface} w-full max-w-[560px]`} aria-label="ข้อมูลบัญชี">
        <div className="flex items-center gap-4">
          <ProfileAvatar user={me} className="grid size-14 shrink-0 place-items-center rounded-full bg-cp-selected font-display text-xl font-semibold" />
          <div className="min-w-0">
            <h2 className="[overflow-wrap:anywhere]">{me.fullName ?? me.email}</h2>
            <p className="break-all text-cp-muted">{me.email}</p>
          </div>
        </div>
        <dl className="mt-4 flex justify-between gap-4 border-t border-cp-border pt-4">
          <dt className="text-cp-muted">บทบาท</dt>
          <dd>{ROLE_LABEL[me.role]}</dd>
        </dl>
        <button type="button" onClick={signOut} className={`${ui.btnSecondary} mt-5`}>ออกจากระบบ</button>
      </section>
      {me.role === "teacher" && <Timetable />}
    </main>
  );
}

function Timetable() {
  const [saved, setRows] = useRemembered<TimetableEntry[]>("timetable");
  const rows = saved ?? [];
  const [importing, setImporting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  // เปลี่ยนแล้วฟอร์มนำเข้าเริ่มใหม่
  const [revision, setRevision] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState(false);

  useEffect(() => {
    let active = true;
    apiGet<TimetableEntry[]>("/teacher/timetable").then(value => {
      if (active) { setRows(value); setLoadFailed(false); }
    }).catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [revision, refresh, setRows]);

  async function reset() {
    if (!(await confirmAction("ตารางประจำทุกวิชาและคาบที่เปลี่ยนเฉพาะวันจะถูกลบทั้งหมด กู้คืนไม่ได้\nรายวิชาและประวัติเช็กชื่อยังอยู่", { title: "ล้างตารางสอน?", confirmLabel: "ล้างตาราง", danger: true }))) return;
    setResetting(true);
    setResetError(false);
    try {
      await apiFetch("/teacher/timetable", { method: "DELETE" });
      setRows([]);
      setRevision(v => v + 1);
      notify("ล้างตารางสอนแล้ว");
    } catch {
      setResetError(true);
    } finally {
      setRefresh(v => v + 1);
      setResetting(false);
    }
  }

  return (
    <section className={ui.surface} aria-label="ตารางสอน">
      {loadFailed ? (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <p role="alert">โหลดตารางสอนไม่สำเร็จ</p>
          <button type="button" className={ui.btnSecondarySm} onClick={() => setRefresh(v => v + 1)}>ลองใหม่</button>
        </div>
      ) : rows.length > 0 ? <WeeklyTimetable title="ตารางสอนที่บันทึกแล้ว" rows={rows} /> : (
        <>
          <h2>ตารางสอน</h2>
          <p className="mt-1 text-cp-muted">อัปโหลดตารางจากมหาวิทยาลัย แล้วระบบจะสร้างรายวิชาและคาบเรียนให้</p>
        </>
      )}
      {resetError && <p role="alert" className="mt-4">ล้างตารางไม่สำเร็จ ลองใหม่อีกครั้ง</p>}
      <fieldset disabled={resetting} className="mt-4 flex min-w-0 flex-wrap items-center justify-between gap-2.5">
        <TimetableImport key={revision} onBusyChange={setImporting} onImported={() => { setResetError(false); setRefresh(v => v + 1); }} />
        {rows.length > 0 && !loadFailed && (
          <button type="button" className={`${ui.link} -mr-2.5`} data-tone="quiet" disabled={resetting || importing} onClick={() => void reset()}>{resetting ? "กำลังล้าง..." : "ล้างตารางสอน"}</button>
        )}
      </fieldset>
    </section>
  );
}
