"use client";

import { useEffect, useRef, useState } from "react";
import { rateOf, type WeekSummary } from "@/lib/reports";
import { formatDay } from "@/lib/time";
import { ChartReveal } from "./chart-reveal";
import { useT } from "@/lib/i18n";

const HEIGHT = 250;
const PAD = { left: 48, right: 30, top: 28, bottom: 30 };

export const weekLabel = (monday: string) => formatDay(monday).split(" ").slice(1).join(" ");

// อัตราเข้าเรียนรายสัปดาห์ จุดหนึ่งจุดคือหนึ่งสัปดาห์
export function RateChart({ weeks }: { weeks: WeekSummary[] }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const points = weeks.flatMap((week) => {
    const rate = rateOf(week.counts);
    return rate === null ? [] : [{ ...week, rate }];
  });
  const lowest = Math.min(...points.map((point) => point.rate));
  const from = Math.max(0, Math.min(90, Math.floor((lowest - 1) / 5) * 5));
  const step = 100 - from > 50 ? 25 : 100 - from > 20 ? 10 : 5;
  const plot = { width: width - PAD.left - PAD.right, height: HEIGHT - PAD.top - PAD.bottom };
  const x = (index: number) => PAD.left + plot.width * (points.length < 2 ? 0.5 : index / (points.length - 1));
  const y = (rate: number) => PAD.top + (plot.height * (100 - rate)) / (100 - from);
  const line = points.map((point, index) => `${index ? "L" : "M"}${x(index)} ${y(point.rate)}`).join("");
  const last = points.length - 1;
  const low = points.findIndex((point) => point.rate === lowest);
  const band = plot.width / Math.max(1, last);
  // ป้ายวันที่ห่างกันอย่างน้อย 64px
  const every = Math.max(1, Math.ceil(64 / band));
  const ticks: number[] = [];
  for (let rate = 100; rate >= from; rate -= step) ticks.push(rate);

  // ข้อมูลเปลี่ยนให้วาดเส้นใหม่ แค่จอเปลี่ยนขนาดไม่ต้อง
  const drawn = points.map((point) => `${point.week}:${point.rate}`).join();

  return (
    <ChartReveal>
      <div ref={box} className="relative min-w-0" style={{ height: HEIGHT }}>
        {width > 0 && points.length > 0 && (
          <>
            <svg width={width} height={HEIGHT} className="absolute inset-0 overflow-visible text-[13px]">
              {ticks.map((rate) => (
                <g key={rate}>
                  <path d={`M${PAD.left} ${y(rate)}H${width - PAD.right}`} stroke="var(--color-cp-border)" />
                  <text x={PAD.left - 8} y={y(rate) + 4} textAnchor="end" fill="var(--color-cp-muted)">{rate}%</text>
                </g>
              ))}
              {points.map((point, index) => (last - index) % every === 0 && (
                <text key={point.week} x={x(index)} y={HEIGHT - 6} textAnchor="middle" fill="var(--color-cp-muted)">{t(weekLabel(point.week))}</text>
              ))}
            </svg>
            <svg key={drawn} width={width} height={HEIGHT} role="group" aria-label={t("กราฟอัตราเข้าเรียนรายสัปดาห์")} className="cp-draw absolute inset-0 overflow-visible text-[13px]">
              {points.length > 1 && <path d={`${line}L${x(last)} ${HEIGHT - PAD.bottom}L${x(0)} ${HEIGHT - PAD.bottom}Z`} fill="var(--color-cp-chart)" opacity=".1" />}
              <path d={line} fill="none" stroke="var(--color-cp-chart)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              {points.map((point, index) => (
                <g
                  key={point.week}
                  tabIndex={0}
                  role="img"
                  aria-label={t(`สัปดาห์ ${weekLabel(point.week)} เข้าเรียน ${point.rate.toFixed(1)}%`)}
                  data-tip={t(`สัปดาห์ ${weekLabel(point.week)}\nเข้าเรียน ${point.rate.toFixed(1)}%\nมา ${point.counts.present} สาย ${point.counts.late} ขาด ${point.counts.absent} ลา ${point.counts.leave}`)}
                  className="group outline-none"
                >
                  <rect x={x(index) - band / 2} y={PAD.top} width={band} height={plot.height} fill="transparent" />
                  <path d={`M${x(index)} ${PAD.top}V${HEIGHT - PAD.bottom}`} stroke="var(--color-cp-hint)" className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
                  <circle cx={x(index)} cy={y(point.rate)} r="4.5" fill="var(--color-cp-chart)" stroke="var(--color-cp-surface)" strokeWidth="2" />
                </g>
              ))}
            </svg>
            <svg width={width} height={HEIGHT} className="pointer-events-none absolute inset-0 overflow-visible text-[13px]">
              {[...new Set([last, low])].map((index) => {
                const below = index !== last && y(lowest) + 20 < HEIGHT - PAD.bottom;
                return <text key={index} x={x(index)} y={y(points[index].rate) + (below ? 22 : -12)} textAnchor="middle" fill="var(--color-cp-ink)" stroke="var(--color-cp-surface)" strokeWidth="4" paintOrder="stroke" className="font-semibold">{points[index].rate.toFixed(1)}%</text>;
              })}
            </svg>
          </>
        )}
      </div>
    </ChartReveal>
  );
}
