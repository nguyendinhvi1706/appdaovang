/** AI giả biết nghe lời: chỉ nhìn thấy đúng những gì AI thật được đưa, rồi viết ra một bài hợp lệ. Dùng cho bài kiểm tra tính toán lẫn trình duyệt. */
type Msg = { role: string; content: string };

/** Viết báo cáo từ tài liệu số liệu. style đổi cách diễn đạt để không phải lúc nào cũng một bài. */
export function goodReport(facts: string, style = 0): string {
  const line = (head: string) => facts.match(new RegExp(`^${head}[^\\n]*$`, 'm'))?.[0] ?? '', lean = (head: string) => (/, nghiêng tăng:/.test(line(head)) ? 1 : /, nghiêng giảm:/.test(line(head)) ? -1 : 0);
  const say = (l: number, up: string, down: string, flat: string) => (l > 0 ? up : l < 0 ? down : flat), [, text, sure] = facts.match(/^KẾT LUẬN CỦA APP: (.+?)\. Mức chắc chắn (thấp|vừa|cao)/m)!;
  const trend = lean('XU HƯỚNG'), move = lean('ĐỘNG LƯỢNG'), macro = lean('VĨ MÔ'), has = (code: string) => facts.includes(`{${code}}`), real = facts.match(/\{real10\}, (tăng|giảm) \{real10Bp\}/)?.[1];
  return [[
    `TÓM TẮT: ${text}, mức chắc chắn ${sure}. Giá lúc phân tích là {price}.`,
    `GIÁ: ${say(trend, 'Xu hướng lớn đang tăng.', 'Xu hướng lớn đang giảm.', 'Xu hướng lớn chưa rõ chiều.')} ${say(move, 'Đà cũng nghiêng tăng.', 'Đà cũng nghiêng giảm.', 'Đà thì chưa nghiêng về bên nào.')} RSI ngày {rsiD1} cho biết bên nào đang mạnh hơn.`,
    `BỐI CẢNH: ${say(macro, 'Vĩ mô đang thuận cho vàng.', 'Vĩ mô đang bất lợi cho vàng.', 'Vĩ mô chưa đẩy vàng về phía nào.')}${real ? ` Lợi suất thực 10 năm ${real} {real10Bp} sau 5 phiên.` : ''}`,
  ], [
    `**TÓM TẮT:** Vàng đang ở {price}. ${text}.`,
    `**GIÁ:** Trên khung ngày, giá đang nằm ${facts.match(/Khung ngày: giá nằm (trên|dưới) các đường trung bình/)?.[1] ? `${facts.match(/Khung ngày: giá nằm (trên|dưới) các/)![1]} các đường trung bình` : 'giữa hai đường trung bình'}. ${say(trend, 'Bức tranh lớn vẫn đi lên.', 'Bức tranh lớn vẫn đi xuống.', 'Bức tranh lớn chưa ngã ngũ.')}${has('atrD1') ? ' Biên độ mỗi ngày khoảng {atrD1}.' : ''}`,
    `**BỐI CẢNH:** ${say(macro, 'Phần vĩ mô có lợi cho vàng.', 'Phần vĩ mô gây áp lực lên vàng.', 'Phần vĩ mô chưa rõ.')} Mức chắc chắn của app là ${sure}.`,
  ]][style % 2].join('\n');
}
/** Tóm tắt tin: chép lại phần tiếng Việt của tiêu đề, bỏ tên nguồn */
export const goodNews = (list: string) => [...list.matchAll(/^(\d+)\. \([^)]*\) ([^\n]+)$/gm)].slice(0, 3).map(([, n, t]) => `[${n}] ${t.split('. ')[0].replace(/^[^:]{2,20}: /, '').replace(/^./, (c) => c.toUpperCase())}.`).join('\n') || 'KHÔNG CÓ';
export const goodAnswer = (messages: Msg[], style = 0) => { const ask = messages.find((m) => m.role === 'user')!.content; return /^Danh sách tin/.test(ask) ? goodNews(ask) : goodReport(ask, style); };
