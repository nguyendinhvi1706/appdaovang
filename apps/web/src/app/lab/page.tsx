'use client';
import Link from 'next/link';
import AppShell from '@/components/AppShell';
import evidence from '@/lib/evidence.json';
import { num, rText, rTone } from '@/lib/daily';
import { spread, useWidth } from '@/lib/useWidth';

type Method = (typeof evidence.methods)[number];
const GOLD = '#d4a017';
const SHORT: Record<string, string> = { usopen: 'Phiên Mỹ', asia: 'Giờ châu Á', smc: 'SMC', sk: 'SK', ict: 'ICT', dca: 'Bot DCA' };
const TAG: Record<string, { t: string; c: string }> = {
  'theo-doi': { t: 'Đang theo dõi', c: 'text-accent border-accent/60' },
  loai: { t: 'Đã loại', c: 'text-gray-400 border-border' },
};
/** Một câu nói đúng bản chất, để không ai đọc nhầm con số tổng */
const GIST: Record<string, string> = {
  usopen: 'Lãi 12 trên 15 năm', asia: 'Chỉ đẹp hai năm cuối', smc: 'Phí ăn hết', sk: 'Lỗ cả trước phí', ict: 'Quá ít lệnh, vẫn lỗ', dca: 'Hoà vốn, từng sụt rất sâu',
};
const PARTS = ['2012 đến 2018', '2019 đến 2023', '2024 đến 2026'];

export default function LabPage() {
  return (
    <AppShell>
      <div className="max-w-2xl mx-auto space-y-4">
        <header>
          <h1 className="text-[1.75rem] leading-[1.15] font-bold tracking-tight">Sáu cách giao dịch, một cách còn trụ được</h1>
          <p className="mt-2 text-gray-400 leading-relaxed">Mọi phương pháp trong app, chấm trên cùng dữ liệu vàng từ tháng 5/2012 đến 3/12/2026 và cùng một mức phí.</p>
        </header>
        <Race />
        <ul className="card !p-0 divide-y divide-border">{evidence.methods.map((m) => <Item key={m.id} m={m} />)}</ul>
        <Other />
        <Trust />
      </div>
    </AppShell>
  );
}

