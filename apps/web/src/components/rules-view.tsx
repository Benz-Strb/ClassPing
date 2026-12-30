"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { notify } from "@/components/notifications";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { CourseRules } from "@/lib/types";
import { fromCourseRulesForm, MissedFields, RuleFields, toCourseRulesForm, type CourseRulesForm } from "./rule-fields";
import { Skeleton, TextBone } from "./skeleton";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

export function RulesView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [rules, setRules] = useRemembered<CourseRules>(`rules:${id}`);
  // ที่กำลังแก้อยู่ ข้อมูลที่โหลดใหม่จะไม่ทับ
  const [edited, setForm] = useState<CourseRulesForm | null>(null);
  const form = edited ?? (rules && toCourseRulesForm(rules));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiGet<CourseRules>(`/courses/${id}/rules`)
      .then(setRules)
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, setRules]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await apiFetch<CourseRules>(`/courses/${id}/rules`, { method: "PUT", body: JSON.stringify(fromCourseRulesForm(form)) });
      setRules(saved);
      setForm(null);
      notify("บันทึกเกณฑ์แล้ว");
    } catch (e) {
      setError(await handleApiError(e, router));
    } finally {
      setSaving(false);
    }
  }

  if (!form) return error ? <LoadError message={error} /> : <RulesSkeleton />;

  return (
    <form onSubmit={save} className={`${ui.surface} grid w-full max-w-[520px] gap-5`}>
      <div>
        <h2>{t("เกณฑ์เช็กชื่อ")}</h2>
        <p className="text-cp-muted">{t("นับจากเวลาเริ่มคาบ")}</p>
      </div>
      <RuleFields form={form} onChange={setForm} />
      <section className="grid gap-3 border-t border-cp-border pt-5" aria-labelledby="exam-right-title">
        <h2 id="exam-right-title">{t("สิทธิ์สอบ")}</h2>
        <MissedFields form={form} onChange={setForm} />
      </section>
      {error && <p role="alert">{t(error)}</p>}
      <button disabled={saving} className={`${ui.btnPrimary} justify-self-start`}>{t(saving ? "กำลังบันทึก..." : "บันทึก")}</button>
    </form>
  );
}

function RulesSkeleton() {
  const t = useT();
  const box = <span className="flex h-11 w-46 max-w-full items-center rounded-xl border border-cp-border-strong px-3.5"><TextBone className="w-6" /></span>;
  return (
    <div className={`${ui.surface} w-full max-w-[520px]`}>
      <Skeleton className="grid gap-5">
        <div>
          <h2>{t("เกณฑ์เช็กชื่อ")}</h2>
          <p className="text-cp-muted">{t("นับจากเวลาเริ่มคาบ")}</p>
        </div>
        <div className={ui.fieldLabel}>{t("สายหลัง (นาที)")}{box}</div>
        <div className="grid gap-3">
          <div className="flex items-center gap-2.5"><input type="checkbox" disabled /><span className="inline-block first-letter:uppercase">{t("ขาดเมื่อหมดคาบ")}</span></div>
          <div className={ui.fieldLabel}>{t("ขาดหลัง (นาที)")}{box}</div>
        </div>
        <div className={ui.fieldLabel}>{t("นอกห้องเกิน (นาที)")}{box}<span className="text-sm font-normal text-cp-muted">{t("เกินนี้ขึ้นว่า “หาย”")}</span></div>
        <div className="grid gap-3 border-t border-cp-border pt-5">
          <h2>{t("สิทธิ์สอบ")}</h2>
          <div className="flex items-center gap-2.5"><input type="checkbox" disabled />{t("จำกัดจำนวนครั้งที่ขาดและลา")}</div>
        </div>
        <button type="button" disabled className={`${ui.btnPrimary} justify-self-start`}>{t("บันทึก")}</button>
      </Skeleton>
    </div>
  );
}
