import { AiMeter, durationMs, vnDate } from '../apps/api/src/ai/usage';
import { llmChat, meter } from '../apps/api/src/ai/llm';
const ok = (c: boolean, m: string) => { console.log(c ? 'ok -' : 'FAIL -', m); if (!c) process.exitCode = 1; };
const heads = (limit: any, left: any) => ({ get: (k: string) => (k.endsWith('limit-requests') ? limit : k.endsWith('remaining-requests') ? left : null) });

const T = Date.UTC(2026, 11, 26, 16, 59); // 23:59 ngày 26 giờ Việt Nam
ok(vnDate(T) === '2026-12-26' && vnDate(T + 60_000) === '2026-12-27', 'ngày tính theo giờ Việt Nam');

const m = new AiMeter();
let changed = 0; m.onChange = () => changed++;
m.add('chat', { status: 200, usage: { prompt_tokens: 2900, completion_tokens: 400 }, headers: heads('100', '97') }, T);
m.add('setup', { status: 200, usage: { prompt_tokens: 500, completion_tokens: 80 } }, T);
m.add('chat', { status: 429 }, T);
m.add('chat', { status: 0 }, T);
const d = m.today(T);
ok(d.calls === 4 && d.limited === 1 && d.failed === 1 && d.tokensIn === 3400 && d.tokensOut === 480 && d.by.chat === 3 && d.by.setup === 1 && changed === 4, 'đếm đúng lượt, token, lỗi và loại việc');
ok(m.quota?.left === 97 && m.quota.limit === 100, 'giữ số lượt còn lại nhà cung cấp báo, thiếu thì không xoá số cũ');
m.add('chat', { status: 200, headers: heads('lạ', '') }, T);
ok(m.quota?.left === 97, 'số báo hỏng thì bỏ qua');
ok(m.today(T + 60_000).calls === 0, 'sang ngày mới thì đếm lại từ đầu');
ok([['7.66s', 7660], ['2m59.5s', 179_500], ['1h2m3s', 3_723_000], ['120ms', 120], ['1m', 60_000], ['', null], ['sai', null]].every(([x, y]) => durationMs(x as string) === y), 'đọc đúng thời gian nhà cung cấp bảo phải đợi');

const n = new AiMeter();
n.add('chat', { status: 200, usage: { prompt_tokens: 10, completion_tokens: 1 } }, T);
n.restore([{ d: '2026-12-26', calls: 5, failed: 0, limited: 0, tokensIn: 100, tokensOut: 20, by: { chat: 5 } }, { d: '2026-12-20', calls: 2, by: {} }, { d: 'rác', calls: 9 }, null]);
ok(n.today(T).calls === 6 && n.today(T).tokensIn === 110 && n.today(T).by.chat === 6 && n.days.length === 2, 'khởi động lại thì cộng tiếp số đã lưu, bỏ qua dữ liệu rác');
for (let i = 0; i < 60; i++) n.add('chat', { status: 200 }, T + i * 86400_000);
ok(n.days.length === 40, 'chỉ giữ 40 ngày gần nhất');

(async () => {
  process.env.AI_BASE_URL = 'http://ai.test/v1'; process.env.AI_API_KEY = 'k'; process.env.AI_MODEL = 'cu';
  const calls: string[] = [];
  (globalThis as any).fetch = async (url: string, o: any) => {
    if (url.endsWith('/models')) return new Response(JSON.stringify({ data: [{ id: 'openai/gpt-oss-120b' }] }));
    const { model } = JSON.parse(o.body); calls.push(model);
    if (model === 'cu') return new Response(JSON.stringify({ error: { code: 'model_decommissioned' } }), { status: 400 });
    return new Response(JSON.stringify({ choices: [{ message: { content: 'xin chào' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }), { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '42' } });
  };
  const r = await llmChat('journal', [{ role: 'user', content: 'a' }]);
  const t = meter.today();
  ok(r.content === 'xin chào' && calls.join() === 'cu,openai/gpt-oss-120b', 'model bị gỡ thì vẫn tự đổi sang model khác');
  ok(t.calls === 2 && t.failed === 1 && t.tokensIn === 7 && t.tokensOut === 3 && t.by.journal === 2 && meter.quota?.left === 42, 'lần gọi hỏng cũng được đếm');
})();
