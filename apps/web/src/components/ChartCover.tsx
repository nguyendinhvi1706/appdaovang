import { Failure, Skeleton } from '@/components/ui';

/** Lớp phủ lên biểu đồ lúc chưa có nến. Đã có nến cũ thì chỉ ghi chú ở góc, không che mất. */
export default function ChartCover({ error, loading, first, onRetry }: { error: string; loading: boolean; first: boolean; onRetry: () => void }) {
  if (error) return first ? <div className="absolute inset-0 z-10 grid place-items-center bg-panel p-6"><Failure text={error} onRetry={onRetry} /></div> : <p role="status" className="absolute left-2 top-2 z-10 rounded bg-surface/90 px-2 py-1 text-xs text-amber-300">Không tải được nến mới, đang hiện nến cũ. <button className="underline" onClick={onRetry}>Tải lại</button></p>;
  if (!loading) return null;
  return first ? <div className="absolute inset-0 z-10 bg-panel p-4" aria-busy="true"><span className="sr-only">Đang tải</span><Skeleton className="h-full w-full" /></div> : <span role="status" className="absolute left-2 top-2 z-10 rounded bg-surface/90 px-2 py-1 text-xs text-gray-400">Đang tải</span>;
}
