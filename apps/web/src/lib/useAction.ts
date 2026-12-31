import { useCallback, useState } from 'react';

/** Bấm nút thì gọi máy chủ: biết đang chạy việc nào, và lỗi thì nói ra thay vì im lặng. Trả về true khi xong. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState('');
  const run = useCallback(async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id); setError('');
    try { await fn(); return true; } catch (e: any) { setError(e?.message || 'Không nối được máy chủ'); return false; } finally { setBusy(null); }
  }, []);
  return { busy, error, run, clear: useCallback(() => setError(''), []) };
}
