"use client";

import { useEffect } from "react";
import { apiGet } from "./api";
import { REPORT_FRESH_MS } from "./memory";
import type { ReportData } from "./reports";
import type { Course } from "./types";
import { useRemembered } from "./use-remembered";

const PARALLEL = 2;

// รายงานของแต่ละวิชา ทยอยโหลดทีละ 2 วิชาไม่ให้ API หนัก วิชาที่โหลดไม่ได้เป็น null
export function useCourseReports(courses: Course[] | null) {
  const [saved, setReports] = useRemembered<Record<string, ReportData | null>>("course-reports");
  const reports = saved ?? {};
  const ids = courses?.map((course) => course.id).join(",") ?? "";

  useEffect(() => {
    if (!ids) return;
    let stopped = false;
    const queue = ids.split(",");
    const worker = async () => {
      for (let id = queue.shift(); id && !stopped; id = queue.shift()) {
        const current = id;
        const report = await apiGet<ReportData>(`/courses/${current}/reports/attendance`, REPORT_FRESH_MS).catch(() => null);
        if (!stopped) setReports((previous) => ({ ...previous, [current]: report ?? previous?.[current] ?? null }));
      }
    };
    for (let index = 0; index < PARALLEL; index += 1) void worker();
    return () => { stopped = true; };
  }, [ids, setReports]);

  const total = courses?.length ?? 0;
  const loaded = courses?.filter((course) => course.id in reports).length ?? 0;
  return { reports, done: courses !== null && loaded === total };
}
