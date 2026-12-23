'use client';
import { useEffect, useState } from 'react';

const GUIDE = {
  Android: ['Mở app bằng Chrome.', 'Bấm nút ⋮ ở góc trên.', 'Chọn “Thêm vào màn hình chính” rồi “Cài đặt”.'],
  iPhone: ['Mở app bằng Safari.', 'Bấm nút Chia sẻ.', 'Chọn “Thêm vào MH chính” rồi “Thêm”.'],
  Windows: ['Mở app bằng Chrome hoặc Edge.', 'Bấm biểu tượng cài đặt ở cuối thanh địa chỉ.', 'Chọn “Cài đặt”. App mở như một phần mềm riêng.'],
  Mac: ['Mở app bằng Safari.', 'Vào menu Tệp, chọn “Thêm vào Dock”.', 'Dùng Chrome thì bấm biểu tượng cài đặt ở cuối thanh địa chỉ.'],
} as const;
type Os = keyof typeof GUIDE;

export default function InstallGuide() {
  const [os, setOs] = useState<Os>('Android');
  useEffect(() => {
    const ua = navigator.userAgent;
    setOs(/iPhone|iPad/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : 'Windows');
  }, []);
  return (
    <div className="text-sm">
      <div className="grid grid-cols-4 gap-1 bg-surface rounded-lg p-1" role="tablist">
        {(Object.keys(GUIDE) as Os[]).map((o) => (
          <button key={o} role="tab" aria-selected={o === os} onClick={() => setOs(o)} className={`py-2 rounded-md ${o === os ? 'bg-panel text-accent font-semibold' : 'text-gray-400'}`}>{o}</button>
        ))}
      </div>
      <ol className="list-decimal pl-5 mt-4 space-y-1.5">{GUIDE[os].map((s) => <li key={s}>{s}</li>)}</ol>
      <p className="text-gray-400 mt-4">
        Thiết bị nào cũng xem và điều khiển được. Riêng bot phải chạy trong MT5 trên máy tính hoặc VPS, vì MT5 trên điện thoại không chạy được EA.
      </p>
    </div>
  );
}
