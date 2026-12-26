// Chạy mọi file *.test.ts. Bài nào in "FAIL -" hoặc thoát lỗi thì cả lượt hỏng.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url)), pkg = createRequire(import.meta.url).resolve('tsx/package.json');
let bad = 0;
for (const f of readdirSync(dir).filter((x) => x.endsWith('.test.ts')).sort()) {
  const r = spawnSync(process.execPath, [join(dirname(pkg), 'dist/cli.mjs'), '--tsconfig', join(dir, '../apps/api/tsconfig.json'), f], { cwd: dir, encoding: 'utf8', env: { ...process.env, TZ: 'UTC' } });
  const out = r.stdout + r.stderr, ok = (out.match(/^ok -/gm) ?? []).length, fail = out.match(/^FAIL -.*$/gm) ?? [];
  const broken = fail.length || r.status !== 0 || !ok;
  console.log(`${broken ? 'HỎNG' : 'đạt '} ${f}: ${ok} đạt, ${fail.length} hỏng`);
  if (broken) { bad++; console.log(fail.join('\n') || out.slice(-1500)); }
}
process.exit(bad ? 1 : 0);
