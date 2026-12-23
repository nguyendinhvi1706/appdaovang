import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Mt5LiveService } from '../mt5-live/mt5-live.service';
import { BotConfig, BotEvent, BotState, cleanBot, parseConfig } from './mt5-bot.types';

type Bot = {
  state: BotState; seenAt: number; run: number; lastEvent: number; events: BotEvent[]; points: [number, number][];
  cmd?: { id: number; action: string; config: BotConfig; at: number };
};

const ONLINE_MS = 20_000;
const CMD_TTL_MS = 30_000; // lệnh cũ không được chạy muộn khi EA nối lại
const MAX_BOTS = 5;
const ACTIONS = ['RUN', 'PAUSE', 'STOP', 'CONFIG'];

/**
 * Cầu nối giữa màn hình Bot và EA AppDaoVang_BotLuot. Tất cả nằm trong RAM, không ghi database.
 * Key của EA chỉ dùng để gửi số liệu và NHẬN lệnh; ra lệnh phải đăng nhập app.
 * Chỉ tài khoản demo: EA tự từ chối tài khoản thật, ở đây chặn thêm một lớp.
 */
@Injectable()
export class Mt5BotService {
  private users = new Map<string, Map<string, Bot>>();
  private lastCmdId = 0;

  constructor(private live: Mt5LiveService) {}

  async sync(key: unknown, body: any) {
    const userId = await this.live.userOfKey(key);
    const clean = cleanBot(body);
    if (!clean) throw new BadRequestException('Thiếu số tài khoản hoặc mã giao dịch');
    if (!clean.state.demo) throw new BadRequestException('Bot chỉ chạy trên tài khoản demo');
    let bots = this.users.get(userId);
    if (!bots) this.users.set(userId, (bots = new Map()));
    const id = clean.state.id;
    let bot = bots.get(id);
    const run = Math.round(Number(body?.run) || 0); // đổi mỗi lần EA khởi động, để đánh số nhật ký lại từ đầu
    if (!bot) {
      if (bots.size >= MAX_BOTS) {
        const old = [...bots.entries()].filter(([, b]) => Date.now() - b.seenAt > ONLINE_MS).sort((a, b) => a[1].seenAt - b[1].seenAt)[0];
        if (!old) throw new BadRequestException(`Tối đa ${MAX_BOTS} bot`);
        bots.delete(old[0]);
      }
      bots.set(id, (bot = { state: clean.state, seenAt: 0, run, lastEvent: 0, events: [], points: [] }));
    }
    if (bot.run !== run) { bot.run = run; bot.lastEvent = 0; }
    bot.state = clean.state;
    bot.seenAt = Date.now();
    for (const e of clean.events) {
      if (e.id <= bot.lastEvent) continue; // EA gửi lại vì lần trước mất mạng
      bot.lastEvent = e.id;
      bot.events.push(e);
    }
    bot.events = bot.events.slice(-120);
    const lastT = bot.points.length ? bot.points[bot.points.length - 1][0] : 0;
    bot.points = [...bot.points, ...clean.points.filter((p) => p[0] > lastT)].slice(-180);

    const c = bot.cmd;
    if (c && (clean.state.lastCmd >= c.id || Date.now() - c.at > CMD_TTL_MS)) bot.cmd = undefined;
    // Chuỗi đơn giản để MQL5 dễ tách: id|lệnh|lot|số lệnh|lỗ %|kiểu|chốt lời|cắt lỗ|spread
    const p = bot.cmd;
    const cmd = p ? [p.id, p.action, p.config.lot, p.config.max, p.config.lossPct, p.config.mode, p.config.tp, p.config.sl, p.config.spread].join('|') : '';
    return { ok: 1, ev: bot.lastEvent, cmd };
  }

  overview(userId: string) {
    const now = Date.now();
    return [...(this.users.get(userId)?.values() ?? [])]
      .sort((a, b) => b.seenAt - a.seenAt)
      .map((b) => {
        const cmd = b.cmd && now - b.cmd.at <= CMD_TTL_MS ? b.cmd.action : null;
        return { ...b.state, online: now - b.seenAt < ONLINE_MS, ageSec: Math.round((now - b.seenAt) / 1000), pending: cmd, events: [...b.events].reverse(), points: b.points };
      });
  }

  command(userId: string, id: string, body: any) {
    const bot = this.users.get(userId)?.get(id);
    if (!bot) throw new NotFoundException('Không tìm thấy bot');
    if (!ACTIONS.includes(body?.action)) throw new BadRequestException('Lệnh không hợp lệ');
    if (Date.now() - bot.seenAt >= ONLINE_MS) throw new BadRequestException('Bot đang ngoại tuyến nên không nhận được lệnh. Hãy mở MT5.');
    if (!bot.state.demo) throw new BadRequestException('Bot chỉ chạy trên tài khoản demo');
    let config = bot.cmd?.config ?? bot.state.config;
    if (body.config !== undefined) {
      const c = parseConfig(body.config);
      if (!c) throw new BadRequestException('Cài đặt ngoài giới hạn cho phép');
      config = c;
    }
    // Đổi cài đặt không được nuốt mất lệnh Dừng/Chạy đang chờ EA nhận
    const action = body.action === 'CONFIG' && bot.cmd ? bot.cmd.action : body.action;
    this.lastCmdId = Math.max(Date.now(), this.lastCmdId + 1);
    bot.cmd = { id: this.lastCmdId, action, config, at: Date.now() };
    return { ok: 1 };
  }

  remove(userId: string, id: string) {
    this.users.get(userId)?.delete(id);
    return { ok: 1 };
  }
}
