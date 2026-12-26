import { mergeNews, NEWS_SOURCES, NewsReader, parseFeed, plain } from '../apps/api/src/market/news';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const S = { name: 'X', url: '', max: 20 }, NOW = Date.parse('2026-12-26T08:00:00Z');
const feed = (items: string) => `<?xml version="1.0" encoding="utf-8"?><rss version="2.0" xmlns:dc="d"><channel><title>A &amp; B</title><link>https://a</link>${items}</channel></rss>`;

// Đúng kiểu từng nguồn đang phát
const viet = parseFeed(feed(`<item><guid isPermaLink="true">http://vietstock.vn/1.htm</guid><link>http://vietstock.vn/1.htm</link><title>Giá vàng cuối tuần</title><description>&lt;img alt='' width='120' src='https://image.vietstock.vn/1.jpg'/&gt;Giá vàng trong nước sáng 26/12</description><pubDate>Sat, 26 Dec 2026 10:46:53 +0700</pubDate></item>`), S, NOW);
ok(viet.length === 1 && viet[0].description === 'Giá vàng trong nước sáng 26/12' && viet[0].pubDate === '2026-12-26T03:46:53.000Z', 'Vietstock: bỏ thẻ ảnh, đúng giờ');
const fx = parseFeed(feed(`<item><title><![CDATA[S&P 500 &amp; Gold &#39;up&#39;]]></title><link>https://f/1</link><pubDate>Thu, 24 Dec 2026 16:07:51 GMT</pubDate><description><![CDATA[Gold &nbsp;rose]]></description></item>`), S, NOW);
ok(fx[0].title === `S&P 500 & Gold 'up'` && fx[0].description === 'Gold rose', 'FXStreet: giải mã ký tự trong CDATA');
const live = parseFeed(feed(`<item><title>A</title><dc:creator>x</dc:creator><guid isPermaLink="true">https://i/1</guid><link>https://i/1</link><pubDate>Thu, 24 Dec 2026 17:58:00 GMT</pubDate><description><![CDATA[<p>One</p><ul><li>two</li></ul><script>alert(1)</script>]]></description></item>`), S, NOW);
ok(live[0].description === 'One two', 'investingLive: bỏ HTML và script');
const fed = parseFeed(feed(`<item><title>Federal Reserve issues FOMC statement</title><link><![CDATA[https://f.gov/a.htm]]></link><description><![CDATA[Federal Reserve issues FOMC statement]]></description><pubDate><![CDATA[Wed, 9 Dec 2026 19:00:00 GMT]]></pubDate></item>`), S, NOW);
ok(fed[0].link === 'https://f.gov/a.htm' && fed[0].description === '', 'Fed: mô tả trùng tiêu đề thì bỏ');

ok(parseFeed(feed(`<item><title>x</title><link>javascript:alert(1)</link><pubDate>Thu, 24 Dec 2026 17:58:00 GMT</pubDate></item><item><title>y</title><link>https://y</link><pubDate>hôm qua</pubDate></item>`), S, NOW).length === 0, 'loại đường dẫn lạ và ngày hỏng');
ok(parseFeed(feed(''), S, NOW).length === 0 && parseFeed('<html><body>Just a moment...</body></html>', S, NOW).length === 0, 'trang chặn hoặc feed rỗng: không có tin, không sập');
ok(plain('một hai ba bốn', 11) === 'một hai ba…' && plain(null, 9) === '' && plain(2026, 9) === '2026', 'cắt ở ranh giới từ');
const m = mergeNews([viet, fx, live, fed, [{ ...fx[0], link: 'https://z' }]]);
ok(m.length === 4 && m[0] === viet[0] && m[3] === fed[0], 'gộp mới nhất trước, bỏ tin trùng');

// Nguồn hỏng
(async () => {
  const real = global.fetch, xml = (t: string) => feed(`<item><title>${t}</title><link>https://a/${t}</link><pubDate>Thu, 24 Dec 2026 17:58:00 GMT</pubDate></item>`);
  let down: string[] = ['fxstreet'];
  global.fetch = (async (u: any) => {
    const s = NEWS_SOURCES.find((x) => x.url === String(u))!;
    if (down.includes('all')) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNRESET' } });
    return down.some((d) => String(u).includes(d)) ? new Response('chặn', { status: 403 }) : new Response(xml(s.name));
  }) as any;
  console.warn = () => {};
  const r = new NewsReader(), a = await r.read();
  ok(a.length === NEWS_SOURCES.length - 1 && r.status.FXStreet === 'HTTP 403' && r.status.Vietstock === 1, 'một nguồn chặn thì các nguồn khác vẫn có tin');
  down = ['all'];
  ok((await r.read()).length === a.length && r.status.Fed === 'ECONNRESET', 'mất mạng tạm thời: vẫn giữ tin đã đọc');
  ok(await new NewsReader().read().then(() => false, () => true), 'chưa có tin nào mà mọi nguồn lỗi thì báo lỗi');
  global.fetch = real;
})();
