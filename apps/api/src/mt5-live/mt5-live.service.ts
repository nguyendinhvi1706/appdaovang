import {
  BadRequestException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from '../telegram/telegram.service';
import { cleanHistory, cleanLive, cleanLogin, dayLossPct, LiveData, LiveHistory, slump } from './mt5-live.types';

type Link = { userId: string; keyHash: string; lossPct: number; offlineAlert: boolean };
type Acc = {
  login: string; data: LiveData; seenAt: number; savedAt: number; dirty: boolean;
  history?: LiveHistory; historyAt: number; historyBalance: number; historyFresh: boolean;
  online: boolean; offlineAlerted: boolean; alertDay?: string;
};
type UserState = { link: Link | null; accs: Map<string, Acc> };

const KEY_RE = /^ADV(-[A-Z2-7]{8}){4}$/;
const ONLINE_MS = 60_000;          // quá 60 giây không có số liệu thì coi là ngoại tuyến
const OFFLINE_ALERT_MS = 3 * 60_000;
const SAVE_MS = 6 * 3600_000;      // ghi database thưa: Neon Free chỉ có 100 CU-giờ/tháng
const MAX_ACCOUNTS = 10;

const hashKey = (k: string) => createHash('sha256').update(k).digest('hex');

function newKey(): string {
  const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const c = [...randomBytes(32)].map((b) => abc[b % 32]).join(''); // 160 bit ngẫu nhiên
  return `ADV-${c.slice(0, 8)}-${c.slice(8, 16)}-${c.slice(16, 24)}-${c.slice(24)}`;
}

/**
 * Nhận số liệu CHỈ XEM từ EA trong MT5 và phục vụ cho trang Tài khoản.
 * Không có đường nào gửi lệnh ngược về MT5.
 */
@Injectable()
export class Mt5LiveService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(Mt5LiveService.name);
  private users = new Map<string, Promise<UserState>>();
  private keyOwner = new Map<string, string>(); // mã băm key -> userId
  private lookups: number[] = [];
  private timer?: NodeJS.Timeout;

  constructor(private prisma: PrismaService, private telegram: TelegramService) {}

  onModuleInit() {
    this.timer = setInterval(() => this.sweep().catch((e) => this.logger.warn(`Quét MT5 lỗi: ${e?.message ?? e}`)), 30_000);
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    for (const [userId, p] of this.users) {
      const st = await p.catch(() => null);
      for (const acc of st?.accs.values() ?? []) if (acc.dirty) await this.save(userId, acc);
    }
  }

  // ---------- Trạng thái trong RAM ----------

  private state(userId: string): Promise<UserState> {
    let p = this.users.get(userId);
    if (!p) {
      p = this.load(userId);
      this.users.set(userId, p);
      p.catch(() => this.users.delete(userId)); // lỗi database thì lần sau thử lại
    }
    return p;
  }

  private async load(userId: string): Promise<UserState> {
    const [link, rows] = await Promise.all([
      this.prisma.mt5Link.findUnique({ where: { userId } }),
      this.prisma.mt5Snapshot.findMany({ where: { userId } }),
    ]);
    if (link) this.keyOwner.set(link.keyHash, userId);
    const accs = new Map<string, Acc>();
    for (const r of rows) {
      const seenAt = r.seenAt.getTime();
      const data = r.data as unknown as LiveData;
      accs.set(r.login, {
        login: r.login, data, seenAt, savedAt: seenAt, dirty: false,
        history: (r.history as unknown as LiveHistory) ?? undefined, historyAt: seenAt, historyBalance: data.balance, historyFresh: false,
        online: false, offlineAlerted: true, alertDay: r.alertDay ?? undefined,
      });
    }
    return { link: link as Link | null, accs };
  }

  private async auth(key: unknown): Promise<{ userId: string; st: UserState }> {
    const k = typeof key === 'string' ? key.trim().toUpperCase() : '';
    if (!KEY_RE.test(k)) throw new UnauthorizedException('Key không đúng');
    const hash = hashKey(k);
    let userId = this.keyOwner.get(hash);
    if (!userId) {
      // Chặn dò key: tối đa 30 lần tra database mỗi phút
      const now = Date.now();
      this.lookups = this.lookups.filter((t) => now - t < 60_000);
      if (this.lookups.length >= 30) throw new HttpException('Thử lại sau ít phút', 429);
      this.lookups.push(now);
      const link = await this.prisma.mt5Link.findUnique({ where: { keyHash: hash } });
      if (!link) throw new UnauthorizedException('Key không đúng');
      userId = link.userId as string;
    }
    const st = await this.state(userId);
    if (st.link?.keyHash !== hash) throw new UnauthorizedException('Key đã bị thay');
    return { userId, st };
  }

  /** Dùng chung key cho màn hình Bot */
  async userOfKey(key: unknown): Promise<string> {
    return (await this.auth(key)).userId;
  }

  // ---------- EA gửi lên ----------

  async push(key: unknown, body: unknown) {
    const { userId, st } = await this.auth(key);
    const data = cleanLive(body);
    if (!data) throw new BadRequestException('Thiếu số tài khoản');
    const now = Date.now();
    let acc = st.accs.get(data.login);
    const isNew = !acc;
    if (!acc) {
      if (st.accs.size >= MAX_ACCOUNTS) throw new BadRequestException(`Tối đa ${MAX_ACCOUNTS} tài khoản`);
      acc = {
        login: data.login, data, seenAt: now, savedAt: 0, dirty: true,
        historyAt: 0, historyBalance: 0, historyFresh: false, online: true, offlineAlerted: false,
      };
      st.accs.set(data.login, acc);
    }
    acc.data = data;
    acc.seenAt = now;
    acc.dirty = true;
    acc.online = true;
    acc.offlineAlerted = false;
    if (isNew || now - acc.savedAt > SAVE_MS) void this.save(userId, acc);
    void this.checkLoss(userId, st, acc).catch((e) => this.logger.warn(`Báo lỗ lỗi: ${e?.message ?? e}`));

    // Chỉ xin lịch sử khi thật sự cần, để EA và máy chủ nhẹ
    const wantHistory = !acc.historyFresh || Math.abs(acc.historyBalance - data.balance) > 0.001
      ? now - acc.historyAt > 20_000 || !acc.historyFresh
      : now - acc.historyAt > 10 * 60_000;
    return { ok: 1, hist: wantHistory ? 1 : 0 };
  }

  async pushHistory(key: unknown, body: any) {
    const { userId, st } = await this.auth(key);
    const acc = st.accs.get(cleanLogin(body?.login));
    if (!acc) throw new BadRequestException('Chưa có số liệu tài khoản này');
    const first = !acc.historyFresh;
    acc.history = cleanHistory(body);
    acc.historyAt = Date.now();
    acc.historyBalance = acc.data.balance;
    acc.historyFresh = true;
    acc.dirty = true;
    if (first) void this.save(userId, acc);
    return { ok: 1 };
  }

  // ---------- App đọc ----------

  async overview(userId: string) {
    const st = await this.state(userId);
    const now = Date.now();
    return {
      hasKey: !!st.link,
      lossPct: st.link?.lossPct ?? 5,
      offlineAlert: st.link?.offlineAlert ?? true,
      accounts: [...st.accs.values()]
        .sort((a, b) => b.seenAt - a.seenAt || a.login.localeCompare(b.login))
        .map((a) => ({ ...a.data, online: now - a.seenAt < ONLINE_MS, ageSec: Math.round((now - a.seenAt) / 1000), historyAt: a.historyAt })),
    };
  }

  /** Mỗi tài khoản đang thấp hơn đỉnh bao nhiêu phần trăm. Không đưa userId thì trả các tài khoản đang gửi số liệu, chỉ đọc RAM. */
  async slumps(userId?: string) {
    const out: { userId: string; login: string; demo: boolean; pct: number; at: number }[] = [];
    if (userId) await this.state(userId);
    for (const [id, p] of userId ? [[userId, this.users.get(userId)!] as const] : this.users) {
      const st = await p.catch(() => null);
      for (const a of st?.accs.values() ?? []) if (userId || Date.now() - a.seenAt < 3600_000) out.push({ userId: id, login: a.login, demo: a.data.demo, pct: slump(a.data, a.history), at: Math.floor(a.seenAt / 1000) });
    }
    return out;
  }

  async history(userId: string, login: string) {
    const acc = (await this.state(userId)).accs.get(login);
    if (!acc) throw new NotFoundException('Không tìm thấy tài khoản');
    return acc.history ?? { trades: [], daily: [] };
  }

  /** Tạo key mới (key cũ mất hiệu lực ngay). Key gốc chỉ trả về đúng một lần. */
  async createKey(userId: string) {
    const st = await this.state(userId);
    const key = newKey();
    const keyHash = hashKey(key);
    const link = await this.prisma.mt5Link.upsert({
      where: { userId }, create: { userId, keyHash }, update: { keyHash },
    });
    if (st.link) this.keyOwner.delete(st.link.keyHash);
    st.link = link as Link;
    this.keyOwner.set(keyHash, userId);
    return { key };
  }

  async settings(userId: string, body: any) {
    const st = await this.state(userId);
    if (!st.link) throw new BadRequestException('Hãy tạo key trước');
    const data: { lossPct?: number; offlineAlert?: boolean } = {};
    if (body?.lossPct !== undefined) {
      const n = Number(body.lossPct);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new BadRequestException('Mức lỗ phải từ 0 đến 100%');
      data.lossPct = n;
    }
    if (typeof body?.offlineAlert === 'boolean') data.offlineAlert = body.offlineAlert;
    const link = await this.prisma.mt5Link.update({ where: { userId }, data });
    st.link = link as Link;
    return { lossPct: link.lossPct, offlineAlert: link.offlineAlert };
  }

  async remove(userId: string, login: string) {
    const st = await this.state(userId);
    await this.prisma.mt5Snapshot.deleteMany({ where: { userId, login } });
    st.accs.delete(login);
    return { ok: 1 };
  }

  // ---------- Lưu và cảnh báo ----------

  private async save(userId: string, acc: Acc) {
    acc.savedAt = Date.now();
    acc.dirty = false;
    const row = {
      data: acc.data as any, history: (acc.history as any) ?? undefined, seenAt: new Date(acc.seenAt), alertDay: acc.alertDay ?? null,
    };
    try {
      await this.prisma.mt5Snapshot.upsert({
        where: { userId_login: { userId, login: acc.login } }, create: { userId, login: acc.login, ...row }, update: row,
      });
    } catch (e: any) {
      acc.dirty = true;
      this.logger.warn(`Lưu số liệu MT5 lỗi: ${String(e?.message ?? e).split('\n').pop()}`);
    }
  }

  private async sweep() {
    const now = Date.now();
    for (const [userId, p] of this.users) {
      const st = await p.catch(() => null);
      if (!st) continue;
      for (const acc of st.accs.values()) {
        const age = now - acc.seenAt;
        if (acc.online && age > ONLINE_MS) {
          acc.online = false;
          await this.save(userId, acc);
        }
        if (!acc.offlineAlerted && age > OFFLINE_ALERT_MS) {
          acc.offlineAlerted = true;
          if (st.link?.offlineAlert && acc.data.positionCount > 0) {
            await this.telegram.sendToUser(userId,
              `📴 <b>MT5 mất kết nối</b> — ${this.name(acc.data)}\n` +
              `Còn <b>${acc.data.positionCount}</b> lệnh mở, thả nổi ${this.money(acc.data.floating, acc.data.currency)} lúc cuối cùng.\n` +
              `Kiểm tra máy tính/VPS đang chạy MT5.`);
          }
        }
      }
    }
  }

  private async checkLoss(userId: string, st: UserState, acc: Acc) {
    const d = acc.data;
    const limit = st.link?.lossPct ?? 0;
    if (limit <= 0 || !d.day || acc.alertDay === d.day) return;
    const loss = dayLossPct(d);
    if (loss < limit) return;
    acc.alertDay = d.day; // đánh dấu trước để hai lần gửi sát nhau không báo trùng
    await this.save(userId, acc);
    await this.telegram.sendToUser(userId,
      `🔻 <b>Lỗ ${loss.toFixed(1)}% trong ngày</b> — ${this.name(d)}\n` +
      `Đã chốt: ${this.money(d.closedToday, d.currency)}\nThả nổi: ${this.money(d.floating, d.currency)}\n` +
      `Equity: <b>${d.equity.toFixed(2)} ${this.esc(d.currency)}</b>\nMức báo bạn đặt: ${limit}%`);
  }

  private name(d: LiveData) { return `${this.esc(d.login)}${d.demo ? ' (demo)' : ''}`; }
  private money(v: number, cur: string) { return `${v >= 0 ? '+' : ''}${v.toFixed(2)} ${this.esc(cur)}`; }
  private esc(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
}
