'use client';
import Link from 'next/link';
import Page from '@/components/Page';
import TradingViewChart from '@/components/TradingViewChart';
import { Loaded, Panel, Skeleton } from '@/components/ui';
import { num, px } from '@/lib/daily';
import { signed } from '@/lib/market';
import { fmt, type Overview } from '@/lib/mt5live';
import { useLoad } from '@/lib/useLoad';

type Stats = { total: number; open: number; wins: number; losses: number; winRate: number; totalPnl: number };
type Quote = { price: number | null; change: number | null };
const Big = ({ children }: { children: React.ReactNode }) => <p className="text-3xl font-bold tabular-nums tracking-tight text-gray-50">{children}</p>;
const wait = <div className="space-y-2.5"><Skeleton className="h-8 w-36" /><Skeleton className="h-4 w-44" /></div>;

export default function DashboardPage() {
  const gold = useLoad<Quote>('/market/gold', 15), stats = useLoad<Stats>('/journal/stats'), mt5 = useLoad<Overview>('/mt5-live', 30);
  return (
    <Page title="Tổng quan">
      <div className="grid gap-4 md:grid-cols-3">
        <Panel title="Vàng" icon="candles" side={<Link href="/market" className="link">Thị trường</Link>}>
          <Loaded load={gold} skeleton={wait} empty={(q) => q.price == null && 'Chưa có giá.'}>
            {(q) => <><Big>{px(q.price!)}</Big>{q.change != null && <p className={`mt-1 text-sm ${q.change >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{signed(q.change)} so với giá đóng cửa trước</p>}</>}
          </Loaded>
        </Panel>
        <Panel title="Nhật ký giao dịch" icon="page" side={<Link href="/journal" className="link">Mở sổ</Link>}>
          <Loaded load={stats} skeleton={wait} empty={(s) => !s.total && 'Chưa ghi lệnh nào.'}>
            {(s) => <><Big>{num(s.winRate, s.winRate % 1 ? 1 : 0)}% thắng</Big><p className="mt-1 text-sm text-gray-400">{s.wins} thắng, {s.losses} thua, lãi lỗ {s.totalPnl}$</p></>}
          </Loaded>
        </Panel>
        <Panel title="Tài khoản MT5" icon="screen" side={<Link href="/accounts" className="link">Chi tiết</Link>}>
          <Loaded load={mt5} skeleton={wait} empty={(o) => !o.accounts.length && 'Chưa nối tài khoản nào.'}>
            {({ accounts: [a] }) => <><Big>{fmt(a.equity)}</Big><p className="mt-1 text-sm text-gray-400">{a.login}{a.demo ? ' (demo)' : ''}, {a.online ? 'đang cập nhật' : 'ngoại tuyến'}</p></>}
          </Loaded>
        </Panel>
      </div>
      <div className="card mt-4 overflow-hidden !p-0"><TradingViewChart height={480} /></div>
    </Page>
  );
}
