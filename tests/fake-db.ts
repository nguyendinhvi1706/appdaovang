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
      findUnique: async ({ where }: any) => { up(); st.reads++; return settings.has(where.key) ? { key: where.key, value: settings.get(where.key) } : null; },
      findMany: async ({ where }: any) => { up(); return where.key.in.filter((k: string) => settings.has(k)).map((key: string) => ({ key, value: settings.get(key) })); },
      upsert: async ({ where, create }: any) => { write(); settings.set(where.key, create.value); },
    },
    healthEvent: {
      findMany: async ({ take, where }: any) => { up(); st.reads++; return events.filter((e) => !where || e.resolvedAt === where.resolvedAt).sort((a, b) => +b.lastAt - +a.lastAt).slice(0, take).map((r) => ({ ...r })); },
      create: async ({ data }: any) => { write(); const now = new Date(Date.now()), r = { id: `e${++id}`, count: 1, firstAt: now, lastAt: now, resolvedAt: null, ...data }; events.push(r); return { ...r }; },
      update: async ({ where, data }: any) => { write(); return Object.assign(events.find((e) => e.id === where.id), data); },
      deleteMany: async () => { write(); },
    },
  };
  // Sổ của các agent
  const runs: any[] = [], steps: any[] = [], newest = (l: any[]) => [...l].sort((a, b) => +b.startedAt - +a.startedAt), full = (r: any, include?: any) => (r ? { ...r, ...(include?.steps ? { steps: steps.filter((s) => s.runId === r.id).sort((a, b) => a.n - b.n).map((s) => ({ ...s })) } : {}) } : null);
  prisma.agentRun = {
    findMany: async ({ take }: any) => { up(); st.reads++; return newest(runs).slice(0, take).map((r) => ({ ...r })); },
    findFirst: async ({ where, include }: any) => { up(); st.reads++; return full(newest(runs).find((r) => r.status === where.status), include); },
    findUnique: async ({ where, include }: any) => { up(); st.reads++; return full(runs.find((r) => r.id === where.id), include); },
    create: async ({ data }: any) => {
      write();
      if (data.slot && runs.some((r) => r.slot === data.slot)) throw Object.assign(new Error('trùng mốc'), { code: 'P2002' });
      const r = { id: `r${++id}`, slot: null, asOf: null, verdict: null, lean: null, level: null, price: null, text: null, error: null, ms: null, endedAt: null, ...data, slot: data.slot ?? null };
      runs.push(r);
      return { ...r };
    },
    update: async ({ where, data }: any) => { write(); return { ...Object.assign(runs.find((r) => r.id === where.id), data) }; },
    deleteMany: async ({ where }: any) => { write(); for (let i = runs.length - 1; i >= 0; i--) if (runs[i].startedAt < where.startedAt.lt) runs.splice(i, 1); },
  };
  prisma.agentStep = {
    create: async ({ data }: any) => { write(); const s = JSON.parse(JSON.stringify(data)); steps.push({ input: null, output: null, ...s, startedAt: new Date(data.startedAt) }); return s; },
    aggregate: async ({ where }: any) => { up(); st.reads++; return { _sum: { calls: steps.filter((s) => s.startedAt >= where.startedAt.gte).reduce((a, s) => a + (s.calls ?? 0), 0) || null } }; },
  };
  // Báo cáo và phiên bản
  const reports: any[] = [], versions: any[] = [], withVersion = (r: any) => (r ? { ...r, version: versions.find((v) => v.id === r.versionId) } : null);
  prisma.modelVersion = { upsert: async ({ where: { name_version_model_hash: k }, create }: any) => { write(); let v = versions.find((x) => ['name', 'version', 'model', 'hash'].every((f) => x[f] === k[f])); if (!v) versions.push((v = { id: `v${++id}`, ...create })); return { ...v }; } };
  prisma.analysisReport = {
    findMany: async ({ take, select }: any) => { up(); st.reads++; return [...reports].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, take).map(withVersion).map((r) => (select ? Object.fromEntries(Object.keys(select).map((k) => [k, r[k] ?? null])) : r)); },
    update: async ({ where, data }: any) => { write(); return Object.assign(reports.find((r) => r.id === where.id), data); },
    findUnique: async ({ where }: any) => { up(); st.reads++; return withVersion(reports.find((r) => r.id === where.id)); },
    create: async ({ data }: any) => { write(); if (reports.some((r) => r.id === data.id || r.runId === data.runId)) throw Object.assign(new Error('trùng báo cáo'), { code: 'P2002' }); reports.push({ ...data, body: JSON.parse(JSON.stringify(data.body)) }); return data; },
  };
  const users: { id: string; telegramChatId: string | null }[] = [];
  prisma.user = { findMany: async () => { up(); st.reads++; return users.filter((u) => u.telegramChatId).map((u) => ({ ...u })); }, findUnique: async ({ where }: any) => { up(); st.reads++; return users.find((u) => u.id === where.id) ?? null; } };
  // Sổ điểm của các mô hình
  const evals: any[] = [], copy = (x: any) => JSON.parse(JSON.stringify(x)), column = (r: any, select: any) => Object.fromEntries(Object.keys(select).map((k) => [k, k === 'version' ? { ...versions.find((v) => v.id === r.versionId) } : r[k] instanceof Date ? r[k] : copy(r[k])]));
  prisma.evalRun = {
    findMany: async ({ where, select }: any) => { up(); st.reads++; return evals.filter((r) => !where || where.id.in.includes(r.id)).sort((a, b) => +a.lastAt - +b.lastAt).map((r) => column(r, select)); },
    upsert: async ({ where: { versionId_dataHash_print: k }, create, update, select }: any) => {
      write();
      let r = evals.find((x) => ['versionId', 'dataHash', 'print'].every((f) => x[f] === k[f]));
      if (r) Object.assign(r, { ...update, times: r.times + update.times.increment });
      else { const now = new Date(Date.now()); evals.push((r = { id: `m${++id}`, times: 1, createdAt: now, lastAt: now, ...create, body: copy(create.body), rows: copy(create.rows) })); }
      return column(r, select);
    },
  };
  /** Toàn bộ nến trong database, để so hai lần nạp với nhau */
  const dump = () => [...blocks.values()].sort((a, b) => (a.tf + a.start < b.tf + b.start ? -1 : 1)).map((r) => `${r.tf}:${r.start}:${r.n}:${r.first}:${r.last}:${r.data.toString('base64')}`).join('\n');
  return { prisma, blocks, settings, events, users, runs, steps, reports, versions, evals, st, dump };
}
