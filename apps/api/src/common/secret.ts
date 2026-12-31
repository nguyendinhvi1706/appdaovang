import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';

/**
 * Mã hoá những khoá phải cất trong database (hiện chỉ có token bot Telegram), bằng AES-256-GCM. Khoá mã hoá suy ra từ JWT_SECRET,
 * thứ chỉ nằm trên Render, nên ai lấy được bản sao database cũng không đọc được. Đổi JWT_SECRET thì những gì đã mã hoá phải nhập lại.
 */
const HEAD = 'enc1:';
const keyOf = (use: string) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Chưa đặt JWT_SECRET nên không mã hoá được');
  return Buffer.from(hkdfSync('sha256', secret, 'appdaovang', use, 32));
};
export const isSealed = (v: string) => v.startsWith(HEAD);

/** use: tên thứ được cất. Bản mã của thứ này đem dán sang chỗ khác thì không mở được. */
export function seal(text: string, use: string): string {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', keyOf(use), iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return HEAD + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}
/** null khi không mở được: JWT_SECRET đã đổi, hoặc chuỗi bị hỏng */
export function unseal(sealed: string, use: string): string | null {
  try {
    const raw = Buffer.from(sealed.slice(HEAD.length), 'base64url'), d = createDecipheriv('aes-256-gcm', keyOf(use), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch { return null; }
}
