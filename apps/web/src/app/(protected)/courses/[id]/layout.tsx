import { Suspense } from "react";
import { ui } from "@/lib/ui";
import { CourseHeader } from "@/components/course-header";
import { ListSkeleton, Skeleton, TextBone } from "@/components/skeleton";

// useParams ต้องอยู่ใน Suspense (cacheComponents)
export default function CourseLayout({ children }: LayoutProps<"/courses/[id]">) {
  return (
    <main>
      <Suspense fallback={<div className="cp-band"><Skeleton className="cp-bone-band">
          <p className="leading-9"><TextBone className="w-16" /></p>
          <p className="font-display text-[clamp(1.56rem,2.4vw,1.94rem)] leading-[1.35]"><TextBone className="w-64" /></p>
          <p className="mt-3 flex gap-8 leading-[42px]">{["w-12", "w-12", "w-14", "w-16", "w-8"].map((width, index) => <TextBone key={index} className={width} />)}</p>
        </Skeleton></div>}>
        <CourseHeader />
      </Suspense>
      <Suspense fallback={<div className={ui.surface}><ListSkeleton rows={5} /></div>}>{children}</Suspense>
    </main>
  );
}
