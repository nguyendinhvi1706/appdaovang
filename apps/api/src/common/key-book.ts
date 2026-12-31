/**
 * Sổ ghi lần dùng gần nhất của từng khoá API, để trang Cài đặt nói được khoá đang tốt hay đang lỗi. Chỉ nằm trong RAM và không giữ
 * khoá, địa chỉ gọi hay nguyên văn câu lỗi, vì những thứ đó có thể chứa chính cái khoá.
 */
export type KeyId = 'twelve' | 'fred' | 'ai' | 'telegram';
/** TU_CHOI: nhà cung cấp không nhận khoá. HET_LUOT: khoá đúng nhưng hết lượt. MANG: không gọi được hoặc họ đang hỏng. */
export type Trouble = 'TU_CHOI' | 'HET_LUOT' | 'MANG';
type Note = { okAt: number; badAt: number; why: Trouble | null };

export function troubleOf(status: number | null | undefined, text = ''): Trouble {
  if (status === 429 || /run out of api credits|rate.?limit|too many/i.test(text)) return 'HET_LUOT';
  if (status === 401 || status === 403 || /api[ _]?key/i.test(text)) return 'TU_CHOI';
  return 'MANG';
}

export class KeyBook {
  private notes = new Map<KeyId, Note>();
  private of(id: KeyId) { let n = this.notes.get(id); if (!n) this.notes.set(id, (n = { okAt: 0, badAt: 0, why: null })); return n; }
  ok(id: KeyId, now = Date.now()) { this.of(id).okAt = now; }
  bad(id: KeyId, why: Trouble, now = Date.now()) { Object.assign(this.of(id), { badAt: now, why }); }
  /** Vừa đổi khoá thì kết quả của khoá cũ không còn nghĩa */
  forget(id: KeyId) { this.notes.delete(id); }
  read(id: KeyId): { okAt: number | null; trouble: Trouble | null; at: number | null } {
    const n = this.notes.get(id), broken = !!n && n.badAt > n.okAt;
    return { okAt: n?.okAt || null, trouble: broken ? n!.why : null, at: n ? Math.max(n.okAt, n.badAt) || null : null };
  }
}
export const keyBook = new KeyBook();
