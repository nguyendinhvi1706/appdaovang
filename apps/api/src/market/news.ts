import { Logger } from '@nestjs/common';
import { XMLParser } from 'fast-xml-parser';

const log = new Logger('Nguồn tin');

/** Đọc tin từ nhiều nguồn RSS. Một nguồn chặn hay sập thì các nguồn còn lại vẫn có tin. */
export type NewsItem = { title: string; link: string; pubDate: string; description: string; source: string };
type Source = { name: string; url: string; /** số tin tối đa lấy từ nguồn này */ max: number };

export const NEWS_SOURCES: Source[] = [
  { name: 'Vietstock', url: 'https://vietstock.vn/759/hang-hoa/vang-va-kim-loai-quy.rss', max: 15 },
  { name: 'FXStreet', url: 'https://www.fxstreet.com/rss/news', max: 20 },
  { name: 'investingLive', url: 'https://investinglive.com/feed/news', max: 15 },
  { name: 'ActionForex', url: 'https://www.actionforex.com/feed/', max: 8 },
  { name: 'Fed', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml', max: 5 },
];

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…' };
const chr = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = (s: string) => s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (all, hex, dec, name) => (hex ? chr(parseInt(hex, 16)) : dec ? chr(+dec) : NAMED[name.toLowerCase()] ?? all));
const strip = (s: string) => s.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?[a-z!][^>]*>/gi, ' ');

/** Bỏ thẻ HTML, giải mã ký tự, cắt ở ranh giới từ */
export function plain(v: unknown, max: number): string {
  const raw = v == null ? '' : typeof v === 'object' ? String((v as any)['#text'] ?? '') : String(v);
  const s = strip(decode(strip(raw))).replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max), i = cut.lastIndexOf(' ');
  return `${(i > max * 0.6 ? cut.slice(0, i) : cut).replace(/[\s,.;:]+$/, '')}…`;
}

export function parseFeed(xml: string, src: Source, now = Date.now()): NewsItem[] {
  const items = new XMLParser({ parseTagValue: false }).parse(xml)?.rss?.channel?.item ?? [];
  const out: NewsItem[] = [];
  for (const i of Array.isArray(items) ? items : [items]) {
    const title = plain(i?.title, 200), link = plain(i?.link, 1000), t = Date.parse(plain(i?.pubDate, 60));
    if (!title || !/^https?:\/\//.test(link) || !Number.isFinite(t) || t > now + 3600_000) continue;
    const description = plain(i?.description, 220);
    out.push({ title, link, pubDate: new Date(t).toISOString(), description: description === title ? '' : description, source: src.name });
  }
  return out.sort((a, b) => b.pubDate.localeCompare(a.pubDate)).slice(0, src.max);
}

/** Gộp các nguồn, mới nhất trước, bỏ tin trùng tiêu đề */
export function mergeNews(lists: NewsItem[][], max = 40): NewsItem[] {
  const seen = new Set<string>(), out: NewsItem[] = [];
  for (const n of lists.flat().sort((a, b) => b.pubDate.localeCompare(a.pubDate))) {
    const k = n.title.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k); out.push(n);
  }
  return out.slice(0, max);
}

/** Giữ bản tốt gần nhất của từng nguồn, để nguồn lỗi tạm thời không làm mất tin đã có */
export class NewsReader {
  private last = new Map<string, NewsItem[]>();
  /** Lần đọc gần nhất: số tin lấy được, hoặc lý do lỗi */
  status: Record<string, number | string> = {};

  async read(): Promise<NewsItem[]> {
    await Promise.all(NEWS_SOURCES.map(async (s) => {
      try {
        const res = await fetch(s.url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AppDaoVang/1.0; RSS)', Accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(12_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const items = parseFeed(await res.text(), s);
        if (!items.length) throw new Error('không có tin nào');
        this.last.set(s.name, items);
        this.status[s.name] = items.length;
      } catch (e: any) {
        this.status[s.name] = String(e?.name === 'TimeoutError' ? 'quá 12 giây' : e?.cause?.code ?? e?.message ?? e).slice(0, 80);
        log.warn(`${s.name}: ${this.status[s.name]}`);
      }
    }));
    const all = mergeNews([...this.last.values()]);
    if (!all.length) throw new Error('Mọi nguồn tin đều lỗi');
    return all;
  }
}
