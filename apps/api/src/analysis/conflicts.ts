import type { MacroSnapshot } from '../market/macro.service';
import { PAST } from './measured';
import type { Conflict, ConflictCode, Finding, FindingId, Lean } from './types';

const word = (l: number) => (l > 0 ? 'tăng' : 'giảm');

/**
 * Những chỗ các nhận định ngược nhau. Phải nói ra, vì đó là lúc nhận định chung dễ đổi nhất.
 * small: chiều chung của EMA khung 4 giờ và 1 giờ. four: chiều của cú phá đỉnh đáy gần nhất trên khung 4 giờ.
 */
export function findConflicts(p: { findings: Finding[]; small: Lean; four: Lean; macro: MacroSnapshot | null; rsiDay: number; tight: boolean }): Conflict[] {
  const [trend, momentum, structure, macro] = (['trend', 'momentum', 'structure', 'macro'] as const).map((id) => p.findings.find((f) => f.id === id)!.lean), out: Conflict[] = [];
  const add = (code: ConflictCode, a: FindingId, b: FindingId, heavy: boolean, text: string) => out.push({ code, a, b, heavy, text, past: PAST[code] });
  if (trend && momentum === -trend) add('XU_HUONG_DA', 'trend', 'momentum', true, `Xu hướng lớn ${word(trend)} nhưng đà đang nghiêng ${word(momentum)}.`);
  if (trend && structure === -trend) add('XU_HUONG_CAU_TRUC', 'trend', 'structure', true, `Xu hướng lớn ${word(trend)} nhưng khung 4 giờ đã phá ${trend > 0 ? 'đáy' : 'đỉnh'} và đang ${word(structure)}.`);
  else if (trend && p.four === -trend) add('KHUNG_4_GIO', 'trend', 'structure', false, `Khung 4 giờ đã phá ${trend > 0 ? 'đáy' : 'đỉnh'} và đang ${word(p.four)}, còn xu hướng lớn và cấu trúc khung ngày vẫn ${word(trend)}.`);
  else if (trend && p.small === -trend) add('KHUNG_NHO', 'trend', 'structure', false, `Khung nhỏ đang ${word(p.small)} ngược khung ngày.`);
  if (trend && macro === -trend) add('XU_HUONG_VI_MO', 'trend', 'macro', false, `Giá đang ${word(trend)} trong khi lợi suất và đô la ${macro > 0 ? 'có lợi' : 'bất lợi'} cho vàng, tức là giá đang chạy vì lý do khác.`);
  const real = p.macro?.rates.real10?.change5dBp, dx = p.macro?.dxy, usd = dx?.fallback ? null : dx?.change5dPct;
  if (real != null && usd != null && Math.abs(real) >= 5 && Math.abs(usd) >= 0.3 && real * usd < 0) add('LOI_SUAT_DO_LA', 'macro', 'macro', true, `Lợi suất thực ${word(real)} mà đô la lại ${word(usd)}. Hai thước đo này ngược nhau thì bối cảnh vĩ mô khó đọc.`);
  if (trend > 0 && p.rsiDay >= 75) add('QUA_MUA', 'trend', 'momentum', false, `Xu hướng tăng nhưng RSI ngày đã lên ${p.rsiDay.toFixed(1)}, vùng quá mua.`);
  if (trend < 0 && p.rsiDay <= 25) add('QUA_BAN', 'trend', 'momentum', false, `Xu hướng giảm nhưng RSI ngày đã xuống ${p.rsiDay.toFixed(1)}, vùng quá bán.`);
  if (structure && p.tight) add('CO_HEP', 'structure', 'volatility', false, `Khung 4 giờ đang ${word(structure)} nhưng giá co hẹp, chưa có lực đi theo.`);
  return out;
}