/** Tổng R cộng dồn theo tháng, chung một trục để so được với nhau */
function Race() {
  const [ref, w] = useWidth<HTMLDivElement>();
  const H = 260, R = 78, ms = [...evidence.methods].sort((a) => (a.id === 'usopen' ? 1 : -1));
  const all = ms.flatMap((m) => m.curve), mn = Math.min(...all), mx = Math.max(...all), n = ms[0].curve.length;
  const x = (i: number) => 34 + (i / (n - 1)) * (w - R - 34), y = (v: number) => 10 + ((mx - v) / (mx - mn)) * (H - 36);
  const ends = spread(ms.map((m) => y(m.curve[n - 1])), 15, 12, H - 30);
  return (
    <section className="card !px-3">
      <h2 className="text-sm text-gray-400 px-1">Tổng lãi lỗ cộng dồn, tính bằng R</h2>
      <div ref={ref} className="mt-2">
        <svg width={w} height={H} role="img" aria-label={`Tổng R sau 14 năm: ${evidence.methods.map((m) => `${m.name} ${rText(m.sum, 0)}`).join(', ')}`} className="block">
          {[100, 0, -100, -200].map((v) => v <= mx + 10 && v >= mn - 10 && (
            <g key={v}><line x1="34" x2={w - R} y1={y(v)} y2={y(v)} stroke={v ? '#21262d' : '#484f58'} /><text x="28" y={y(v) + 4} textAnchor="end" fontSize="11" fill="#8b949e" className="tabular-nums">{v < 0 ? `−${-v}` : v}</text></g>
          ))}
          {[2014, 2018, 2022, 2026].map((yr) => <text key={yr} x={x((yr - 2012) * 12 - 5)} y={H - 6} textAnchor="middle" fontSize="11" fill="#8b949e">{yr}</text>)}
          {ms.map((m) => <path key={m.id} d={`M${m.curve.map((v, i) => `${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('L')}`} fill="none" stroke={m.id === 'usopen' ? GOLD : '#6e7681'} strokeWidth={m.id === 'usopen' ? 2.5 : 1.25} strokeLinejoin="round" />)}
          {ms.map((m, i) => <text key={m.id} x={w - R + 7} y={ends[i] + 4} fontSize="12" fontWeight={m.id === 'usopen' ? 700 : 400} fill={m.id === 'usopen' ? GOLD : '#9da7b3'}>{SHORT[m.id]}</text>)}
        </svg>
      </div>
      <p className="text-xs text-gray-500 px-1 mt-1">1R là số tiền mất khi một lệnh, hoặc một rổ, chạm cắt lỗ.</p>
    </section>
  );
}

function Item({ m }: { m: Method }) {
  const ys = Object.entries(m.years), top = Math.max(...ys.map(([, v]) => Math.abs(v)));
  const up = ys.filter(([, v]) => v > 0).length;
  return (
    <li id={m.id}>
      <details className="group">
        <summary className="px-4 py-3.5 min-h-[64px] cursor-pointer list-none flex items-center justify-between gap-3 [&::-webkit-details-marker]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent rounded-xl">
          <span className="min-w-0"><span className="block font-semibold">{m.name}</span><span className="mt-1 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-gray-400"><span className={`border rounded px-1.5 py-0.5 ${TAG[m.verdict].c}`}>{TAG[m.verdict].t}</span>{GIST[m.id]}</span></span>
          <span className="text-right shrink-0"><span className={`block text-lg font-bold tabular-nums ${m.verdict === 'loai' && m.t < 1 && m.sum > -5 ? 'text-gray-300' : rTone(m.sum)}`}>{rText(m.sum, 0)}</span><span className="block text-xs text-gray-500 tabular-nums">{num(m.n)} {m.id === 'dca' ? 'rổ' : 'lệnh'}</span></span>
        </summary>
        <div className="px-4 pb-4 text-sm text-gray-300 space-y-3">
          <p>{m.desc} {m.why}</p>
          <dl className="grid grid-cols-3 gap-3">
            <Stat k="Tỷ lệ thắng" v={`${Math.round(m.win * 100)}%`} />
            <Stat k="Mỗi lệnh" v={rText(m.avg)} c={rTone(m.avg)} />
            <Stat k="Sụt sâu nhất" v={`${num(m.dd)}R`} />
          </dl>
          <div>
            <div className="flex items-end gap-[3px] h-24" role="img" aria-label={`Lãi lỗ từng năm: ${ys.map(([y, v]) => `${y} ${rText(v, 0)}`).join(', ')}`}>
              {ys.map(([y, v]) => (
                <div key={y} className="flex-1 h-full flex flex-col" title={`${y}: ${rText(v, 1)}`}>
                  <div className="flex-1 flex items-end"><div className="w-full rounded-t-sm bg-emerald-500/80" style={{ height: `${v > 0 ? Math.max(3, (v / top) * 100) : 0}%` }} /></div>
                  <div className="flex-1 border-t border-gray-600"><div className="w-full rounded-b-sm bg-red-500/70" style={{ height: `${v < 0 ? Math.max(3, (-v / top) * 100) : 0}%` }} /></div>
                </div>
              ))}
            </div>
            <div className="flex justify-between text-xs text-gray-500 mt-1"><span>{ys[0][0]}</span><span>Có lãi {up} trên {ys.length} năm</span><span>{ys[ys.length - 1][0]}</span></div>
          </div>
          <ul className="space-y-1">{PARTS.map((p, i) => <li key={p} className="flex justify-between"><span className="text-gray-400">{p}</span><span className={`tabular-nums font-semibold ${rTone(m.parts[i])}`}>{rText(m.parts[i], 1)}</span></li>)}</ul>
        </div>
      </details>
    </li>
  );
}
const Stat = ({ k, v, c = '' }: { k: string; v: string; c?: string }) => <div><dt className="text-xs text-gray-500">{k}</dt><dd className={`font-semibold tabular-nums mt-0.5 ${c}`}>{v}</dd></div>;

function Other() {
  return (
    <section className="card text-sm text-gray-300 space-y-3">
      <h2 className="font-semibold text-base text-gray-200">Còn giữ vàng dài hạn thì sao</h2>
      <p>Từ 1999 đến tháng 12/2026, giá vàng tăng 12,7 lần, trung bình 9,5% mỗi năm. Không luật nào trong app theo kịp. Đổi lại, có lúc nó mất 45% từ đỉnh và nhiều năm mới hồi.</p>
      <p>Giữ lệnh mua XAUUSD trên sàn không cho kết quả đó: ước tính phí qua đêm khoảng 2,5% cộng lãi suất USD mỗi năm, cùng quãng thời gian chỉ còn 3,4 lần.</p>
    </section>
  );
}

function Trust() {
  return (
    <section className="card text-sm text-gray-300 space-y-3">
      <h2 className="font-semibold text-base text-gray-200">Chấm như thế nào</h2>
      <p>Lệnh được mô phỏng trên nến 5 phút (từ tháng 10/2020) và 15 phút (trước đó), từ hai nguồn giá độc lập khớp nhau. Mọi phương pháp chịu cùng mức phí: spread 0,30$ và trượt giá 0,20$ mỗi lệnh dừng, quy theo giá vàng từng năm. Bot DCA tính thêm phí qua đêm.</p>
      <p>App đã thử hơn 1.100 bộ luật, nên chắc chắn có luật đẹp nhờ may. Để loại trừ, dữ liệu được xáo trộn 300 lần rồi dò lại y hệt. Không lần nào nhóm luật phá vùng đẹp bằng trên giá thật.</p>
      <p>Dù vậy, luật phiên Mỹ được chọn sau khi đã nhìn hết 14 năm, nên thực tế thường kém hơn con số ở đây. Chỉ <Link href="/today" className="text-accent underline underline-offset-4">nhật ký chạy thật</Link> mới trả lời được.</p>
      <div>
        <h3 className="font-semibold text-gray-200 mb-1">Spread quyết định luật phiên Mỹ sống hay chết</h3>
        <dl className="divide-y divide-border">{[['0,20$', 107], ['0,30$', 94], ['0,50$', 69], ['1,00$', 5], ['1,30$', -33]].map(([k, v]) => <div key={k} className="flex justify-between py-2"><dt className="text-gray-400">Spread {k}</dt><dd className={`tabular-nums font-semibold ${rTone(v as number)}`}>{rText(v as number, 0)}</dd></div>)}</dl>
      </div>
      <p className="text-gray-400">Chưa chấm được: Bot lướt nhanh, vì cần dữ liệu từng tick kèm spread. Setup “Theo luận điểm” chỉ chấm được 2 năm và lỗ 17R.</p>
    </section>
  );
}
