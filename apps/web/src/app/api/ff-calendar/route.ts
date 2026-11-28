// Proxy lịch kinh tế Forex Factory (tuần này) cho backend.
// Lý do: server Render dùng IP chung nên hay bị Forex Factory trả 429. Route này chạy trên Vercel
// (IP khác) và được Next cache 30 phút → mỗi nửa giờ tối đa 1 lần gọi tới Forex Factory.
export const revalidate = 1800;

export async function GET() {
  try {
    const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
      headers: { 'User-Agent': 'Mozilla/5.0 AppDaoVang' },
      next: { revalidate: 1800 },
    });
    if (!res.ok) return Response.json({ error: `Forex Factory HTTP ${res.status}` }, { status: 502 });
    const data = await res.json();
    if (!Array.isArray(data)) return Response.json({ error: 'Dữ liệu lịch không hợp lệ' }, { status: 502 });
    return Response.json(data, { headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' } });
  } catch (e) {
    return Response.json({ error: String((e as Error)?.message ?? e) }, { status: 502 });
  }
}
