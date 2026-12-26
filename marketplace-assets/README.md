# Marketplace assets — EA & chỉ báo cho MetaTrader 5

Các file trong thư mục này để đăng lên mục **Marketplace** của AppDaoVang, cho người dùng tải về **tự kiểm chứng** trong MT5.

## Quan điểm

Không file nào ở đây được quảng cáo là "có lợi nhuận". Mục đích duy nhất: đưa công cụ để mỗi người **tự chạy Strategy Tester trên dữ liệu của chính broker mình dùng**. Mọi EA đặt lệnh trong thư mục này đều **từ chối tài khoản thật**, chỉ chạy trên tài khoản demo và trong Strategy Tester.

Lý do làm vậy: chính dự án này đã kiểm chứng khách quan bốn phương pháp phổ biến (Lưới 369, SMC, SK System, ICT) và **không phương pháp nào chứng minh được lợi thế thống kê** trên XAUUSD khung ngắn. Quảng cáo lợi nhuận mà không có bằng chứng là điều dự án này được xây ra để chống lại.

---

## AppDaoVang_SetupAPlus.mq5

EA triển khai **Setup A+ (SMC)** theo đúng chuỗi: Liquidity Sweep → CHOCH → Order Block → FVG → Pullback.

### Logic vào lệnh

| Bước | Điều kiện |
|---|---|
| 1 | Xu hướng H4 phải rõ ràng: **HH + HL** (chỉ Buy) hoặc **LL + LH** (chỉ Sell) |
| 2 | Gom vùng thanh khoản: **PDH/PDL** + các swing high/low gần đây |
| 3 | **Liquidity Sweep** — nến thủng qua mốc thanh khoản rồi *đóng cửa trở lại* bên trong |
| 4 | **CHOCH** — giá phải phá swing ngược chiều gần nhất trước cú quét. Chưa phá thì cú quét chỉ là nhiễu, **không vào lệnh** |
| 5 | **Order Block** = nến ngược chiều *cuối cùng* ngay trước cú đẩy phá cấu trúc |
| 6 | **FVG** — khoảng trống 3 nến sinh ra trong cú đẩy, chưa bị giá lấp |
| 7 | OB và FVG phải **liền kề** (mặc định ≤ 0.5×ATR). Lưu ý: trong cú đẩy sạch, FVG nằm *ngay trên* thân nến OB chứ không đè lên nó — nên điều kiện là liền kề, không phải chồng lấp |
| 8 | Đặt **lệnh chờ** tại rìa Order Block, huỷ nếu quá `InpPendingBars` nến chưa khớp |
| 9 | **SL ngoài đáy/đỉnh cú quét** (không đặt sát OB vì rất dễ bị quét lại), tối thiểu 1.5×ATR |
| 10 | **TP tại vùng thanh khoản đối diện** (PDH/PDL hoặc swing cũ) đạt RR 1:1.5–1:8. Không có mục tiêu cấu trúc hợp lý thì **không vào lệnh**, không bịa mức TP cố định |

### Quản lý vốn tích hợp

- Khối lượng tính tự động theo `% vốn rủi ro` và khoảng SL thật (không phải lot cố định)
- Dừng giao dịch khi lỗ quá `X%` trong ngày
- Giới hạn số lệnh mỗi ngày

### Cài đặt

1. Copy file `.mq5` vào `MQL5/Experts/` trong thư mục dữ liệu MT5 (MT5 → File → Open Data Folder)
2. Mở **MetaEditor** → mở file → bấm **Compile** (F7)
3. Quay lại MT5, kéo EA vào chart

### Kết quả kiểm định

Cùng bộ luật này trong app đã chấm trên giá vàng từ 05/2012 đến 12/2026: **1.839 lệnh, lỗ 74R sau phí**. Vì vậy EA chỉ để học và tự kiểm lại, và **chỉ chạy trên tài khoản demo**.

Muốn tự kiểm, chạy **Strategy Tester** trên nhiều năm dữ liệu, chất lượng "Every tick based on real ticks", đúng cặp tiền và đúng broker bạn dùng. Rồi nhìn:

- **Profit Factor** và **Expectancy**, không phải chỉ Win Rate
- **Số lệnh** — dưới 100 lệnh thì mọi kết luận đều vô nghĩa về mặt thống kê
- **Max Drawdown** và **chuỗi thua dài nhất** — bạn có chịu nổi không?
- Chia đôi giai đoạn: kết quả nửa sau có giống nửa đầu không? Nếu chỉ nửa đầu đẹp thì đó là khớp nhiễu quá khứ

### Cảnh báo

- Code chưa được biên dịch thử trong môi trường tạo ra nó — hãy compile và test kỹ.
- Giao dịch có đòn bẩy có thể mất toàn bộ vốn.
- Đây không phải lời khuyên đầu tư.

---

## AppDaoVang_Breakout.mq5

EA phá vỡ biên độ bằng **Buy Stop / Sell Stop** theo cơ chế OCO (bên nào khớp thì huỷ bên kia).

