import { Suspense } from "react";
import type { Metadata } from "next";
import { LoginTransition } from "@/components/login-transition";
import { Notifications } from "@/components/notifications";
import { RETURN_SCRIPT } from "@/lib/login-drop";
import { Text } from "@/lib/i18n";
import { LANG_COOKIE } from "@/lib/translate";
import "./globals.css";

export const metadata: Metadata = {
  title: "ClassPing",
  description: "ระบบเช็กชื่อเข้าเรียนด้วยใบหน้า",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="th" suppressHydrationWarning>
      <head>
        {/* ใส่โหมดสีกับภาษาก่อนวาดหน้า จะได้ไม่เห็นสีขาวแวบ */}
        <script dangerouslySetInnerHTML={{ __html: `try{if(localStorage.getItem("classping:theme")==="dark")document.documentElement.dataset.theme="dark"}catch{}{const m=/(?:^|; )${LANG_COOKIE}=(en|zh)/.exec(document.cookie);if(m)document.documentElement.lang=m[1]}` }} />
        <script dangerouslySetInnerHTML={{ __html: RETURN_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@400;500;600&family=Mitr:wght@400;500;600&display=swap" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@500;600;700&text=0123456789%25&display=swap" />
      </head>
      <body>
        <Notifications />
        <a
          href="#main-content"
          className="fixed left-4 -top-20 z-[100] rounded-lg bg-cp-action px-4 py-3 font-medium text-cp-on-action no-underline focus:top-4"
        >
          <Text>ข้ามไปเนื้อหา</Text>
        </a>
        <LoginTransition>
          <Suspense fallback={<p role="status" className="p-6"><Text>กำลังโหลด...</Text></p>}>
            {children}
          </Suspense>
        </LoginTransition>
      </body>
    </html>
  );
}
