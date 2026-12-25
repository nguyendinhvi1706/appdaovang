'use client';
import { useState } from 'react';

const FILE = 'AppDaoVang_PhienMy.mq5';
const RAW = `https://raw.githubusercontent.com/nguyendinhvi1706/appdaovang/main/marketplace-assets/${FILE}`;

/** Tải bot phiên Mỹ và cách tự backtest trong MT5. Bot chạy độc lập, không cần key. */
export default function SessionBotCard() {
  const [note, setNote] = useState('');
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
  return (
    <section className="card">
      <h2 className="text-lg font-semibold">Bot phiên Mỹ</h2>
      <p className="mt-1 text-sm text-gray-400">Tự đánh đúng luật ở trang Hôm nay. Backtest trên dữ liệu của chính sàn bạn trước, chỉ chạy tài khoản demo.</p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button onClick={download} className="btn min-h-[2.75rem]">Tải bot</button>
        <a href={RAW} target="_blank" rel="noreferrer" className="text-sm text-accent underline">Xem mã nguồn</a>
        <span role="status" className="text-sm text-gray-400">{note}</span>
      </div>
      <ol className="mt-5 list-decimal space-y-3 pl-5 text-sm">
        <li>MT5 → File → Open Data Folder, chép file vào <b>MQL5/Experts</b>. Mở file bằng MetaEditor, nhấn <b>F7</b>.</li>
        <li>MT5 → nhấn <b>Ctrl+R</b> mở Strategy Tester. Chọn bot, mã vàng của sàn, khung M5, kiểu <b>Every tick based on real ticks</b>.</li>
        <li>Chọn khoảng ngày dài nhất sàn có, vốn <b>100.000 USD</b> để không bỏ lệnh vì lot nhỏ nhất. Bấm Start.</li>
        <li>Mở tab <b>Journal</b>, xem các dòng cuối: bot in kết quả từng năm cạnh số kiểm định của app.</li>
      </ol>
    </section>
  );
}
