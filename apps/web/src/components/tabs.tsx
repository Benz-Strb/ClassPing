"use client";

import type { ReactNode } from "react";

// ปุ่มสลับมุมมองแถวเดียว plain ใช้บนการ์ดขาว ค่าเริ่มต้นใช้บนแถบฟ้า
export function Tabs<T extends string>({ value, options, onChange, label, plain = false }: { value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; label: string; plain?: boolean }) {
  return (
    <div role="group" aria-label={label} className="cp-tabs" data-plain={plain}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}
