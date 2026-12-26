import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { API } from './env';

/** Những đường dẫn cố ý mở cho người chưa đăng nhập. Thêm đường dẫn mới mà quên khoá thì bài này hỏng. */
const PUBLIC = ['GET /health', 'GET /auth/open', 'POST /auth/register', 'POST /auth/login', 'GET /market/gold'];

const src = join(__dirname, '../../apps/api/src');
const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
const routes = files.flatMap((f) => readFileSync(join(src, f), 'utf8').split(/(?=@Controller\()/).slice(1).flatMap((part) => {
  const base = part.match(/^@Controller\((?:'([^']*)')?/)?.[1] ?? '';
  return [...part.matchAll(/@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g)].map((m) => `${m[1].toUpperCase()} /${[base, m[2]].filter(Boolean).join('/')}`);
}));

test('chưa đăng nhập thì chỉ gọi được những đường dẫn công khai', async ({ playwright }) => {
  expect(routes.length).toBeGreaterThan(70);
  const guest = await playwright.request.newContext({ storageState: { cookies: [], origins: [] } });
  const open: string[] = [];
  for (const r of routes) {
    const [method, path] = r.split(' ');
    const res = await guest.fetch(`${API}/api${path.replace(/:\w+/g, 'x1')}`, { method, ...(method === 'GET' ? {} : { data: {} }) });
    if (res.status() !== 401) open.push(r);
  }
  expect(open.sort()).toEqual([...PUBLIC].sort());
});

test('khoá sai, phiên giả đều bị chặn', async ({ request }) => {
  const forged = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJ1IiwiZW1haWwiOiJhIn0.';
  expect((await request.get(`${API}/api/daily`, { headers: { Authorization: `Bearer ${forged}` } })).status()).toBe(401);
  expect((await request.post(`${API}/api/mt5-live/push`, { data: { key: 'sai', login: '1' } })).status()).toBe(401);
  expect((await request.get(`${API}/api/cron/scan?token=sai`)).status()).toBe(401);
});
