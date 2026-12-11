import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginTransition } from "@/components/login-transition";
import { Notifications } from "@/components/notifications";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClassPing",
  description: "ระบบเช็คชื่อเข้าเรียนด้วยใบหน้า",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th">
      <body>
        <Notifications />
        <a
          href="#main-content"
          className="fixed left-4 -top-20 z-[100] rounded-lg bg-cp-action px-4 py-3 font-medium text-white no-underline focus:top-4"
        >
          ข้ามไปเนื้อหา
        </a>
        <LoginTransition>
          <Suspense fallback={<p role="status" className="p-6">กำลังโหลด...</p>}>
            {children}
          </Suspense>
        </LoginTransition>
      </body>
    </html>
  );
}
