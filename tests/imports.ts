import { existsSync, readFileSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

/** Đi theo từng dòng import để biết một module chạm được tới những file nào. Dùng để canh ranh giới: phần phân tích không được có đường tới lệnh. */
const root = resolve(__dirname, '../apps/api/src');
export const codeOf = (f: string) => readFileSync(join(root, f), 'utf8');
/** Bot, tài khoản MT5, sổ lệnh, Telegram. us-open.ts chỉ có hàm thuần nên được phép. */
export const TRADING = /^(mt5-|telegram\/|journal\/|daily\/(?!us-open\.ts)|ai\/ai\.)/;
export function reach(files: string[]): string[] {
  const seen = new Set<string>(), walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of readFileSync(file, 'utf8').matchAll(/^(?:import|export)\s+(?!type\b)[^;'"]*?from\s+'(\.[^']+)'|require\(['"](\.[^'"]+)['"]\)|import\(['"](\.[^'"]+)['"]\)/gm)) {
      const base = join(dirname(file), m[1] ?? m[2] ?? m[3]), hit = [`${base}.ts`, join(base, 'index.ts')].find(existsSync);
      if (hit) walk(hit); else throw new Error(`không tìm thấy ${base}`);
    }
  };
  for (const f of files) walk(join(root, f));
  return [...seen].map((f) => relative(root, f));
}
