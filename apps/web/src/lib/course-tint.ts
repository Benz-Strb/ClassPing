// สีโหมดสว่างต้องตรงกับ --color-cp-tint-* ใน globals.css ภาพตารางใช้ตัวแปรสีไม่ได้จึงต้องมีไว้ที่นี่ด้วย
export const TINTS = {
  sky: "#cfe2f3", mint: "#cde7e3", sage: "#dbe8c9", sand: "#f0e8c6",
  peach: "#f2dfd3", rose: "#f3dae0", lilac: "#dfdcf3", steel: "#c9d3e2",
};
type Tint = keyof typeof TINTS;
const NAMES = Object.keys(TINTS) as Tint[];
const KEY = "classping:tints";

// สลับลำดับสีใหม่ โดยไม่มีลำดับไหนได้สีเดิมของครั้งก่อน
export function shuffleTints(previous: string[], random: () => number = Math.random): Tint[] {
  const order = [...NAMES];
  do {
    for (let index = order.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      [order[index], order[other]] = [order[other], order[index]];
    }
  } while (order.some((name, index) => name === previous[index]));
  return order;
}

// สุ่มครั้งเดียวตอนเปิดหรือรีเฟรชเว็บ เปลี่ยนหน้าในเว็บแล้วสียังเหมือนเดิม
function pickOrder(): Tint[] {
  if (typeof window === "undefined") return NAMES;
  try {
    const order = shuffleTints((localStorage.getItem(KEY) ?? "").split(","));
    localStorage.setItem(KEY, order.join(","));
    return order;
  } catch {
    return shuffleTints([]);
  }
}

const order = pickOrder();

// ไล่สีตามลำดับคาบหรือวิชา ที่อยู่ติดกันจึงไม่ซ้ำสีกัน
export const tintAt = (index: number) => `var(--color-cp-tint-${order[index % order.length]})`;

export const pictureTints = order.map((name) => TINTS[name]);
