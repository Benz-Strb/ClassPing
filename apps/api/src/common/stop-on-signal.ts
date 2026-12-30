import { Logger } from '@nestjs/common';

const SIGNALS = ['SIGTERM', 'SIGINT'] as const;
// Docker รอ 10 วินาทีแล้วบังคับปิด ต้องปิดเองให้ทันก่อนนั้น
const GRACE_MS = 8_000;

interface Options {
  graceMs?: number;
  exit?: (code: number) => void;
}

// ใน container node เป็น process แรก ไม่ดัก SIGTERM เองจะไม่ปิดเลยจนโดนบังคับ คำขอที่ทำค้างอยู่จะขาดกลางทาง
export function stopOnSignal(
  app: { close(): Promise<void> },
  { graceMs = GRACE_MS, exit = (code) => process.exit(code) }: Options = {},
): () => void {
  let stopping = false;
  let done = false;
  const finish = (code: number) => {
    if (done) return;
    done = true;
    exit(code);
  };

  const stop = () => {
    if (stopping) return;
    stopping = true;
    // Redis ล่มอยู่ BullMQ จะรอปิดไปเรื่อย ๆ
    setTimeout(() => finish(1), graceMs).unref();
    app.close().then(
      () => finish(0),
      (error: unknown) => {
        new Logger('stopOnSignal').error(`ปิดไม่เรียบร้อย: ${String(error)}`);
        finish(1);
      },
    );
  };

  for (const signal of SIGNALS) process.on(signal, stop);
  return () => {
    for (const signal of SIGNALS) process.off(signal, stop);
  };
}
