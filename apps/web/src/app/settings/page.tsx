'use client';
import { useEffect, useRef, useState } from 'react';
import Page from '@/components/Page';
import { PARTS } from '@/components/SettingsParts';
import { Dot, Icon, Loaded, Skeleton, Slow, Stale } from '@/components/ui';
import { brief, SectionId, SECTIONS, Settings } from '@/lib/settings';
import { useLoad } from '@/lib/useLoad';

const pick = () => SECTIONS.find((x) => `#${x.id}` === window.location.hash)?.id ?? null;

/** Điện thoại: danh sách mục, bấm vào thì mở mục đó. Máy tính: danh sách bên trái, nội dung bên phải. Mục đang mở nằm trong địa chỉ trang nên nút lùi của máy vẫn đúng. */
export default function SettingsPage() {
  const load = useLoad<Settings>('/settings', 60), [id, setId] = useState<SectionId | null>(null), title = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  useEffect(() => {
    setId(pick());
    const on = () => { moved.current = true; setId(pick()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => { if (moved.current && id) title.current?.focus({ preventScroll: true }); }, [id]);
  const now = SECTIONS.find((x) => x.id === (id ?? 'nguon'))!, View = PARTS[now.id];
  return (
    <Page title="Cài đặt" wide="vua" quiet={!!id}>
      <div className="grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <nav aria-label="Các mục cài đặt" aria-busy={!load.data && !load.error} className={`card overflow-hidden !p-0 lg:sticky lg:top-6 ${id ? 'hidden lg:block' : ''}`}>
          <ul className="divide-y divide-border">
            {SECTIONS.map((x) => {
              const b = load.data && brief(x.id, load.data), on = x.id === now.id;
              return (
                <li key={x.id}>
                  <a href={`#${x.id}`} aria-current={on && id ? 'true' : undefined} className={`flex min-h-[4rem] items-center gap-3 px-4 py-2.5 ${on ? 'lg:bg-surface' : 'hover:bg-surface/50'}`}>
                    <Icon name={x.icon} className={`h-5 w-5 ${on ? 'text-gray-400 lg:text-accent' : 'text-gray-400'}`} />
                    <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-gray-100">{x.name}</span>
                      {b ? <span className={`mt-0.5 flex items-baseline gap-2 text-sm ${b.tone === 'bad' ? 'text-red-300' : b.tone === 'warn' ? 'text-amber-300' : 'text-gray-400'}`}><span className="-translate-y-px"><Dot tone={b.tone} /></span>{b.text}</span> : !load.error && <Skeleton className="mt-1.5 h-3.5 w-36" />}</span>
                    <Icon name="chevron" className="h-4 w-4 text-gray-500 lg:hidden" />
                  </a>
                </li>
              );
            })}
          </ul>
          {!load.data && load.slow && <div className="px-4 pb-4 lg:hidden"><Slow /></div>}
          {load.data && load.error && <Stale className="border-t border-border p-4 lg:hidden" />}
        </nav>
        <section aria-labelledby="muc" className={id ? '' : `${load.error && !load.data ? '' : 'hidden'} lg:block`}>
          <a href="#" className={`-mt-2 min-h-[2.75rem] items-center gap-1.5 text-sm text-accent lg:hidden ${id ? 'inline-flex' : 'hidden'}`}><Icon name="chevron" className="h-4 w-4 rotate-180" />Cài đặt</a>
          <h2 id="muc" ref={title} tabIndex={-1} className={`mb-3 text-2xl font-bold tracking-tight outline-none lg:text-lg lg:font-semibold ${id ? '' : 'hidden lg:block'}`}>{now.name}</h2>
          <div className="space-y-4">
            {load.data ? <Loaded load={load}>{(s) => <div key={now.id} className="space-y-4"><View s={s} reload={load.reload} /></div>}</Loaded> : <div className="card"><Loaded load={load}>{() => null}</Loaded></div>}
          </div>
        </section>
      </div>
    </Page>
  );
}
