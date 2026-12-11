import { Suspense } from "react";
import { CourseHeader } from "@/components/course-header";

// useParams ต้องอยู่ใน Suspense (cacheComponents)
export default function CourseLayout({ children }: LayoutProps<"/courses/[id]">) {
  return (
    <main className="mx-auto flex h-full min-h-0 flex-col gap-5 overflow-hidden p-4 sm:p-6">
      <Suspense fallback={<p>กำลังโหลด...</p>}>
        <CourseHeader />
      </Suspense>
      <div className="min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
        <Suspense fallback={<p>กำลังโหลด...</p>}>{children}</Suspense>
      </div>
    </main>
  );
}
