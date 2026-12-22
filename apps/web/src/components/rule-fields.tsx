import type { Rules } from "@/lib/types";
import { ui } from "@/lib/ui";
import { NumberInput } from "./controls";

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

// เกณฑ์เช็กชื่อ ใช้ทั้งของวิชาและของคาบสอบ
export function RuleFields<T extends RulesForm>({ form, onChange }: { form: T; onChange: (form: T) => void }) {
  return (
    <>
      <label className={ui.fieldLabel}>
        สายหลัง (นาที)
        <NumberInput min={0} max={240} required value={form.lateAfterMin} onChange={(event) => onChange({ ...form, lateAfterMin: event.target.value })} />
      </label>
      <div className="grid gap-3">
        <label className="flex items-center gap-2.5">
          <input type="checkbox" checked={form.absentAtEnd} onChange={(event) => onChange({ ...form, absentAtEnd: event.target.checked })} />
          ขาดเมื่อหมดคาบ
        </label>
        {!form.absentAtEnd && (
          <label className={ui.fieldLabel}>
            ขาดหลัง (นาที)
            <NumberInput min={1} max={240} required value={form.absentAfterMin} onChange={(event) => onChange({ ...form, absentAfterMin: event.target.value })} />
          </label>
        )}
      </div>
      <label className={ui.fieldLabel}>
        นอกห้องเกิน (นาที)
        <NumberInput min={1} max={240} required value={form.outOfRoomLimitMin} onChange={(event) => onChange({ ...form, outOfRoomLimitMin: event.target.value })} />
        <span className="text-sm font-normal text-cp-muted">เกินนี้ขึ้นว่า “หาย”</span>
      </label>
    </>
  );
}
