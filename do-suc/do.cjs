// đo máy chủ thật (Prisma bản gốc) khi bị ép còn 512 MB và 0,1 CPU như Render: nạp 14 năm rồi backtest toàn bộ kho
const http = require('http'), fs = require('fs'), B = 'http://localhost:3999/api', h = { 'Content-Type': 'application/json' };
const call = (m, p, b) => new Promise((ok, no) => { const t = Date.now(), r = http.request(B + p, { method: m, headers: h, agent: false, timeout: 60000 }, (r) => { let s = ''; r.on('data', (c) => (s += c)).on('end', () => { try { ok([Date.now() - t, r.statusCode, s ? JSON.parse(s) : null]); } catch (e) { no(e); } }); }).on('error', no).on('timeout', function () { this.destroy(new Error('quá 60 giây')); }); if (b) r.write(JSON.stringify(b)); r.end(); });
const q = (a, p) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] || 0, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const cg = process.argv[2], peak = () => { try { return Math.round(+fs.readFileSync(`${cg}/memory.peak`, 'utf8') / 1048576); } catch { return '?'; } }, anon = () => { try { return Math.round(+/^anon (\d+)/m.exec(fs.readFileSync(`${cg}/memory.stat`, 'utf8'))[1] / 1048576); } catch { return '?'; } };
const kills = () => { try { return /oom_kill (\d+)/.exec(fs.readFileSync(`${cg}/memory.events`, 'utf8'))[1]; } catch { return '?'; } };
(async () => {
  let t0 = Date.now(), up;
  for (;;) { try { up = (await call('GET', '/health'))[2]; break; } catch { if (Date.now() - t0 > 300000) throw new Error('máy chủ không lên'); await wait(1000); } }
  console.log(`máy chủ lên sau ${((Date.now() - t0) / 1000).toFixed(0)} giây`, JSON.stringify(up.ramMB));
  const reg = (await call('POST', '/auth/register', { email: 'do@suc.test', password: 'Mat-khau-de-do-123', name: 'Do' }))[2]; h.Authorization = `Bearer ${reg.accessToken}`;
  t0 = Date.now(); let D = [], last = '', bad = 0;
  for (;;) {
    try { const [x, s] = await call('GET', '/daily'); D.push(x); if (s !== 200) bad++; } catch { bad++; }
    let k; try { k = (await call('GET', '/health'))[2]; } catch (e) { console.log('health lỗi', e.message, 'oom', kills()); bad++; await wait(2000); continue; }
    const s = k.data.kho.replace(/ \d+%/, ''); if (s !== last) { console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s} RAM ${JSON.stringify(k.ramMB)}`); last = s; }
    if (s === 'XONG' || Date.now() - t0 > 1500000) break; await wait(1000);
  }
  console.log(`NẠP: ${((Date.now() - t0) / 1000).toFixed(0)} giây, Hôm nay giữa ${q(D, .5)} 95% ${q(D, .95)} lâu nhất ${Math.max(...D)} ms, lỗi ${bad}, cgroup đỉnh ${peak()} anon ${anon()} MB, oom ${kills()}`);
  for (const j of ['ema_cross:15m:20000', 'ema_cross:15m:500000', 'ema_cross:5m:500000', 'cyclical_extreme:5m:500000', 'smc_bos:5m:500000', 'live_sk:15m:500000']) {
    const [strategy, interval, maxBars] = j.split(':'); t0 = Date.now(); D = []; bad = 0;
    let s = (await call('POST', '/backtest/jobs', { symbol: 'XAUUSD', strategy, interval, maxBars: +maxBars }))[2];
    while (['TAI', 'CHO', 'TINH'].includes(s.state)) { await wait(1500); try { D.push((await call('GET', '/daily'))[0]); s = (await call('GET', `/backtest/jobs/${s.id}`))[2]; } catch (e) { bad++; if (bad > 20) break; } }
    const k = (await call('GET', '/health'))[2];
    console.log(`${j} ${s.state} ${s.error ?? ''} ${s.result ? `${s.result.candleCount} nến ${s.result.stats.totalTrades} lệnh ${s.result.stats.expectancyR}R` : ''} | ${((Date.now() - t0) / 1000).toFixed(0)} giây | RAM ${JSON.stringify(k.ramMB)} cgroup đỉnh ${peak()} anon ${anon()} | Hôm nay giữa ${q(D, .5)} lâu nhất ${Math.max(...D)} ms | lỗi ${bad} | oom ${kills()} | chạy được ${k.upMinutes} phút`);
  }
})().catch((e) => { console.log('HỎNG', e.message, 'oom', kills()); process.exit(1); });