Đo biên độ theo một trong hai cách: **Donchian** (N nến gần nhất) hoặc **biên độ phiên** (ví dụ phiên Á 00:00–07:00 UTC, rồi đặt lệnh chờ khi London mở cửa). Đặt lệnh cách biên độ một khoảng đệm theo ATR, SL theo ATR, TP theo tỷ lệ RR.

Kèm sẵn: tự tính lot theo % rủi ro, dời SL về hoà vốn khi đạt 1R, trailing stop theo ATR, giới hạn 1 lệnh/ngày, dừng khi lỗ quá X% trong ngày.

Đây thuộc họ **theo đà (momentum)** — nhóm có bằng chứng học thuật tương đối vững nhất trong phân tích kỹ thuật. Nhưng "tương đối vững" không có nghĩa là chắc thắng, và lợi thế nếu có thường nhỏ. Vẫn phải tự backtest.

---

## AppDaoVang_DCA_Grid.mq5

EA **DCA / Grid** có phanh cứng. Đọc kỹ phần dưới trước khi chạy.

### Cảnh báo toán học — quan trọng hơn mọi tính năng

DCA nhân hệ số cho **tỷ lệ thắng rất cao** và đường vốn rất đẹp. Đó không phải bằng chứng nó tốt — đó là bản chất của việc **đổi xác suất thắng cao lấy rủi ro thảm hoạ hiếm gặp**.

Với hệ số nhân 1.3 và 6 tầng, tổng khối lượng khi đủ tầng gấp khoảng **6.7 lần** tầng đầu. Một xu hướng kéo dài không hồi sẽ chạm hết các tầng rồi tiếp tục đi — và mất mát ở tầng cuối lớn gấp nhiều lần toàn bộ lợi nhuận tích luỹ trước đó.

Nói cách khác: **tỷ lệ thắng 95% vẫn có thể lỗ**, nếu 5% còn lại xoá sạch lãi của 95%. Khi đánh giá EA này, đừng nhìn Win Rate — nhìn **Max Drawdown**, **Profit Factor**, và đặc biệt là **điều gì xảy ra trong giai đoạn thị trường có xu hướng mạnh nhất** trong dữ liệu test.

### Phanh cứng đã tích hợp

| Cơ chế | Mặc định |
|---|---|
| **Cắt lỗ toàn rổ** khi lỗ quá % vốn | 10% |
| Số tầng tối đa | 6 |
| Dừng mở rổ mới khi lỗ trong ngày quá % | 5% |
| Kiểm tra ký quỹ tự do trước khi thêm tầng | bắt buộc |
| Bỏ qua khi spread giãn rộng | 100 points |

**Không có chế độ nhân vô hạn.** Nếu bạn đặt `InpBasketStopLossPct = 0` (tắt cắt lỗ toàn rổ), EA sẽ in cảnh báo vào log — đó là cấu hình có thể mất toàn bộ vốn, và là cấu hình mà phần lớn "EA DCA thần thánh" bán trên mạng đang dùng để tạo ra backtest đẹp.

### Bộ lọc vào lệnh

Chỉ mở rổ Buy khi RSI dưới ngưỡng, mở rổ Sell khi RSI trên ngưỡng — tránh mở rổ ngược ngay giữa một cú chạy mạnh.

---

## Chỉ báo TradingView (Pine Script v5)

Ba chỉ báo vẽ lại đúng chuỗi điều kiện của ba phương pháp. Chúng **không dự đoán** — chỉ hiển thị rõ từng bước để bạn tự nhìn và tự đánh giá.

| File | Vẽ gì |
|---|---|
| `AppDaoVang_SetupAPlus.pine` | Xu hướng H4 (HH+HL), PDH/PDL, cú quét thanh khoản, CHOCH, Order Block, FVG, và Entry/SL/TP khi đủ hợp lưu |
| `AppDaoVang_SK_GoldenPocket.pine` | Sóng Impulse 0→A, vùng **Golden Pocket 0.705–0.786**, tín hiệu xác nhận, Extension 1.272/1.414/1.618 |
| `AppDaoVang_ICT.pine` | Tô nền **Killzone** London/New York, PDH/PDL, Premium/Discount, Sweep → MSS → FVG → Entry tại CE |

### Cài đặt

1. Mở TradingView → mở biểu đồ → **Pine Editor** (thanh dưới cùng)
2. Xoá nội dung mẫu, dán toàn bộ nội dung file `.pine` vào
3. Bấm **Save**, đặt tên → bấm **Add to chart**

### Điểm đáng chú ý

Cả ba đều có **bảng trạng thái ở góc phải trên** cho biết đang **dừng ở bước nào**. Ví dụ ICT sẽ hiện "Ngoài giờ ✗" khi ngoài Killzone, "Mâu thuẫn ✗" khi Daily và H4 ngược nhau, "Chưa đủ ✗" khi cú đẩy sau sweep quá yếu.

Bảng này quan trọng hơn mũi tên tín hiệu: nó cho bạn thấy phương pháp đang lọc cái gì, thay vì chỉ thấy "không có tín hiệu" mà không hiểu vì sao.

