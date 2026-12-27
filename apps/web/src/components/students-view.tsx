"use client";

import { SearchInput } from "./controls";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { confirmAction, notify } from "@/components/notifications";
import { apiFetch, apiGet } from "@/lib/api";
import { useAutoRefresh } from "@/lib/use-auto-refresh";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { PHOTO_LINK_MS } from "@/lib/memory";
import { ui } from "@/lib/ui";
import type { RosterEntry } from "@/lib/types";
import { AddStudents } from "./add-students";
import { Icon } from "./icon";
import { Photo } from "./photo";
import { Bone, TableSkeleton, TextBone, titleWidth } from "./skeleton";
import { useT } from "@/lib/i18n";

const REFRESH_MS = 30_000;
// ลิงก์รูปเปลี่ยนทุกครั้งที่โหลด เทียบเฉพาะข้อมูลที่แสดง
const rosterKey = (rows: RosterEntry[]) =>
  JSON.stringify(rows.map((row) => [row.studentCode, row.fullName, row.hasLoggedIn, row.faceEnrolled]));
const stateOf = (student: RosterEntry) => (!student.hasLoggedIn ? "ยังไม่เคยเข้าแอป" : !student.faceEnrolled ? "ยังไม่ลงทะเบียนใบหน้า" : null);

// จอมือถือ สถานะลงไปอยู่ใต้ชื่อ ปุ่มอยู่ขวาของชื่อ
const BELOW_NAME = "max-sm:order-1 max-sm:basis-full max-sm:!pl-13";

