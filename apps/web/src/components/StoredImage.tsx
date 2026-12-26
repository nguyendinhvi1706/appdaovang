'use client';
import { useEffect, useState } from 'react';
import { fetchFile, isStored } from '@/lib/api';

/** Ảnh nhật ký lưu riêng tư trên máy chủ. Bấm để xem cỡ lớn. */
export default function StoredImage({ src, alt }: { src: string; alt: string }) {
  const [url, setUrl] = useState('');
  const [err, setErr] = useState(false);
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!isStored(src)) return;
    let u = '', off = false;
    fetchFile(src).then((b) => { if (!off) setUrl((u = URL.createObjectURL(b))); }).catch(() => !off && setErr(true));
    return () => { off = true; if (u) URL.revokeObjectURL(u); };
  }, [src]);
  useEffect(() => {
    if (!big) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setBig(false);
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [big]);

  if (!isStored(src) || err) return <span className="flex h-28 w-40 items-center rounded-lg border border-border px-3 text-xs text-gray-500">{isStored(src) ? 'Chưa tải được ảnh' : 'Ảnh cũ đã mất khi app cập nhật'}</span>;
  if (!url) return <span className="h-28 w-40 rounded-lg border border-border bg-surface" aria-label="Đang tải ảnh" />;
  return (
    <>
      <button type="button" onClick={() => setBig(true)} aria-label={`Xem ảnh ${alt.toLowerCase()}`}><img src={url} alt={alt} className="h-28 rounded-lg border border-border" /></button>
      {big && (
        <div role="dialog" aria-label={alt} onClick={() => setBig(false)} className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-2">
          <img src={url} alt={alt} className="max-h-full max-w-full object-contain" />
          <button type="button" autoFocus className="absolute right-3 top-3 min-h-[2.75rem] rounded-lg bg-panel px-4 text-sm">Đóng</button>
        </div>
      )}
    </>
  );
}