Riêng chỉ báo SK phân biệt rõ hai trạng thái: **chạm Golden Pocket** (chấm tròn cam) và **đã có xác nhận** (nhãn SK BUY/SELL). Đây chính là điểm mà tài liệu SK nhấn mạnh — Golden Pocket chỉ là *vị trí*, không phải tín hiệu vào lệnh.

### Lưu ý kỹ thuật

- Viết bằng **Pine Script v5**. Nếu TradingView báo lỗi cú pháp, gửi lại thông báo lỗi để sửa.
- Xu hướng khung lớn dùng `request.security` với `lookahead_off` — **không nhìn trước tương lai**, nên tín hiệu hiển thị trên lịch sử là tín hiệu thật sự có được tại thời điểm đó.
- Chỉ báo dùng dữ liệu của TradingView (thường là OANDA/FXCM), có thể lệch nhẹ so với broker bạn dùng.

---

## Cách test cho đúng (áp dụng cho cả ba EA)

1. **Dữ liệu thật, dài**: Strategy Tester, "Every tick based on real ticks", tối thiểu 2–3 năm, đúng broker bạn sẽ dùng
2. **Đủ số lệnh**: dưới 100 lệnh thì mọi kết luận đều là nhiễu
3. **Nhìn đúng chỉ số**: Profit Factor, Expectancy, Max Drawdown — không phải Win Rate
4. **Chia đôi giai đoạn**: kết quả nửa sau có giống nửa đầu không? Nếu chỉ nửa đầu đẹp thì đó là khớp nhiễu quá khứ, thực chiến sẽ thua
5. **Đừng tối ưu tham số cho tới khi đẹp**: thử đủ nhiều tổ hợp thì luôn tìm được bộ số cho lãi trên quá khứ. Đó là cái bẫy phổ biến nhất, và là lý do phần lớn EA có backtest đẹp lại cháy tài khoản khi chạy thật.

## AppDaoVang_TaiKhoan.mq5
EA **chỉ xem** cho tab "Tài khoản": gửi số dư, lệnh mở, lịch sử và lãi/lỗ theo ngày lên app. Không đặt/đóng lệnh, không gửi tên chủ tài khoản hay mật khẩu.
1. App → Tài khoản → Tạo key.
2. MT5 → Tools → Options → Expert Advisors → tick "Allow WebRequest for listed URL", thêm `https://appdaovang-api-olkp.onrender.com`.
3. Gắn EA vào một biểu đồ trống, dán key vào `InpKey`.

## AppDaoVang_BotLuot.mq5
Bot lướt nhanh XAUUSD, bấm Chạy / Tạm dừng / Dừng từ màn hình Bot của app. **Chỉ chạy tài khoản demo** (EA và máy chủ đều chặn tài khoản thật).
- Mỗi lệnh có SL và TP trên máy chủ sàn; tự dừng khi chạm mức lỗ của phiên; ngừng vào lệnh khi mất liên lạc với app quá 2 phút.
- Dùng chung key và địa chỉ WebRequest với AppDaoVang_TaiKhoan, gắn trên biểu đồ riêng.
- Trong Strategy Tester bot tự chạy theo thông số ở tab Inputs.

## AppDaoVang_BotDCA.mq5
Bot DCA vàng có giới hạn lỗ, điều khiển từ màn hình Bot. **Chỉ chạy tài khoản demo.**
- Mở rổ theo xu hướng 20 ngày; giá đi ngược một khoảng (theo biên độ nến 1 giờ) thì vào thêm; chốt cả rổ khi vượt giá trung bình.
- SL chung của cả rổ đặt sẵn trên sàn. Lot tự tính để lỗ một rổ không vượt mức đã đặt.
- Nhớ rổ đang mở khi MT5 khởi động lại.

## AppDaoVang_PhienMy.mq5
Bot đánh đúng luật ở trang Hôm nay: phá vùng 09:30–10:30 New York theo xu hướng 100 phiên, tối đa 1 lệnh mỗi ngày, đóng lúc 16:00. **Chỉ chạy tài khoản demo và Strategy Tester.** Backtest không cần key.
- **Nối với app (từ bản 1.10, không bắt buộc):** dán key ở trang Tài khoản vào `InpKey` và cho phép WebRequest tới `https://appdaovang-api-olkp.onrender.com`. Bot gửi trạng thái, lệnh đang chờ hoặc đang chạy, lệnh đã đóng và lý do bỏ ngày. App chỉ nhận, không điều khiển được bot. App lỗi hay mất mạng thì bot vẫn đánh như cũ.
- Tự nhận giờ của sàn (New York+7, GMT+0, GMT+2, GMT+3, giờ châu Âu) bằng cách tìm giờ nghỉ của vàng trong lịch sử giá.
- Các con số của luật không nằm trong Inputs, để không tối ưu cho đẹp trên quá khứ.
- Backtest: khung M5, "Every tick based on real ticks", vốn 100.000 USD. Kết quả từng năm in ở tab Journal, từng lệnh ghi vào `Common/Files/PhienMy_ketqua.csv`.
- Đã chạy bằng MT5 giả lập (`research/mt5-gia-lap`) trên dữ liệu 2012–2026: 1.741/1.741 lệnh trùng với kiểm định. Chưa biên dịch bằng MetaEditor thật.
