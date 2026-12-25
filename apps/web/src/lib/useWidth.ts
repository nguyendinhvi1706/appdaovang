import { useEffect, useRef, useState } from 'react';

/** Bề rộng thật của khung chứa, để vẽ SVG đúng tỷ lệ chữ trên mọi màn hình */
export function useWidth<T extends HTMLElement>(initial = 340) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}
/** Đẩy các nhãn sát nhau ra xa ít nhất `gap` điểm ảnh, giữ thứ tự */
export function spread(ys: number[], gap: number, lo: number, hi: number) {
  const o = ys.map((y, i) => ({ y, i })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < o.length; k++) o[k].y = Math.max(o[k].y, o[k - 1].y + gap);
  let over = o.length ? o[o.length - 1].y - hi : 0;
  for (let k = o.length - 1; k >= 0 && over > 0; k--) { o[k].y -= over; over = k ? Math.max(0, o[k - 1].y + gap - o[k].y) : 0; }
  const out: number[] = [];
  o.forEach((x) => { out[x.i] = Math.max(lo, x.y); });
  return out;
}
