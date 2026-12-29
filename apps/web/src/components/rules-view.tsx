"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { notify } from "@/components/notifications";
import { apiFetch, apiGet } from "@/lib/api";
import { useRemembered } from "@/lib/use-remembered";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { Rules } from "@/lib/types";
import { fromRulesForm, RuleFields, toRulesForm, type RulesForm } from "./rule-fields";
import { Skeleton, TextBone } from "./skeleton";
import { LoadError } from "./retry-button";
import { useT } from "@/lib/i18n";

export function RulesView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [rules, setRules] = useRemembered<Rules>(`rules:${id}`);
  // ที่กำลังแก้อยู่ ข้อมูลที่โหลดใหม่จะไม่ทับ
  const [edited, setForm] = useState<RulesForm | null>(null);
  const form = edited ?? (rules && toRulesForm(rules));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiGet<Rules>(`/courses/${id}/rules`)
      .then(setRules)
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router, setRules]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await apiFetch<Rules>(`/courses/${id}/rules`, { method: "PUT", body: JSON.stringify(fromRulesForm(form)) });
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
        <button type="button" disabled className={`${ui.btnPrimary} justify-self-start`}>{t("บันทึก")}</button>
      </Skeleton>
    </div>
  );
}
