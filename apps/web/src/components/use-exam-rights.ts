"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiGet } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { REPORT_FRESH_MS } from "@/lib/memory";
import type { ExamRights } from "@/lib/types";
import { useRemembered } from "@/lib/use-remembered";

// คนที่หมดสิทธิ์สอบของแต่ละคาบสอบ คำนวณทั้งเทอมเหมือนรายงาน จึงถามเฉพาะหน้าที่ต้องใช้
export function useExamRights(courseId: string, wanted: boolean, version = 0) {
  const router = useRouter();
  const [rights, setRights] = useRemembered<ExamRights>(`exam-rights:${courseId}`);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let stopped = false;
    apiGet<ExamRights>(`/courses/${courseId}/reports/exam-rights`, REPORT_FRESH_MS)
      .then((next) => {
        if (stopped) return;
        setRights(next);
        setError(null);
      })
      .catch(async (e: unknown) => {
        const message = await handleApiError(e, router);
        if (!stopped) setError(message);
      });
    return () => { stopped = true; };
  }, [courseId, wanted, version, router, setRights]);

  return wanted ? { rights, error } : { rights: null, error: null };
}
