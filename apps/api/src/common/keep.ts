import { PrismaService } from '../prisma/prisma.service';

/** Dữ liệu không đọc được thì cất nguyên một bản trước khi ghi đè, để còn cứu lại được */
export async function keepBroken(prisma: PrismaService, key: string, value: string) {
  const k = `${key}:hong`;
  await prisma.appSetting.upsert({ where: { key: k }, create: { key: k, value }, update: { value } });
}

/** null nếu chuỗi hỏng hoặc sai dạng */
export function parseJson<T>(text: string | undefined, valid: (x: any) => boolean): T | null {
  if (text == null) return null;
  try { const v = JSON.parse(text); return v && valid(v) ? v : null; } catch { return null; }
}
