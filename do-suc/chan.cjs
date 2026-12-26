// chỉ cho máy chủ gọi ra GitHub, mọi trang khác coi như không trả lời
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => { const h = new URL(String(u?.url ?? u)).hostname; return ['raw.githubusercontent.com', 'localhost'].includes(h) ? real(u, o) : new Response('{}', { status: 503 }); };
