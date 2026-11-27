'use client';
import { Fragment, ReactNode } from 'react';

/**
 * Bộ hiển thị Markdown tối giản cho câu trả lời AI: tiêu đề, **đậm**, *nghiêng*, `code`, danh sách,
 * bảng, trích dẫn, đường kẻ. Không dùng dangerouslySetInnerHTML — mọi chữ đều đi qua React nên
 * không thể chèn HTML/script từ nội dung AI.
 */

function inline(text: string, key = 0): ReactNode[] {
  // bỏ LaTeX nếu AI lỡ dùng: \( \) \[ \] \text{..} \times
  const t = text
    .replace(/\\[()[\]]/g, '')
    .replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\times/g, '×');
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(t))) {
    if (m.index > last) out.push(t.slice(last, m.index));
    const s = m[0];
    const k = `${key}-${i++}`;
    if (s.startsWith('**') || s.startsWith('__')) out.push(<strong key={k} className="text-white font-semibold">{s.slice(2, -2)}</strong>);
    else if (s.startsWith('`')) out.push(<code key={k} className="px-1 rounded bg-surface text-accent text-[0.85em]">{s.slice(1, -1)}</code>);
    else out.push(<em key={k}>{s.slice(1, -1)}</em>);
    last = m.index + s.length;
  }
  if (last < t.length) out.push(t.slice(last));
  return out;
}

const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

export default function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed || /^\$\$$/.test(trimmed)) { i++; continue; }

    // Bảng
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(cells(lines[i])); i++; }
      blocks.push(
        <div key={k++} className="overflow-x-auto -mx-1 my-2">
          <table className="w-full text-[13px] border-collapse">
            <thead>
              <tr>{head.map((h, j) => <th key={j} className="text-left font-semibold text-gray-300 border-b border-border px-2 py-1.5 whitespace-nowrap">{inline(h, j)}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="border-b border-border/50">
                  {r.map((c, j) => <td key={j} className={`px-2 py-1.5 ${/^[-+±≈~]?\s?\d/.test(c) ? 'tabular-nums whitespace-nowrap' : ''}`}>{inline(c, j)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Tiêu đề
    const h = trimmed.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const lvl = h[1].length;
      blocks.push(
        <div key={k++} className={lvl <= 2 ? 'text-base font-bold text-white mt-3 mb-1' : 'text-[15px] font-semibold text-accent mt-3 mb-1'}>
          {inline(h[2].replace(/\*\*/g, ''))}
        </div>,
      );
      i++;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { blocks.push(<hr key={k++} className="border-border my-3" />); i++; continue; }

    if (trimmed.startsWith('>')) {
      const q: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) { q.push(lines[i].trim().replace(/^>\s?/, '')); i++; }
      blocks.push(<div key={k++} className="border-l-2 border-accent/60 pl-3 my-2 text-gray-300">{q.map((x, j) => <p key={j}>{inline(x, j)}</p>)}</div>);
      continue;
    }

    // Danh sách
    if (/^([-*+•]|\d+[.)])\s+/.test(trimmed)) {
      const ordered = /^\d/.test(trimmed);
      const items: { text: string; depth: number }[] = [];
      while (i < lines.length && /^\s*([-*+•]|\d+[.)])\s+/.test(lines[i])) {
        const depth = Math.min(2, Math.floor((lines[i].match(/^\s*/)?.[0].length ?? 0) / 2));
        items.push({ text: lines[i].trim().replace(/^([-*+•]|\d+[.)])\s+/, ''), depth });
        i++;
      }
      const Tag = ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={k++} className={`${ordered ? 'list-decimal' : 'list-disc'} pl-5 my-1.5 space-y-1 marker:text-gray-500`}>
          {items.map((it, j) => <li key={j} style={{ marginLeft: it.depth * 14 }}>{inline(it.text, j)}</li>)}
        </Tag>,
      );
      continue;
    }

    // Đoạn văn (gộp các dòng liền nhau)
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|>|([-*+•]|\d+[.)])\s)/.test(lines[i].trim()) && !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push(<p key={k++} className="my-1.5">{para.map((p, j) => <Fragment key={j}>{j > 0 && <br />}{inline(p, j)}</Fragment>)}</p>);
  }

  return <div className="text-sm leading-relaxed break-words">{blocks}</div>;
}
