"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "./api";
import type { ReportData } from "./reports";
import type { Course } from "./types";

const PARALLEL = 2;

// รายงานของแต่ละวิชา ทยอยโหลดทีละ 2 วิชาไม่ให้ API หนัก วิชาที่โหลดไม่ได้เป็น null
export function useCourseReports(courses: Course[] | null) {
  const [reports, setReports] = useState<Record<string, ReportData | null>>({});
  const ids = courses?.map((course) => course.id).join(",") ?? "";

  useEffect(() => {
    if (!ids) return;
    let stopped = false;
    const queue = ids.split(",");
    const worker = async () => {
      for (let id = queue.shift(); id && !stopped; id = queue.shift()) {
        const current = id;
        const report = await apiFetch<ReportData>(`/courses/${current}/reports/attendance`).catch(() => null);
        if (!stopped) setReports((previous) => ({ ...previous, [current]: report }));
      }
    };
    for (let index = 0; index < PARALLEL; index += 1) void worker();
    return () => { stopped = true; };
  }, [ids]);

  const total = courses?.length ?? 0;
  const loaded = courses?.filter((course) => course.id in reports).length ?? 0;
  return { reports, done: courses !== null && loaded === total };
}
