'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import BotCompare, { type BotView } from '@/components/BotCompare';
import { CopyBox } from '@/components/Mt5Setup';
import { api } from '@/lib/api';
import { left } from '@/lib/daily';

const FILE = 'AppDaoVang_PhienMy.mq5';
const RAW = `https://raw.githubusercontent.com/nguyendinhvi1706/appdaovang/main/marketplace-assets/${FILE}`;

const API_URL = 'https://appdaovang-api-olkp.onrender.com';
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Bot phiên Mỹ: trạng thái, bảng so với app, cách tải, backtest và nối với app */
export default function SessionBotCard() {
  const [v, setV] = useState<BotView | null>(null);
  const [note, setNote] = useState('');

  const load = useCallback(() => { if (!document.hidden) api<BotView>('/daily/bot').then(setV).catch(() => {}); }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    document.addEventListener('visibilitychange', load);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, [load]);

  async function download() {
    setNote('Đang tải…');
    try {
      const res = await fetch(RAW, { cache: 'no-store' });
      if (!res.ok) throw new Error();
      const url = URL.createObjectURL(await res.blob()), a = document.createElement('a');
      a.href = url; a.download = FILE; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setNote(`Đã tải ${FILE}.`);
    } catch { setNote('Không tải được. Bấm “Xem mã nguồn” rồi lưu trang lại.'); }
  }

  const on = v?.connected ? v : null;
  const guide = (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button onClick={download} className="btn min-h-[2.75rem]">Tải bot</button>
        <a href={RAW} target="_blank" rel="noreferrer" className="text-sm text-accent underline">Xem mã nguồn</a>
        <span role="status" className="text-sm text-gray-400">{note}</span>
      </div>
      <h3 className="mt-6 font-semibold">Backtest</h3>
      <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm">
        <li>MT5 → File → Open Data Folder, chép file vào <b>MQL5/Experts</b>. Mở file bằng MetaEditor, nhấn <b>F7</b>.</li>
        <li>MT5 → nhấn <b>Ctrl+R</b> mở Strategy Tester. Chọn bot, mã vàng của sàn, khung M5, kiểu <b>Every tick based on real ticks</b>.</li>
        <li>Chọn khoảng ngày dài nhất sàn có, vốn <b>100.000 USD</b> để không bỏ lệnh vì lot nhỏ nhất. Bấm Start.</li>
        <li>Mở tab <b>Journal</b>, xem các dòng cuối: bot in kết quả từng năm cạnh số kiểm định của app.</li>
      </ol>
      <h3 className="mt-6 font-semibold">Chạy demo và nối với app</h3>
      <ol className="mt-2 list-decimal space-y-3 pl-5 text-sm">
        <li>Lấy key ở <Link href="/accounts" className="text-accent underline">trang Tài khoản</Link>. Đã có key thì dùng chung.</li>
        <li>MT5 → Tools → Options → Expert Advisors, tick “Allow WebRequest for listed URL” và thêm:<CopyBox value={API_URL} /></li>
        <li>Bật nút <b>Algo Trading</b>, kéo bot vào biểu đồ vàng của tài khoản demo, dán key vào ô <b>InpKey</b>.</li>
        <li>Để MT5 mở từ trước 22:30 tới khi lệnh đóng lúc 4:00. Sau mỗi phiên, bảng so hiện ở đây.</li>
      </ol>
      <p className="mt-3 text-xs text-gray-500">Mùa hè, các giờ trên sớm hơn một tiếng. Bot chỉ gửi kết quả lên app, app không điều khiển được bot này.</p>
    </>
  );

  return (
    <section id="phien-my" className="card scroll-mt-20">
      <h2 className="text-lg font-semibold">Bot phiên Mỹ</h2>
      {on ? (
        <>
          <p className="mt-1 flex items-start gap-2 text-sm" aria-live="polite">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${!on.online ? 'bg-gray-500' : on.live.algo ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            <span className={on.online && !on.live.algo ? 'text-amber-200' : 'text-gray-300'}>{on.online ? `${cap(on.state)}.` : `Ngoại tuyến ${left(on.ageSec)}. Mở lại MT5 để bot chạy tiếp.`}</span>
          </p>
          <p className="mt-1 pl-4 text-xs text-gray-500">{on.live.demo ? 'Demo' : 'Tiền thật'}, {on.live.symbol}, rủi ro {String(on.live.risk).replace('.', ',')}% mỗi lệnh, spread {on.live.spread.toFixed(2).replace('.', ',')}$, giờ sàn {on.live.clock}</p>
          <div className="mt-6"><BotCompare v={on} /></div>
          <details className="mt-4 border-t border-border pt-3"><summary className="cursor-pointer py-1 text-sm text-gray-400">Tải bot, backtest và cách nối</summary><div className="mt-4">{guide}</div></details>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-gray-400">Tự đánh đúng luật ở trang Hôm nay. Backtest trên dữ liệu của chính sàn bạn trước, rồi mới chạy tài khoản demo.</p>
          <div className="mt-4">{guide}</div>
        </>
      )}
    </section>
  );
}
