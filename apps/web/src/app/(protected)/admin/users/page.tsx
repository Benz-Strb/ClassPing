"use client";

import { academicYearOf, userGroups } from "@/lib/admin-groups";
import { bangkokDate } from "@/lib/time";
import { confirmAction } from "@/components/notifications";

import { useRouter } from "next/navigation";
import { Select } from "@/components/controls";
import { RetryButton } from "@/components/retry-button";
import { Tabs } from "@/components/tabs";
import { useEffect, useState } from "react";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { AdminUser, Role } from "@/lib/types";
import { Bone, Skeleton, TableSkeleton, TextBone, titleWidth } from "@/components/skeleton";
import { ROLE_NAME } from "@/components/account-menu";
import { useLang, useT } from "@/lib/i18n";

const ROLE_LABEL: Record<Role, string> = {
  student: "นักศึกษา",
  teacher: "อาจารย์",
  admin: "ผู้ดูแล",
};

const nameOf = (user: AdminUser) => user.fullName ?? user.email;

export default function AdminUsersPage() {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  const [query, setQuery] = useState("");
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [users, setUsers] = useRemembered<AdminUser[]>("admin-users");
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    apiGet<AdminUser[]>("/admin/users")
      .then(setUsers)
      .catch(async (value: unknown) =>
        setError(await handleApiError(value, router)),
      );
  }, [router, setUsers]);

  // ทำทีละคน ระหว่างรอปิดปุ่มเฉพาะแถวนั้น
  async function run(user: AdminUser, done: string, action: () => Promise<AdminUser>) {
    setBusyIds((current) => new Set(current).add(user.id));
    setError(null);
    setStatus(null);
    try {
      const updated = await action();
      setUsers((current) => current?.map((item) => (item.id === user.id ? updated : item)) ?? null);
      setStatus(done);
    } catch (value) {
      setError(await handleApiError(value, router));
    } finally {
      setBusyIds((current) => {
        const next = new Set(current);
        next.delete(user.id);
        return next;
      });
    }
  }

  const changeRole = (user: AdminUser, role: Role) => run(user, `เปลี่ยนบทบาทของ ${nameOf(user)} แล้ว`, async () => {
    const updated = await apiFetch<AdminUser>(`/admin/users/${user.id}/role`, { method: "PATCH", body: JSON.stringify({ role }) });
    // แถวย้ายกลุ่ม กลับมาดูทั้งหมดจะได้ไม่หายไปจากจอ
    setRoleFilter("all");
    return updated;
  });

  async function withdrawConsent(user: AdminUser) {
    if (!(await confirmAction(`ข้อมูลใบหน้าและความยินยอมของ ${nameOf(user)} จะถูกลบ ถ้าจะใช้ใบหน้าอีกต้องให้ความยินยอมใหม่`, { title: "ถอนความยินยอม?", confirmLabel: "ถอนความยินยอม", danger: true }))) return;
    void run(user, `ถอนความยินยอมของ ${nameOf(user)} แล้ว`, async () => {
      await apiFetch(`/users/${user.id}/face?withdraw=1`, { method: "DELETE" });
      return { ...user, hasFace: false };
    });
  }

  async function resetFace(user: AdminUser) {
    if (!(await confirmAction(`${nameOf(user)} ต้องลงทะเบียนใบหน้าใหม่ในแอป`, { title: "รีเซ็ตใบหน้า?", confirmLabel: "รีเซ็ต", danger: true }))) return;
    void run(user, `รีเซ็ตใบหน้าของ ${nameOf(user)} แล้ว`, async () => {
      await apiFetch(`/users/${user.id}/face`, { method: "DELETE" });
      return { ...user, hasFace: false };
    });
  }

  const currentYear = academicYearOf(bangkokDate(new Date()));
  const academicYear = selectedYear ?? currentYear;
  const search = query.trim().toLowerCase();
  const searched = (users ?? []).filter(user =>
    [user.fullName, user.email, user.studentId].some(value => value?.toLowerCase().includes(search))
  );
  const filtered = searched.filter(user => roleFilter === "all" || roleFilter === user.role);
  const groups = userGroups(filtered, academicYear);

  return (
    <>
      <header className="cp-band grid gap-2.5">
        <div className="flex min-h-11 items-center"><h1>{t("ผู้ใช้")}</h1></div>
        {users?.length !== 0 && (
          <Tabs label={t("กรองตามบทบาท")} value={roleFilter} onChange={setRoleFilter} options={(["all", "student", "teacher", "admin"] as const).map((role) => ({
            value: role,
            label: <>{role === "all" ? t("ทั้งหมด") : t(ROLE_LABEL[role])} <span className="tabular-nums">{!users ? "" : role === "all" ? searched.length : searched.filter((user) => user.role === role).length}</span></>,
          }))} />
        )}
      </header>
      {error && <p role="alert">{t(error)}</p>}
      {status && <p role="status" className="rounded-xl bg-cp-selected px-4 py-2.5 !text-cp-ink">{t(status)}</p>}
      {users === null ? (
        error ? <div><RetryButton /></div> : (
          <section className={ui.surface} aria-label={t("รายชื่อผู้ใช้")}>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <input type="search" disabled readOnly value="" className="w-80 max-sm:w-full" aria-label={t("ค้นชื่อ อีเมล หรือรหัส")} placeholder={t("ค้นชื่อ อีเมล หรือรหัส")} />
              <div className="flex items-center gap-3">{t("ปีการศึกษา ")}<Select disabled aria-label={t("ปีการศึกษา")} className="w-28" value={academicYear} onChange={() => {}}><option value={academicYear}>{academicYear}</option></Select></div>
            </div>
            <Skeleton className="flex min-h-13 items-center gap-3 border-t border-cp-border text-lg"><TextBone className="w-24" /><TextBone className="w-12" /></Skeleton>
            <TableSkeleton
              className="cp-stack table-fixed sm:min-w-[720px]"
              head={[{ label: t("ชื่อ") }, { label: t("บทบาท"), className: "w-40" }, { label: t("ใบหน้า"), className: "w-44" }, { label: "", className: "w-64" }]}
              cells={(index) => (
                <>
                  <td><p><TextBone className={titleWidth(index)} /></p><p className="text-sm"><TextBone className="w-40" /></p></td>
                  <td><Bone className="h-11 w-32 !rounded-xl" /></td>
                  <td><TextBone className="w-24" /></td>
                  <td className="text-right"><TextBone className="w-24" /></td>
                </>
              )}
            />
          </section>
        )
      ) : users.length === 0 ? (
        <p className={ui.feedback}>{t("ยังไม่มีผู้ใช้")}</p>
      ) : (
        <section className={ui.surface} aria-label={t("รายชื่อผู้ใช้")}>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
            <input type="search" className="w-80 max-sm:w-full" aria-label={t("ค้นชื่อ อีเมล หรือรหัส")} placeholder={t("ค้นชื่อ อีเมล หรือรหัส")} value={query} onChange={(event) => setQuery(event.target.value)} />
            <label className="flex items-center gap-3">
              {t("ปีการศึกษา")}
              <Select className="w-28" value={academicYear} onChange={(event) => setSelectedYear(Number(event.target.value))}>
                {[currentYear + 1, currentYear, currentYear - 1, currentYear - 2].map((year) => <option key={year} value={year}>{year}</option>)}
              </Select>
            </label>
          </div>
          {!filtered.length && <p className="text-cp-muted">{t("ไม่พบ")}</p>}
          {groups.map((group) => group.members.length > 0 && (
            <details key={group.key + search} open className="min-w-0 border-t border-cp-border">
              <summary className="flex min-h-13 items-center gap-3 text-lg font-medium">
                {t(group.title)} <span className="text-sm font-normal text-cp-muted">{t(`${group.members.length} คน`)}</span>
              </summary>
              <div className={`${ui.tableWrap} pb-3`} role="region" aria-label={t(group.title)} tabIndex={0}>
                <table className="cp-stack table-fixed sm:min-w-[720px]">
                  <thead>
                    <tr><th scope="col">{t("ชื่อ")}</th><th scope="col" className="w-40">{t("บทบาท")}</th><th scope="col" className="w-44">{t("ใบหน้า")}</th><th className="w-64"><span className="sr-only">{t("จัดการ")}</span></th></tr>
                  </thead>
                  <tbody>
                    {group.members.map((user) => (
                      <tr key={user.id} aria-busy={busyIds.has(user.id)}>
                        <td>
                          <p className="[overflow-wrap:anywhere]"><strong className="font-semibold">{user.fullName ?? t("ไม่ระบุชื่อ")}</strong> {user.role === "student" && user.studentId && <span className="text-cp-muted">{user.studentId}</span>}</p>
                          <p className="text-sm text-cp-muted [overflow-wrap:anywhere]">{user.email}</p>
                        </td>
                        <td>
                          <Select className="w-32" aria-label={t(`บทบาทของ ${user.email}`)} value={user.role} disabled={busyIds.has(user.id)} onChange={(event) => void changeRole(user, event.target.value as Role)}>
                            {(Object.keys(ROLE_LABEL) as Role[]).map((role) => <option key={role} value={role}>{ROLE_NAME[lang][role]}</option>)}
                          </Select>
                        </td>
                        <td className={user.hasFace ? "" : "text-cp-muted"}>{t(user.hasFace ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน")}</td>
                        <td>
                          <div className="-mr-2.5 flex justify-end">
                            {user.hasFace && <button type="button" disabled={busyIds.has(user.id)} onClick={() => void resetFace(user)} className={ui.link}>{t("รีเซ็ตใบหน้า")}</button>}
                            <button type="button" disabled={busyIds.has(user.id)} onClick={() => void withdrawConsent(user)} className={ui.link} data-tone="quiet">{t("ถอนความยินยอม")}</button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
