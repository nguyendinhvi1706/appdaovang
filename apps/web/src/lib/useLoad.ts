import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

export type Load<T> = {
  data: T | null; error: string;
  /** Lúc nhận được số liệu đang hiện (mili giây) */
  at: number | null;
  /** Chờ quá 4 giây, thường là máy chủ đang khởi động */
  slow: boolean;
  reload: () => void;
};

/**
 * Tải số liệu và tự làm mới sau mỗi `every` giây (0 là không tự làm mới). Ẩn trang thì nghỉ, quay lại thì làm mới ngay.
 * Làm mới bị lỗi thì giữ số liệu cũ và báo lỗi, không xoá trắng màn hình.
 */
export function useLoad<T>(path: string | null, every = 0): Load<T> {
  const [s, setS] = useState<{ path: string | null; data: T | null; error: string; at: number | null; slow: boolean }>({ path, data: null, error: '', at: null, slow: false });
  const now = useRef(path);
  now.current = path;
  const reload = useCallback(() => {
    if (!path) return;
    api<T>(path).then(
      (data) => { if (now.current === path) setS({ path, data, error: '', at: Date.now(), slow: false }); },
      (e) => { if (now.current === path) setS((o) => ({ ...(o.path === path ? o : { data: null, at: null }), path, slow: false, error: e?.message || 'Không kết nối được máy chủ' })); },
    );
  }, [path]);
  useEffect(() => {
    reload();
    const slow = setTimeout(() => setS((o) => (o.path === path && (o.data || o.error) ? o : { path, data: null, error: '', at: null, slow: true })), 4000);
    const wake = () => { if (!document.hidden) reload(); };
    const timer = every ? setInterval(wake, every * 1000) : undefined;
    document.addEventListener('visibilitychange', wake);
    return () => { clearTimeout(slow); clearInterval(timer); document.removeEventListener('visibilitychange', wake); };
  }, [reload, path, every]);
  // Vừa đổi đường dẫn mà chưa có kết quả thì không được hiện số liệu của đường dẫn cũ
  return s.path === path ? { ...s, reload } : { data: null, error: '', at: null, slow: false, reload };
}
