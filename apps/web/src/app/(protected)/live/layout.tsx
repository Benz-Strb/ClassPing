import { Suspense } from "react";
import { PageSkeleton } from "@/components/skeleton";

// useParams ต้องอยู่ใน Suspense (cacheComponents)
export default function LiveLayout({ children }: LayoutProps<"/live">) {
  return (
    <main>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </main>
  );
}
