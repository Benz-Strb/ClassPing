"use client";

import type { CourseRules, Rules } from "@/lib/types";
import { ui } from "@/lib/ui";
import { NumberInput } from "./controls";
import { useT } from "@/lib/i18n";

// ช่องตัวเลขเก็บเป็นข้อความ ให้ลบแล้วพิมพ์ใหม่ได้
export interface RulesForm {
  lateAfterMin: string;
  absentAtEnd: boolean;
  absentAfterMin: string;
  outOfRoomLimitMin: string;
}

export const toRulesForm = (rules: Rules): RulesForm => ({
  lateAfterMin: String(rules.lateAfterMin),
  absentAtEnd: rules.absentAfterMin === null,
  absentAfterMin: String(rules.absentAfterMin ?? rules.lateAfterMin + 15),
  outOfRoomLimitMin: String(rules.outOfRoomLimitMin),
});

export const fromRulesForm = (form: RulesForm): Rules => ({
  lateAfterMin: Number(form.lateAfterMin),
  absentAfterMin: form.absentAtEnd ? null : Number(form.absentAfterMin),
  outOfRoomLimitMin: Number(form.outOfRoomLimitMin),
});

// ของวิชามีจำนวนครั้งที่ขาดและลาได้เพิ่ม คาบสอบไม่มี
export interface CourseRulesForm extends RulesForm {
  limitMissed: boolean;
  maxMissed: string;
}

export const toCourseRulesForm = (rules: CourseRules): CourseRulesForm => ({
  ...toRulesForm(rules),
  limitMissed: rules.maxMissed !== null,
  maxMissed: String(rules.maxMissed ?? 3),
});

export const fromCourseRulesForm = (form: CourseRulesForm): CourseRules => ({
  ...fromRulesForm(form),
  maxMissed: form.limitMissed ? Number(form.maxMissed) : null,
});

export function MissedFields({ form, onChange }: { form: CourseRulesForm; onChange: (form: CourseRulesForm) => void }) {
  const t = useT();
  return (
    <>
      <label className="flex items-center gap-2.5">
        <input type="checkbox" checked={form.limitMissed} onChange={(event) => onChange({ ...form, limitMissed: event.target.checked })} />
        {t("จำกัดจำนวนครั้งที่ขาดและลา")}
      </label>
      {form.limitMissed && (
        <label className={ui.fieldLabel}>
          {t("ขาดและลาได้ (ครั้ง)")}
          <NumberInput min={0} max={100} required value={form.maxMissed} onChange={(event) => onChange({ ...form, maxMissed: event.target.value })} />
          <span className="text-sm font-normal text-cp-muted">{t("นับขาดกับลารวมกัน ไม่นับคาบสอบ เกินนี้ขึ้นว่า “หมดสิทธิ์สอบ”")}</span>
        </label>
      )}
    </>
  );
}

// เกณฑ์เช็กชื่อ ใช้ทั้งของวิชาและของคาบสอบ
export function RuleFields<T extends RulesForm>({ form, onChange }: { form: T; onChange: (form: T) => void }) {
  const t = useT();
  return (
    <>
      <label className={ui.fieldLabel}>
        {t("สายหลัง (นาที)")}
        <NumberInput min={0} max={240} required value={form.lateAfterMin} onChange={(event) => onChange({ ...form, lateAfterMin: event.target.value })} />
      </label>
      <div className="grid gap-3">
        <label className="flex items-center gap-2.5">
          <input type="checkbox" checked={form.absentAtEnd} onChange={(event) => onChange({ ...form, absentAtEnd: event.target.checked })} />
          <span className="inline-block first-letter:uppercase">{t("ขาดเมื่อหมดคาบ")}</span>
        </label>
        {!form.absentAtEnd && (
          <label className={ui.fieldLabel}>
            {t("ขาดหลัง (นาที)")}
            <NumberInput min={1} max={240} required value={form.absentAfterMin} onChange={(event) => onChange({ ...form, absentAfterMin: event.target.value })} />
          </label>
        )}
      </div>
      <label className={ui.fieldLabel}>
        {t("นอกห้องเกิน (นาที)")}
        <NumberInput min={1} max={240} required value={form.outOfRoomLimitMin} onChange={(event) => onChange({ ...form, outOfRoomLimitMin: event.target.value })} />
        <span className="text-sm font-normal text-cp-muted">{t("เกินนี้ขึ้นว่า “หาย”")}</span>
      </label>
    </>
  );
}
