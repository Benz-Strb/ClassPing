"use client";

import { confirmAction } from "@/components/notifications";

import { useRouter } from "next/navigation";
import { RetryButton } from "@/components/retry-button";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { badgeClass, ui } from "@/lib/ui";
import type { AdminUser, Role } from "@/lib/types";

const ROLE_LABEL: Record<Role, string> = {
  student: "นักศึกษา",
  teacher: "อาจารย์",
  admin: "ผู้ดูแล",
};

export default function AdminUsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AdminUser[]>("/admin/users")
      .then(setUsers)
      .catch(async (value: unknown) =>
        setError(await handleApiError(value, router)),
      );
  }, [router]);

  async function changeRole(user: AdminUser, role: Role) {
    setBusyIds((current) => new Set(current).add(user.id));
    setError(null);
    setStatus(null);
    try {
      const updated = await apiFetch<AdminUser>(
        `/admin/users/${user.id}/role`,
        {
          method: "PATCH",
          body: JSON.stringify({ role }),
        },
      );
      setUsers(
        (current) =>
          current?.map((item) => (item.id === user.id ? updated : item)) ??
          null,
      );
      setStatus(`เปลี่ยนบทบาทของ ${user.fullName ?? user.email} แล้ว`);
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

  async function withdrawConsent(user: AdminUser) {
    if (
      !(await confirmAction(
        `ถอนความยินยอมของ ${user.fullName ?? user.email}? ระบบจะลบข้อมูลใบหน้าและความยินยอม และผู้ใช้ต้องให้ความยินยอมใหม่ก่อนลงทะเบียนใบหน้าอีกครั้ง`,
      ))
    )
      return;
    setBusyIds((current) => new Set(current).add(user.id));
    setError(null);
    setStatus(null);
    try {
      await apiFetch(`/users/${user.id}/face?withdraw=1`, { method: "DELETE" });
      setUsers(
        (current) =>
          current?.map((item) =>
            item.id === user.id ? { ...item, hasFace: false } : item,
          ) ?? null,
      );
      setStatus(`ถอนความยินยอมของ ${user.fullName ?? user.email} แล้ว`);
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

  async function resetFace(user: AdminUser) {
    if (
      !(await confirmAction(`รีเซ็ตใบหน้าของ ${user.fullName ?? user.email} หรือไม่`))
    )
      return;
    setBusyIds((current) => new Set(current).add(user.id));
    setError(null);
    setStatus(null);
    try {
      await apiFetch(`/users/${user.id}/face`, { method: "DELETE" });
      setUsers(
        (current) =>
          current?.map((item) =>
            item.id === user.id ? { ...item, hasFace: false } : item,
          ) ?? null,
      );
      setStatus(`รีเซ็ตใบหน้าของ ${user.fullName ?? user.email} แล้ว`);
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

  return (
    <section aria-labelledby="users-title" className="grid min-w-0 gap-4 cp-enter">
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-2">
        <h2 id="users-title" className="text-[clamp(21px,2.4vw,26px)] font-semibold">
          ผู้ใช้ทั้งหมด
        </h2>
        {users && (
          <p className="rounded-full bg-cp-selected px-2.5 py-0.5 text-[13px] font-semibold text-cp-action-hover tabular-nums">
            {users.length.toLocaleString("th-TH")} คน
          </p>
        )}
      </div>
      {error && (
        <p role="alert">
          {error}
        </p>
      )}
      {status && <p role="status" className={badgeClass("success")}>{status}</p>}
      {users === null ? (
        error ? <RetryButton /> : <p role="status" className={ui.feedback}>กำลังโหลดผู้ใช้...</p>
      ) : users.length === 0 ? (
        <p className={ui.feedback}>ยังไม่มีผู้ใช้</p>
      ) : (
        <div className={ui.tableWrap} role="region" aria-labelledby="users-title" tabIndex={0}>
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr>
                <th scope="col" className="w-[34%] px-4 py-3 font-medium">
                  ผู้ใช้
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  บทบาท
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  ใบหน้า
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  จัดการ
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} aria-busy={busyIds.has(user.id)}>
                  <td className="px-4 py-3 align-middle">
                    <span className="block font-semibold text-cp-ink [overflow-wrap:anywhere]">
                      {user.fullName ?? "ไม่ระบุชื่อ"}
                    </span>
                    <span className="block text-[13px] text-cp-muted [overflow-wrap:anywhere]">{user.email}</span>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <label className="sr-only" htmlFor={`role-${user.id}`}>
                      บทบาทของ {user.email}
                    </label>
                    <select
                      id={`role-${user.id}`}
                      value={user.role}
                      disabled={busyIds.has(user.id)}
                      onChange={(event) =>
                        void changeRole(user, event.target.value as Role)
                      }
                      className="admin-users-role min-h-[42px] w-full min-w-[112px] max-w-[144px] rounded-[9px] border border-cp-border-strong bg-cp-surface px-3 py-2 font-medium text-cp-ink enabled:cursor-pointer enabled:hover:border-cp-action enabled:hover:bg-cp-selected disabled:opacity-65"
                    >
                      {(Object.keys(ROLE_LABEL) as Role[]).map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABEL[role]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <span
                      className={badgeClass(user.hasFace ? "success" : "neutral")}
                      data-registered={user.hasFace}
                    >
                      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {user.hasFace ? "ลงทะเบียนแล้ว" : "ยังไม่ลงทะเบียน"}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-middle">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!user.hasFace || busyIds.has(user.id)}
                        onClick={() => void resetFace(user)}
                        className={ui.btnSecondarySm}
                      >
                        รีเซ็ตใบหน้า
                      </button>
                      <button
                        type="button"
                        disabled={busyIds.has(user.id)}
                        onClick={() => void withdrawConsent(user)}
                        className={ui.btnDangerSm}
                      >
                        ถอนความยินยอม
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
