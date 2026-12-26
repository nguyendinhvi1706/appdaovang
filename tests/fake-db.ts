/** Database giả trong RAM, chỉ đủ những lệnh mà kho nến dùng. Trả về bản sao như database thật, nên sửa kết quả đọc không làm đổi dữ liệu. */
export function fakeDb() {
  const blocks = new Map<string, any>(), settings = new Map<string, string>(), events: any[] = [], st = { down: false, failWrites: 0, reads: 0, writes: 0 };
  let id = 0;
  const up = () => { if (st.down) throw new Error('mất kết nối'); };
  const write = () => { up(); if (st.failWrites && --st.failWrites === 0) { st.failWrites = -1; } if (st.failWrites < 0) throw new Error('mất kết nối giữa lúc ghi'); st.writes++; };
  const pick = (r: any, select?: any) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, k === 'data' ? new Uint8Array(r[k]) : r[k]])) : { ...r });
  const prisma: any = {
    candleBlock: {
      findMany: async ({ where, select }: any) => { up(); st.reads++; return [...blocks.values()].filter((r) => (!where.tf || r.tf === where.tf) && (!where.start || where.start.in.includes(r.start))).sort((a, b) => a.start - b.start).map((r) => pick(r, select)); },
      upsert: async ({ where: { symbol_tf_start: k }, create, update }: any) => { write(); const key = `${k.tf}:${k.start}`, old = blocks.get(key), next = old ? { ...old, ...update } : { ...create }; blocks.set(key, { ...next, data: Buffer.from(next.data) }); return next; },
    },
    appSetting: {
      findMany: async ({ where }: any) => { up(); return where.key.in.filter((k: string) => settings.has(k)).map((key: string) => ({ key, value: settings.get(key) })); },
      upsert: async ({ where, create }: any) => { write(); settings.set(where.key, create.value); },
    },
    healthEvent: {
      findMany: async ({ take }: any) => { up(); return [...events].sort((a, b) => +b.lastAt - +a.lastAt).slice(0, take).map((r) => ({ ...r })); },
      create: async ({ data }: any) => { write(); const now = new Date(Date.now()), r = { id: `e${++id}`, count: 1, firstAt: now, lastAt: now, resolvedAt: null, ...data }; events.push(r); return { ...r }; },
      update: async ({ where, data }: any) => { write(); return Object.assign(events.find((e) => e.id === where.id), data); },
      deleteMany: async () => { write(); },
    },
  };
  /** Toàn bộ nến trong database, để so hai lần nạp với nhau */
  const dump = () => [...blocks.values()].sort((a, b) => (a.tf + a.start < b.tf + b.start ? -1 : 1)).map((r) => `${r.tf}:${r.start}:${r.n}:${r.first}:${r.last}:${r.data.toString('base64')}`).join('\n');
  return { prisma, blocks, settings, events, st, dump };
}
