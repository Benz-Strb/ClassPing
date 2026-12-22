import { Suspense, type ReactNode } from 'react';
import { MainNavigation } from './main-navigation';
import { Tooltip } from './tooltip';
import { WebAccess } from './web-access';
import { LoginArrival } from './login-transition';
import type { Me } from '@/lib/types';

export function ApplicationShell({ children, user }: { children: ReactNode; user: Me | null }) {
  return (
    <WebAccess user={user}>
      <LoginArrival />
      <Tooltip />
      <div className="cp-shell">
        <Suspense fallback={<nav aria-label="เมนูหลัก" className="cp-side" aria-busy="true" />}>
          <MainNavigation />
        </Suspense>
        <div
          id="main-content"
          className="app-content min-h-0 min-w-0 overflow-auto overscroll-contain outline-none [&>main]:mx-auto [&>main]:grid [&>main]:w-full [&>main]:max-w-[1360px] [&>main]:grid-cols-[minmax(0,1fr)] [&>main]:content-start [&>main]:gap-5 [&>main]:px-4 [&>main]:pt-5 [&>main]:pb-14 [&>main]:sm:px-8 [&>main]:sm:pt-7.5"
          tabIndex={-1}
        >
          {children}
        </div>
      </div>
    </WebAccess>
  );
}
