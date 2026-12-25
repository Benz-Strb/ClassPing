import Link from "next/link";
import { Text } from "@/lib/i18n";
import { ui } from "@/lib/ui";

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center p-5">
      <section className={`${ui.surface} w-full max-w-md`}>
        <h1 className="!text-2xl"><Text>ไม่พบหน้านี้</Text></h1>
        <p className="mt-3"><Text>ลิงก์อาจผิดหรือหน้านี้ถูกเอาออกแล้ว</Text></p>
        <Link href="/" className={`${ui.btnPrimary} mt-5`}><Text>กลับหน้าแรก</Text></Link>
      </section>
    </main>
  );
}
