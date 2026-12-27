const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export function getToken() {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem('token');
}

/** Xoá dữ liệu riêng tư trên máy này */
function forget() {
  for (const k of ['token', 'user', 'ai:chat']) localStorage.removeItem(k);
}

async function request(path: string, options: RequestInit = {}): Promise<Response> {
  const token = getToken();
  const headers: Record<string, string> = { ...(options.headers as any) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';

  // Mất mạng hoặc máy chủ đang khởi động lại: trình duyệt chỉ báo "Failed to fetch", nên nói lại bằng tiếng Việt
  const res = await fetch(`${API}/api${path}`, { ...options, headers }).catch(() => { throw Object.assign(new Error('Không nối được máy chủ, kiểm tra mạng rồi thử lại'), { lost: true }); });
  // Chỉ coi là hết phiên khi đang có phiên. Nhập sai mật khẩu cũng trả về 401 nhưng phải hiện lỗi, không tải lại trang.
  if (res.status === 401 && token && !path.startsWith('/auth/login')) {
    forget();
    window.location.href = '/login';
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const m = Array.isArray(err.message) ? err.message.join('. ') : err.message;
    throw Object.assign(new Error(res.status === 413 ? 'File quá lớn, tối đa 3 MB' : m ?? `Lỗi ${res.status}`), { status: res.status });
  }
  return res;
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  return (await request(path, options)).json();
}

/** Tải file riêng tư (ảnh nhật ký, file đính kèm): phải kèm phiên đăng nhập nên không dùng link trực tiếp được */
export async function fetchFile(ref: string): Promise<Blob> {
  return (await request(`/files/${ref.slice(5)}`)).blob();
}
/** Tải một file về máy, cũng phải kèm phiên đăng nhập */
export async function download(path: string, name: string) {
  const url = URL.createObjectURL(await (await request(path)).blob()), a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
export const isStored = (ref?: string | null): ref is `file:${string}` => !!ref && ref.startsWith('file:');

export function logout() {
  forget();
  window.location.href = '/login';
}
