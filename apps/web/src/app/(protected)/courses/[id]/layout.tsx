import { Suspense } from "react";
import { CourseHeader } from "@/components/course-header";
import { Bone, CardSkeleton, Skeleton } from "@/components/skeleton";

// useParams ต้องอยู่ใน Suspense (cacheComponents)
export default function CourseLayout({ children }: LayoutProps<"/courses/[id]">) {
  return (
    <main>
      <Suspense fallback={<div className="cp-band"><Skeleton className="cp-bone-band grid gap-5 pt-2"><Bone className="h-4 w-20" /><Bone className="h-7 w-64" /><Bone className="mb-3 h-5 w-full max-w-md" /></Skeleton></div>}>
        <CourseHeader />
      </Suspense>
      <Suspense fallback={<CardSkeleton />}>{children}</Suspense>
    </main>
  );
}