export function StudentsView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [roster, setRoster] = useRemembered<RosterEntry[]>(`students:${id}`, { maxAge: PHOTO_LINK_MS });
  const [query, setQuery] = useState("");
  const [onlyNotReady, setOnlyNotReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [version, setVersion] = useState(0);
  const lastImageReload = useRef(0);

  // รูปโหลดไม่ได้มักเพราะ URL หมดอายุ (เปิดหน้าทิ้งไว้เกิน 10 นาที) โหลดรายชื่อใหม่ให้ได้ URL ใหม่
  function reloadOnImageError() {
    if (Date.now() - lastImageReload.current < 30_000) return;
    lastImageReload.current = Date.now();
    setVersion((v) => v + 1);
  }

  useEffect(() => {
    // โหลดซ้ำเพราะรูปหมดอายุต้องได้ลิงก์ใหม่เสมอ
    apiGet<RosterEntry[]>(`/courses/${id}/students`, version ? 0 : undefined)
      .then((rows) => {
        setRoster(rows);
        setError(null);
      })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, version, setRoster]);

  // นักศึกษาส่งตารางเรียนหรือลงทะเบียนใบหน้าแล้วขึ้นเอง ไม่มีอะไรเปลี่ยนก็ไม่โหลดรูปใหม่
  useAutoRefresh(async () => {
    const before = roster;
    const rows = await apiFetch<RosterEntry[]>(`/courses/${id}/students`);
    if (before) setRoster((current) => (current === before && rosterKey(rows) !== rosterKey(before) ? rows : current));
  }, REFRESH_MS, roster !== null);

  async function remove(student: RosterEntry) {
    const name = student.fullName ? `${student.fullName} (${student.studentCode})` : student.studentCode;
    if (!(await confirmAction(`${name} จะไม่อยู่ในรายชื่อวิชานี้`, { title: "เอาออกจากวิชา?", confirmLabel: "เอาออก", danger: true }))) return;
    setError(null);
    try {
      await apiFetch(`/courses/${id}/students/${student.studentCode}`, { method: "DELETE" });
      notify(`เอา ${student.fullName ?? student.studentCode} ออกแล้ว`);
      setVersion((v) => v + 1);
    } catch (e) {
      setError(await handleApiError(e, router));
    }
  }

  if (roster === null) {
    return error ? (
      <div role="alert">
        <p>{t(error)}</p>
        <button type="button" className={`${ui.btnSecondarySm} mt-2`} onClick={() => { setError(null); setVersion((v) => v + 1); }}>{t("ลองใหม่")}</button>
      </div>
    ) : (
      <section className={ui.surface} aria-label={t("นักศึกษา")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <h2>{t("นักศึกษา")}</h2>
          <div className="flex flex-1 flex-wrap justify-end gap-2.5">
            <SearchInput label={t("ค้นชื่อหรือรหัส")} className="max-sm:!w-auto max-sm:flex-1" disabled />
            <button type="button" disabled className={ui.btnPrimary}>{t("เพิ่มนักศึกษา")}</button>
          </div>
        </div>
        <TableSkeleton
          className="cp-stack"
          rows={9}
          head={[{ label: t("นักศึกษา") }, { label: t("สถานะ") }, { label: "" }]}
          cells={(index) => (
            <>
              <td className="!py-2"><div className="flex items-center gap-3"><Bone className="size-10 shrink-0 !rounded-xl" /><p className="flex flex-wrap gap-x-2.5"><TextBone className={titleWidth(index)} /><TextBone className="w-18" /></p></div></td>
              <td className={BELOW_NAME}><TextBone className="w-24" /></td>
              <td className="!py-1 text-right"><TextBone className="w-10 sm:mr-2.5" /></td>
            </>
          )}
        />
      </section>
    );
  }

  const notReady = roster.filter(stateOf).length;
  const search = query.trim().toLowerCase();
  const rows = roster
    .filter((student) => (!onlyNotReady || stateOf(student)) && `${student.fullName ?? ""} ${student.studentCode}`.toLowerCase().includes(search))
    .sort((a, b) => Number(!stateOf(a)) - Number(!stateOf(b)) || a.studentCode.localeCompare(b.studentCode));

  return (
    <section className={ui.surface} aria-labelledby="students-title" onErrorCapture={reloadOnImageError}>
      <div className={ui.sectionHeader}>
        <div className="flex flex-wrap items-center gap-x-4">
          <h2 id="students-title">{t(`นักศึกษา ${roster.length} คน`)}</h2>
          {notReady > 0 && (
            <button type="button" aria-pressed={onlyNotReady} className={`${ui.link} -ml-2.5 aria-pressed:bg-cp-selected`} onClick={() => setOnlyNotReady((value) => !value)}>
              {t(`ยังเช็กชื่อด้วยใบหน้าไม่ได้ ${notReady} คน`)}
            </button>
          )}
        </div>
        <div className="flex flex-1 flex-wrap justify-end gap-2.5">
          {roster.length > 0 && <SearchInput label={t("ค้นชื่อหรือรหัส")} className="max-sm:!w-auto max-sm:flex-1" value={query} onChange={setQuery} />}
          <button type="button" className={ui.btnPrimary} onClick={() => setAdding(true)}>{t("เพิ่มนักศึกษา")}</button>
        </div>
      </div>
      {error && <p role="alert" className="mb-3">{t(error)}</p>}
      {roster.length === 0 ? (
        <div className="text-cp-muted">
          <p>{t("ยังไม่มีนักศึกษาในวิชานี้")}</p>
          <p>{t("นักศึกษาที่อัปโหลดตารางเรียนตรงกับวิชานี้จะเข้ามาเอง")}</p>
        </div>
      ) : rows.length === 0 ? (
        <p className="text-cp-muted">{t("ไม่พบ")}</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className="cp-stack">
            <thead>
              <tr><th scope="col">{t("นักศึกษา")}</th><th scope="col">{t("สถานะ")}</th><th><span className="sr-only">{t("จัดการ")}</span></th></tr>
            </thead>
            <tbody>
              {rows.map((student) => (
                <tr key={student.studentCode}>
                  <td className="!py-2">
                    <div className="flex items-center gap-3">
                      {student.faceImageUrl ? <Photo src={student.faceImageUrl} size="size-10 shrink-0" /> : (
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-cp-bg-elevated text-cp-hint"><Icon name="user" /></span>
                      )}
                      <p className="flex min-w-0 flex-wrap gap-x-2.5">
                        <strong className="font-semibold">{student.fullName ?? t("ยังไม่มีชื่อ")}</strong>
                        <span className="text-cp-muted">{student.studentCode}</span>
                      </p>
                    </div>
                  </td>
                  <td className={BELOW_NAME}>
                    <span className="flex items-center gap-2">
                      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${stateOf(student) ? "bg-cp-late" : "bg-cp-present"}`} />
                      {t(stateOf(student) ?? "พร้อมเช็กชื่อ")}
                    </span>
                  </td>
                  <td className="!py-1 text-right">
                    <button type="button" className={`${ui.link} max-sm:-mr-2.5`} data-tone="quiet" onClick={() => void remove(student)}>{t("เอาออก")}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <AddStudents courseId={id} enrolled={roster.map((student) => student.studentCode)} open={adding} onClose={() => setAdding(false)} onAdded={() => setVersion((v) => v + 1)} />
    </section>
  );
}
