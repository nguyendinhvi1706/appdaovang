# Kiểm định 14 năm

Mã nguồn đã dùng để chấm mọi phương pháp trong app (trang Kiểm định, `apps/web/src/lib/evidence.json`).
Dữ liệu giá không nằm trong repo. Cần tải hai kho công khai rồi sửa đường dẫn ở đầu `build.py`, `fine.py`:

- `ejtraderLabs/historical-data`: H1 và M15 từ 05/2012 đến 03/2022, giờ máy chủ EET (đổi giờ theo EU), giá nhân 100.
- `SoberCTrader/XAUUSD`: nến 100 và 500 tick từ 10/2020 đến 03/12/2026, giờ UTC; D1 từ 1998.

Hai nguồn lệch nhau khoảng 0,1$ mỗi nến ở đoạn trùng.

| File | Việc |
|---|---|
| `build.py`, `fine.py` | Ghép dữ liệu, đổi giờ, tạo nến H1 và nến 5/15 phút |
| `orb.c`, `orblab.py` | Mô phỏng luật phá vùng, dò 648 bộ tham số |
| `null.py` | Xáo trộn dữ liệu 300 lần để đo độ may rủi |
| `deep.py`, `tick.py`, `exits.py` | Theo giờ, spread, khớp lệnh gần tick, giờ đóng lệnh |
| `asia.py`, `dca.c`, `dca.py`, `live.ts`, `swing.py` | Giờ châu Á, bot DCA, SMC/SK/ICT bằng code của app, theo xu hướng nhiều ngày |
| `export.py` | Xuất `evidence.json` |
| `cmp.ts`, `svc.ts` | So luật trong app với nghiên cứu (736/736 lệnh trùng), chạy thử dịch vụ từng phút |

## Chạy thử EA không cần MT5

`mt5-gia-lap/` đổi file `.mq5` sang C++ rồi cho chạy trên dữ liệu 14 năm, với nhiều đồng hồ sàn và tình huống xấu (mất mạng, khởi động lại, sàn từ chối lệnh). `run.cpp` đọc `bars.bin`: mỗi nến 6 số thực (giây UTC, mở, cao, thấp, đóng, độ dài nến).

Lỗi đã bắt được nhờ cách này: sau phiên đóng sớm, lệnh cũ đóng lúc mở cửa lại bị tính nhầm là lệnh của ngày mới, nên bot bỏ mất ngày hôm sau.

## Lỗi từng làm kết quả đẹp giả, đừng lặp lại

1. Nến phá cả hai cạnh vùng phải tính là lệnh thua. Bỏ qua ngày đó làm t nhảy từ khoảng 1 lên 4 đến 5.
2. Chấm trên 2 năm rồi gọi là ĐẠT. Luật giờ châu Á đẹp ở 2025–2026 nhưng 2012–2024 là −6R.
3. Luật phiên Mỹ được chọn sau khi đã xem hết 14 năm, không còn đoạn dữ liệu sạch. Chỉ nhật ký chạy thật mới xác nhận được.
4. Khớp ở giá xấu nhất trong 100 tick phá vùng thì lợi thế gần như hết. Trượt giá là rủi ro lớn nhất của luật này.
