import type { ReactNode } from 'react';
import AppShell from '@/components/AppShell';

const WIDE = { hep: 'max-w-3xl', vua: 'max-w-5xl', rong: 'max-w-7xl' } as const;
/** Khung chung của mọi trang: tên trang, một câu nói trang này để làm gì, và các nút của cả trang ở bên phải */
export default function Page({ title, desc, side, wide = 'rong', quiet, children }: { title: string; desc?: ReactNode; side?: ReactNode; wide?: keyof typeof WIDE; /** Điện thoại đang xem một mục con thì giấu tên trang, vì mục con đã có tên và nút lùi */ quiet?: boolean; children: ReactNode }) {
  return (
    <AppShell>
      <div className={`mx-auto ${WIDE[wide]}`}>
        <header className={`mb-4 flex-wrap items-center justify-between gap-x-6 gap-y-3 ${quiet ? 'hidden lg:flex' : 'flex'}`}>
          <div className="min-w-0"><h1 className="text-2xl font-bold tracking-tight">{title}</h1>{desc && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-400">{desc}</p>}</div>
          {side && <div className="flex flex-wrap items-center gap-2">{side}</div>}
        </header>
        {children}
      </div>
    </AppShell>
  );
}
