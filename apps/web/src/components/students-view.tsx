"use client";

import { confirmAction } from "@/components/notifications";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { AddStudentsResult, RosterEntry } from "@/lib/types";
import { Photo } from "./photo";

export function StudentsView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [roster, setRoster] = useState<RosterEntry[] | null>(null);
  const [codes, setCodes] = useState("");
  const [result, setResult] = useState<AddStudentsResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [version, setVersion] = useState(0);
  const lastImageReload = useRef(0);

  // รูปโหลดไม่ได้มักเพราะ URL หมดอายุ (เปิดหน้าทิ้งไว้เกิน 10 นาที) โหลดรายชื่อใหม่ให้ได้ URL ใหม่
  function reloadOnImageError() {
    if (Date.now() - lastImageReload.current < 30_000) return;
    lastImageReload.current = Date.now();
    setVersion((v) => v + 1);
  }

  useEffect(() => {
    apiFetch<RosterEntry[]>(`/courses/${id}/students`)
      .then((rows) => {
        setRoster(rows);
        setError(null);
      })
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, version]);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      setResult(
        await apiFetch<AddStudentsResult>(`/courses/${id}/students`, {
          method: "POST",
          body: JSON.stringify({ codes }),
        }),
      );
      setCodes("");
      setVersion((v) => v + 1);
    } catch (e) {
      setError(await handleApiError(e, router));
    } finally {
      setSaving(false);
    }
  }

  async function remove(code: string) {
    if (!(await confirmAction(`เอา ${code} ออกจากวิชาใช่ไหม`))) return;
    setError(null);
    try {
      await apiFetch(`/courses/${id}/students/${code}`, { method: "DELETE" });
      setVersion((v) => v + 1);
    } catch (e) {
      setError(await handleApiError(e, router));
    }
  }

  return (
    <section className="grid grid-cols-1 gap-6 cp-enter" onErrorCapture={reloadOnImageError}>
      <form onSubmit={add} className={`${ui.surface} max-w-[720px] space-y-3`}>
        <h2 className="font-semibold">เพิ่มนักศึกษาด้วยรหัส</h2>
        <p className="text-sm text-gray-600">
          ใส่ได้หลายรหัส เว้นวรรคหรือขึ้นบรรทัดใหม่
        </p>
        <textarea
          required
          rows={4}
          value={codes}
          onChange={(e) => setCodes(e.target.value)}
          placeholder={"66112106\n66112126"}
          aria-label="รหัสนักศึกษาที่ต้องการเพิ่ม" className="w-full rounded-lg border px-3 py-2"
        />
        <button
          disabled={saving}
          className="rounded-lg action-filled px-4 py-2 disabled:opacity-50"
        >
          {saving ? "กำลังเพิ่ม..." : "เพิ่ม"}
        </button>
        {result && (
          <div className="space-y-1 text-sm">
            <p className="text-green-700">เพิ่มแล้ว {result.added.length} คน</p>
            {result.alreadyEnrolled.length > 0 && (
              <p className="text-gray-600">มีอยู่แล้ว {result.alreadyEnrolled.length} คน</p>
            )}
            {result.invalid.length > 0 && (
              <p className="text-red-600">ไม่ใช่รหัสนักศึกษา: {result.invalid.join(", ")}</p>
            )}
          </div>
        )}
      </form>

      {error && <p className="text-red-600">{error}</p>}

      {roster === null ? (
        error ? (
          <button
            onClick={() => {
              setError(null);
              setVersion((v) => v + 1);
            }}
            className="rounded-lg border px-4 py-2"
          >
            ลองใหม่
          </button>
        ) : (
          <p>กำลังโหลด...</p>
        )
      ) : roster.length === 0 ? (
        <p className={ui.feedback}>ยังไม่มีนักศึกษาในวิชานี้</p>
      ) : (
        <div className={ui.tableWrap}>
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="px-4 py-3">รูป</th>
                <th className="px-4 py-3">รหัส</th>
                <th className="px-4 py-3">ชื่อ</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {roster.map((student) => (
                <tr key={student.studentCode}>
                  <td className="px-4 py-3">
                    {student.faceImageUrl ? (
                      <Photo src={student.faceImageUrl} size="h-12 w-12 rounded-xl object-cover" />
                    ) : (
                      <div className="h-12 w-12 rounded-xl bg-cp-bg-elevated" />
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono font-medium text-cp-ink">{student.studentCode}</td>
                  <td className="px-4 py-3">{student.fullName ?? "-"}</td>
                  <td className="px-4 py-3">
                    {!student.hasLoggedIn ? (
                      <Badge tone="gray">ยังไม่เคย login</Badge>
                    ) : !student.faceEnrolled ? (
                      <Badge tone="yellow">ยังไม่ลงทะเบียนหน้า</Badge>
                    ) : (
                      <Badge tone="green">พร้อมเช็คชื่อ</Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => remove(student.studentCode)}
                      className={ui.btnDangerSm}
                    >
                      เอาออก
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-cp-border bg-cp-surface-subtle px-4 py-2.5 text-sm font-medium text-cp-muted">ทั้งหมด {roster.length} คน</p>
        </div>
      )}
    </section>
  );
}

const TONES = {
  gray: "bg-gray-100 text-gray-700",
  yellow: "bg-yellow-100 text-yellow-800",
  green: "bg-green-100 text-green-800",
};

function Badge({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs ${TONES[tone]}`}>{children}</span>;
}
