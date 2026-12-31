'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/ui';
import { getToken, logout } from '@/lib/api';
import { AREAS, Area, areaAt, BAR } from '@/lib/nav';

/** Đồng xu của biểu tượng app */
export const Coin = ({ className = 'h-7 w-7' }: { className?: string }) => (
  <svg viewBox="0 0 32 32" className={className} aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#d4a017" /><circle cx="16" cy="16" r="12.2" fill="none" stroke="#0d1117" strokeOpacity=".45" /><path d="M9.5 19.5 14 15l2.7 2.7 5.6-6M18.7 11.2l4-.4-.3 4" fill="none" stroke="#0d1117" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
);

function Sidebar({ here, path }: { here?: Area; path: string }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col border-r border-border bg-panel px-3 py-4 md:flex">
      <Link href="/today" className="mb-5 flex items-center gap-2.5 px-2 text-lg font-bold tracking-tight text-gray-50"><Coin />AppDaoVang</Link>
      <nav aria-label="Các khu" className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
        {AREAS.map((a) => (
          <Link key={a.name} href={a.pages[0].href} aria-current={a.pages[0].href === path ? 'page' : a === here ? 'true' : undefined}
            className={`flex min-h-[2.75rem] items-center gap-3 rounded-lg px-3 text-sm transition-colors ${a === here ? 'bg-surface font-semibold text-accent' : 'text-gray-300 hover:bg-surface/60 hover:text-gray-50'}`}>
            <Icon name={a.icon} />{a.name}
          </Link>
        ))}
      </nav>
      <button onClick={logout} className="mt-2 flex min-h-[2.75rem] items-center gap-3 rounded-lg px-3 text-sm text-gray-400 hover:text-gray-100"><Icon name="leave" />Đăng xuất</button>
    </aside>
  );
}

/** Các trang trong một khu. Hẹp quá thì cuộn ngang, trang đang mở luôn được kéo vào tầm nhìn. */
function Tabs({ area, path }: { area: Area; path: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => { const b = box.current, on = b?.querySelector<HTMLElement>('[aria-current]'); if (b && on) b.scrollLeft = on.offsetLeft - (b.clientWidth - on.offsetWidth) / 2; }, [path]);
  return (
    <nav ref={box} aria-label={`Các trang trong khu ${area.name}`} className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
      {area.pages.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p.href === path ? 'page' : undefined}
          className={`flex min-h-[3.25rem] shrink-0 items-center border-b-2 px-3 text-sm transition-colors ${p.href === path ? 'border-accent font-semibold text-gray-50' : 'border-transparent text-gray-400 hover:text-gray-100'}`}>{p.label}</Link>
      ))}
    </nav>
  );
}

const tab = 'flex min-h-[3.5rem] flex-col items-center justify-center gap-1 text-[11px]';
function BottomBar({ here, onMore, more }: { here?: Area; onMore: () => void; more: boolean }) {
  const away = !!here && !BAR.includes(here.name);
  return (
    <nav aria-label="Các khu hay dùng" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-border bg-panel md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      {AREAS.filter((a) => BAR.includes(a.name)).map((a) => (
        <Link key={a.name} href={a.pages[0].href} aria-current={a === here ? 'true' : undefined} className={`${tab} ${a === here ? 'font-semibold text-accent' : 'text-gray-400'}`}><Icon name={a.icon} className="h-[1.375rem] w-[1.375rem]" />{a.name}</Link>
      ))}
      <button onClick={onMore} aria-haspopup="dialog" aria-expanded={more} className={`${tab} ${away ? 'font-semibold text-accent' : 'text-gray-400'}`}><Icon name="menu" className="h-[1.375rem] w-[1.375rem]" />Thêm</button>
    </nav>
  );
}

/** Danh sách đủ mười khu và mọi trang, mở bằng nút Thêm trên điện thoại */
function AllAreas({ path, onClose }: { path: string; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = box.current; d?.showModal(); document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; d?.close(); }; }, []);
  return (
    <dialog ref={box} onClose={onClose} onClick={(e) => { if (e.target === box.current) onClose(); }} aria-label="Tất cả các khu"
      className="m-0 mt-auto max-h-[88dvh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t border-border bg-panel p-0 text-gray-200 backdrop:bg-black/60 md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <div className="sticky top-0 z-10 flex items-center justify-between bg-panel py-2 pl-4 pr-2">
        <h2 className="text-lg font-semibold">Tất cả các khu</h2>
        <button onClick={onClose} aria-label="Đóng" className="grid h-11 w-11 place-items-center rounded-lg text-gray-400"><Icon name="cross" /></button>
      </div>
      <ul className="divide-y divide-border px-4">
        {AREAS.map((a) => (
          <li key={a.name} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-3 py-1.5">
            <span className="flex h-11 items-center text-gray-400"><Icon name={a.icon} /></span>
            <div className="flex flex-wrap items-center gap-x-5">
              {a.pages[0].label !== a.name && <span className="flex min-h-[2.75rem] w-full items-center font-medium text-gray-100">{a.name}</span>}
              {a.pages.map((p, i) => (
                <Link key={p.href} href={p.href} onClick={onClose} aria-current={p.href === path ? 'page' : undefined}
                  className={`flex min-h-[2.75rem] items-center ${p.href === path ? 'font-semibold text-accent' : i || p.label !== a.name ? 'text-sm text-gray-400' : 'font-medium text-gray-100'}`}>{p.label}</Link>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <button onClick={logout} className="mx-4 mb-3 mt-1 flex min-h-[2.75rem] items-center gap-3 text-sm text-gray-400"><Icon name="leave" />Đăng xuất</button>
    </dialog>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter(), path = usePathname(), here = areaAt(path), many = !!here && here.pages.length > 1;
  const [ready, setReady] = useState(false), [open, setOpen] = useState(false);
  useEffect(() => { if (!getToken()) router.replace('/login'); else setReady(true); }, [router]);
  if (!ready) return null;
  return (
    <div className="flex min-h-dvh">
      <Sidebar here={here} path={path} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`sticky top-0 z-30 flex items-center border-b border-border bg-panel pl-4 md:bg-surface md:pl-3 ${many ? '' : 'md:hidden'}`} style={{ paddingTop: 'env(safe-area-inset-top)' }}>
          <Link href="/today" aria-label="Về trang Hôm nay" className="mr-2 flex min-h-[3.25rem] shrink-0 items-center gap-2.5 md:hidden"><Coin />{!many && <span className="font-bold tracking-tight text-gray-50">AppDaoVang</span>}</Link>
          {many && <Tabs area={here} path={path} />}
        </header>
        <main className="min-w-0 flex-1 p-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:p-6">{children}</main>
      </div>
      <BottomBar here={here} more={open} onMore={() => setOpen(true)} />
      {open && <AllAreas path={path} onClose={() => setOpen(false)} />}
    </div>
  );
}
