/** Tên tiếng Việt của các tin trong lịch Forex Factory. Tin lạ thì giữ nguyên tên gốc. */
const NAMES: [RegExp, string][] = [
  [/^Non-Farm Employment Change/i, 'Việc làm phi nông nghiệp (NFP)'], [/^ADP Non-Farm/i, 'Việc làm tư nhân ADP'], [/^ADP Weekly/i, 'Việc làm tư nhân ADP theo tuần'], [/^Unemployment Rate/i, 'Tỷ lệ thất nghiệp'], [/^Unemployment Claims/i, 'Đơn xin trợ cấp thất nghiệp'],
  [/^Average Hourly Earnings/i, 'Thu nhập bình quân mỗi giờ'], [/^JOLTS/i, 'Số việc làm đang tuyển (JOLTS)'], [/^Employment Cost Index/i, 'Chi phí lao động'],
  [/^Core CPI/i, 'Lạm phát lõi CPI'], [/^CPI/i, 'Lạm phát CPI'], [/^Core PPI/i, 'Giá sản xuất lõi PPI'], [/^PPI/i, 'Giá sản xuất PPI'], [/^Core PCE/i, 'Lạm phát lõi PCE'], [/^PCE/i, 'Lạm phát PCE'],
  [/^Core Retail Sales/i, 'Doanh số bán lẻ lõi'], [/^Retail Sales/i, 'Doanh số bán lẻ'], [/^Core Durable Goods/i, 'Đơn hàng lâu bền lõi'], [/^Durable Goods/i, 'Đơn hàng lâu bền'], [/^Personal Income/i, 'Thu nhập cá nhân'], [/^Personal Spending/i, 'Chi tiêu cá nhân'],
  [/GDP Price Index/i, 'Chỉ số giá GDP'], [/GDP/i, 'Tăng trưởng GDP'], [/^ISM Manufacturing Prices/i, 'Giá đầu vào sản xuất ISM'], [/^ISM Manufacturing/i, 'PMI sản xuất ISM'], [/^ISM Services/i, 'PMI dịch vụ ISM'], [/Manufacturing PMI/i, 'PMI sản xuất'], [/Services PMI/i, 'PMI dịch vụ'], [/^Chicago PMI/i, 'PMI Chicago'],
  [/^CB Consumer Confidence/i, 'Niềm tin tiêu dùng CB'], [/UoM Consumer Sentiment/i, 'Niềm tin tiêu dùng Michigan'], [/UoM Inflation Expectations/i, 'Kỳ vọng lạm phát Michigan'], [/^Empire State/i, 'Chỉ số sản xuất New York'], [/^Philly Fed/i, 'Chỉ số sản xuất Philadelphia'], [/^Richmond/i, 'Chỉ số sản xuất Richmond'],
  [/^New Home Sales/i, 'Doanh số nhà mới'], [/^Existing Home Sales/i, 'Doanh số nhà cũ'], [/^Pending Home Sales/i, 'Nhà chờ bán'], [/^Building Permits/i, 'Giấy phép xây dựng'], [/^Housing Starts/i, 'Nhà khởi công'], [/^Crude Oil Inventories/i, 'Tồn kho dầu thô'],
  [/^Federal Funds Rate/i, 'Lãi suất của Fed'], [/^FOMC Statement/i, 'Tuyên bố của Fed'], [/^FOMC Press Conference/i, 'Họp báo của Fed'], [/^FOMC Economic Projections/i, 'Dự phóng kinh tế của Fed'], [/^FOMC Meeting Minutes/i, 'Biên bản họp của Fed'], [/^Bank Holiday/i, 'Mỹ nghỉ lễ'],
];
const TAIL: [RegExp, string][] = [[/ m\/m$/i, ', so với tháng trước'], [/ y\/y$/i, ', so với cùng kỳ'], [/ q\/q$/i, ', theo quý']];
/** full = false thì bỏ phần "so với tháng trước", dùng khi gọi tên tin ở giữa câu */
export function eventName(title: string, full = true): string {
  const name = NAMES.find(([re]) => re.test(title))?.[1], tail = full ? TAIL.find(([re]) => re.test(title))?.[1] ?? '' : '', speech = title.match(/^(?:Fed Chair(?:man)?|FOMC Member|President|Treasury Sec) (.+?) (?:Speaks|Testifies)$/i);
  if (speech) return `${/^President/i.test(title) ? 'Tổng thống' : /^Treasury/i.test(title) ? 'Bộ trưởng Tài chính' : /^Fed Chair/i.test(title) ? 'Chủ tịch Fed' : 'Thành viên Fed'} ${speech[1]} phát biểu`;
  return name ? `${name}${tail}` : title;
}
