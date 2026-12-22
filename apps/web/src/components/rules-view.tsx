"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { notify } from "@/components/notifications";
import { apiFetch } from "@/lib/api";
import { handleApiError } from "@/lib/auth-error";
import { ui } from "@/lib/ui";
import type { Rules } from "@/lib/types";
import { fromRulesForm, RuleFields, toRulesForm, type RulesForm } from "./rule-fields";
import { FormSkeleton } from "./skeleton";

export function RulesView() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [form, setForm] = useState<RulesForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<Rules>(`/courses/${id}/rules`)
      .then((rules) => setForm(toRulesForm(rules)))
      .catch(async (e: unknown) => setError(await handleApiError(e, router)));
  }, [id, router]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const rules = await apiFetch<Rules>(`/courses/${id}/rules`, { method: "PUT", body: JSON.stringify(fromRulesForm(form)) });
      setForm(toRulesForm(rules));
      notify("บันทึกเกณฑ์แล้ว");
    } catch (e) {
      setError(await handleApiError(e, router));
    } finally {
      setSaving(false);
    }
  }

  if (!form) return error ? <p role="alert">{error}</p> : <FormSkeleton />;

  return (
    <form onSubmit={save} className={`${ui.surface} grid w-full max-w-[520px] gap-5`}>
      <div>
        <h2>เกณฑ์เช็กชื่อ</h2>
        <p className="text-cp-muted">นับจากเวลาเริ่มคาบ</p>
      </div>
      <RuleFields form={form} onChange={setForm} />
      {error && <p role="alert">{error}</p>}
      <button disabled={saving} className={`${ui.btnPrimary} justify-self-start`}>{saving ? "กำลังบันทึก..." : "บันทึก"}</button>
    </form>
  );
}
