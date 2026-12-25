"use client";

import { confirmAction, notify } from "@/components/notifications";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import type { Course } from "@/lib/types";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/i18n";

export function DeleteCourseButton({ course, disabled = false, onDeleted, onError }: {
  course: Course;
  disabled?: boolean;
  onDeleted: () => void;
  onError: (message: string | null) => void;
}) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    const label = `${course.code} ${course.name}${course.section ? ` กลุ่ม ${course.section}` : ''}`;
    if (!(await confirmAction(`${label}\nตารางเรียน รายชื่อนักศึกษา และผลเข้าเรียนของวิชานี้จะถูกลบด้วย และกู้คืนไม่ได้`, { title: 'ลบรายวิชานี้?', confirmLabel: 'ลบวิชา', danger: true }))) return;
    setBusy(true);
    onError(null);
    try {
      await apiFetch(`/courses/${course.id}`, { method: 'DELETE' });
      notify(`ลบวิชา ${course.code} แล้ว`);
      onDeleted();
    } catch (cause) {
      onError(await handleApiError(cause, router));
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className={ui.link} data-tone="quiet" disabled={disabled || busy} onClick={() => void remove()} aria-label={t(`ลบวิชา ${course.code}${course.section ? t(` กลุ่ม ${course.section}`) : ''}`)}>
      {t(busy ? 'กำลังลบ...' : 'ลบ')}
    </button>
  );
}
