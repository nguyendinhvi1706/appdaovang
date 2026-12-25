'use client';
import { rText, rTone, type Today } from '@/lib/daily';
import { useWidth } from '@/lib/useWidth';

/** Kết quả chạy thật đặt trong dải mà kiểm định 14 năm dự đoán */
export default function LiveRecord({ score }: { score: Today['score'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const n = score.trades.length, H = 132, N = Math.max(40, Math.ceil((n + 8) / 20) * 20), { mean, sd } = score.expect;
  const low = (k: number) => k * mean - 1.64 * sd * Math.sqrt(k), high = (k: number) => k * mean + 1.64 * sd * Math.sqrt(k);
  let c = 0;
  const pts = [0, ...score.trades.map((t) => (c += t.r))];
  const mn = Math.min(low(N), ...pts), mx = Math.max(high(N), ...pts);
  const x = (k: number) => (k / N) * (w - 34), y = (v: number) => 8 + ((mx - v) / (mx - mn)) * (H - 16);
  const ks = Array.from({ length: 41 }, (_, i) => (i / 40) * N);
  const need = score.minJudge - n;
  return (
    <section className="card">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold">Kết quả chạy thật</h2>
        <span className="text-sm text-gray-400">{n} lệnh, bỏ {score.skips} ngày</span>
      </div>
      <div className={`text-3xl font-bold tabular-nums mt-2 ${rTone(score.sum)}`}>{n ? rText(score.sum) : 'Chưa có lệnh'}</div>
      <div ref={ref} className="mt-3">
        <svg width={w} height={H} role="img" aria-label={`Đã chạy ${n} lệnh, tổng ${rText(score.sum)}. Vùng dự kiến của kiểm định được tô vàng.`}>
          <path d={`M${ks.map((k) => `${x(k)} ${y(high(k))}`).join('L')}L${[...ks].reverse().map((k) => `${x(k)} ${y(low(k))}`).join('L')}Z`} fill="#d4a017" fillOpacity=".12" />
          <line x1="0" x2={x(N)} y1={y(0)} y2={y(0)} stroke="#30363d" />
          <path d={`M0 ${y(0)}L${x(N)} ${y(N * mean)}`} stroke="#d4a017" strokeOpacity=".7" strokeDasharray="3 4" fill="none" />
          {n > 0 && <path d={`M${pts.map((v, k) => `${x(k)} ${y(v)}`).join('L')}`} stroke="#e6edf3" strokeWidth="2" fill="none" strokeLinejoin="round" />}
          <circle cx={x(n)} cy={y(pts[n])} r="4" fill="#e6edf3" />
          <text x={x(N) + 5} y={y(0) + 4} fontSize="11" fill="#8b949e">0R</text>
        </svg>
      </div>
      <p className="text-sm text-gray-400 mt-2">
        {score.stop ? <span className="text-red-400">App đã ngừng gửi lệnh. {score.why}.</span>
          : need > 0 ? `Vùng vàng là kết quả bình thường theo kiểm định. Cần thêm ${need} lệnh mới đủ để đánh giá.`
          : 'Đường trắng còn nằm trong vùng vàng là bình thường. Rơi xuống dưới thì app tự ngừng gửi lệnh.'}
      </p>
      <p className="text-xs text-gray-500 mt-2">1R là số tiền mất khi một lệnh chạm cắt lỗ. Đã trừ spread và trượt giá ước tính.</p>
    </section>
  );
}
