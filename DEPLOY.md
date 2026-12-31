# Deploy miễn phí — dùng trên điện thoại không cần bật máy tính

Kiến trúc: **Vercel** (web) + **Render** (API) + **Neon** (PostgreSQL) + **Groq** (AI) — tất cả free tier.

## Bước 0 — Đưa code lên GitHub (bắt buộc)

```bash
cd appdaovang
git init
git add .
git commit -m "AppDaoVang v1"
```
Tạo repo mới trên github.com → làm theo hướng dẫn "push an existing repository":
```bash
git remote add origin https://github.com/<username>/appdaovang.git
git branch -M main
git push -u origin main
```

## Bước 1 — Database: Neon (free)

1. Đăng ký https://neon.tech (đăng nhập bằng GitHub)
2. Create project → đặt tên `appdaovang` → region Singapore
3. Copy **connection string** dạng `postgresql://...@....neon.tech/neondb?sslmode=require`

## Bước 2 — AI: Groq (free)

1. Đăng ký https://console.groq.com
2. API Keys → Create API Key → copy key `gsk_...`

App dùng model `openai/gpt-oss-120b`. Groq gỡ model nào thì app tự chọn model khác còn chạy được.

## Bước 3 — API: Render (free)

1. Đăng ký https://render.com bằng GitHub
2. New + → **Blueprint** → chọn repo `appdaovang` (Render tự đọc `render.yaml`)
3. Điền các biến được hỏi:
   - `DATABASE_URL` = connection string Neon (bước 1)
   - `AI_API_KEY` = key Groq (bước 2)
   - `CORS_ORIGIN` = tạm để `*`, sửa lại sau bước 4
4. Deploy → chờ ~5 phút → được URL dạng `https://appdaovang-api.onrender.com`
5. Kiểm tra: mở `https://appdaovang-api.onrender.com/api/market/gold` thấy JSON giá vàng là OK

## Bước 4 — Web: Vercel (free)

1. Đăng ký https://vercel.com bằng GitHub
2. Add New → Project → import repo `appdaovang`
3. **Root Directory**: chọn `apps/web`
4. Environment Variables:
   - `NEXT_PUBLIC_API_URL` = URL Render (bước 3), VD `https://appdaovang-api.onrender.com`
5. Deploy → được URL dạng `https://appdaovang.vercel.app`
6. Quay lại Render → Environment → sửa `CORS_ORIGIN` = URL Vercel → Save (tự redeploy)

## Bước 5 — Dùng trên điện thoại

Mở `https://appdaovang.vercel.app` trên trình duyệt điện thoại → đăng ký tài khoản mới (DB cloud trống, tài khoản localhost không tự chuyển) → **Thêm vào màn hình chính** (Add to Home Screen) để dùng như app.

## Bước 6 — Báo lệnh qua Telegram (tùy chọn)

Cấu hình ngay trong app, không cần vào Render:

1. Trên Telegram, chat với **@BotFather** → gõ `/newbot` → đặt tên hiển thị và username (phải kết thúc bằng `bot`, VD `appdaovang_bot`)
2. BotFather trả về một **token** dạng `123456:ABC-...` → copy lại, và ghi nhớ **username** (không có `@`)
3. Vào app → **Cài đặt → Telegram** → dán token → "Lưu token". App tự hỏi Telegram tên bot.
4. Bấm "Kết nối Telegram" → bot sẽ tự nhắn xác nhận khi liên kết xong (không cần redeploy, có hiệu lực ngay)
5. Từ giờ mỗi lần tạo setup mới, khớp entry, thắng hoặc thua đều có tin nhắn báo tự động — kể cả lúc không mở app (server tự quét nền mỗi ~90 giây trong lúc đang thức)

Nếu chưa cấu hình, mục Telegram trong app tự hiện form nhập — không ảnh hưởng gì đến các tính năng khác. (Vẫn có thể đặt qua biến môi trường `TELEGRAM_BOT_TOKEN`/`TELEGRAM_BOT_USERNAME` trên Render nếu muốn, nhưng không bắt buộc nữa.)

## Bước 7 — Nến giá spot thật cho AI Setup lệnh (khuyến nghị)

Yahoo Finance đã gỡ bỏ ticker giá spot vàng (`XAUUSD=X`, lỗi 404 vĩnh viễn), nên mặc định hệ thống phải dùng tạm hợp đồng tương lai COMEX (`GC=F`) để phân tích cấu trúc/tính entry — vẫn dùng được nhưng độ chính xác thấp hơn một chút. Để dùng đúng giá spot thật:

1. Đăng ký tài khoản miễn phí tại https://twelvedata.com (chỉ cần email, không cần thẻ, không có bước xác minh phức tạp)
2. Vào **Dashboard** → copy **API Key**
3. Vào Render → service API → **Environment** → thêm biến `TWELVEDATA_API_KEY` = key vừa copy → Save Changes (Render tự deploy lại)

Không cấu hình vẫn hoạt động bình thường (tự rơi về GC=F), đây chỉ là bước nâng cao độ chính xác. Việc theo dõi thắng/thua của setup đã tạo không dùng Twelve Data (dùng giá spot Swissquote không giới hạn), nên gói miễn phí (800 request/ngày) vẫn đủ dùng thoải mái chỉ cho việc tạo setup mới.

## Kho nến 14 năm

Không phải làm gì thêm. Sau khi deploy khoảng một phút, máy chủ tự tải nến vàng từ 05/2012 rồi ghi vào Neon (chừng 18 MB). Việc này làm một lần, mất khoảng hai phút, và tạm dừng nếu rơi vào giờ phiên Mỹ. Từ đó mỗi đêm máy chủ ghi thêm nến của ngày vừa đóng, tốn một lượt gọi Twelve Data.

Xem tiến độ ở trang **Thị trường**, hoặc mở `https://<địa chỉ API>/api/health` và nhìn mục `data`: `kho` là `XONG` nghĩa là đã nạp đủ, `ghiToi` là ngày gần nhất đã ghi. Mục `ramMB.dinh` là mức bộ nhớ cao nhất từ lúc khởi động, Render cho tối đa 512. Đo trên máy bị ép còn 512 MB và 0,1 CPU: nạp lịch sử tốn 247 MB, backtest toàn bộ kho tốn nhiều nhất 339 MB.

Muốn bỏ kho nến thì tắt công tắc “Dùng kho nến” ở Cài đặt → Nguồn dữ liệu. Muốn xoá hẳn thì quay lại bản code cũ rồi chạy ba dòng SQL ghi ở đầu file `apps/api/prisma/migrations/20261226140000_data_store/migration.sql`.

## Agent phân tích

Không phải làm gì thêm. Khoảng 90 giây sau khi cập nhật, nếu chưa có báo cáo nào hoặc lời dặn AI vừa đổi thì máy chủ tự chạy một lượt, sau đó chạy lúc 13:30 và 21:00 mỗi ngày giao dịch. Mỗi lượt tốn một, hai lượt gọi Twelve Data, 2 đến 3 lần gọi AI và chừng 15 KB database. Nhật ký từng bước tự xoá sau 180 ngày, báo cáo thì giữ lại.

Báo cáo đọc ở trang **Hôm nay**, nhật ký từng bước ở trang **Agent**. Có thể xem nhanh ở mục `agent` của `/api/health`:

- `cuoi`: lượt chạy gần nhất. `trangThai` là `XONG` hay `LOI`, `ketQua` là `DAT`, `CANH_BAO` hay `CHAN`, `giay` là thời gian chạy.
- `baoCao`: báo cáo gần nhất. `viet` là `AI` hay `CODE`, `vi` là lý do code phải viết thay.
- `aiHomNay`: số lần các agent đã gọi AI hôm nay, tối đa 15.

Đo trên máy bị ép còn 0,1 CPU, AI trả lời sau 1,5 giây: lượt đầu 7,6 giây, các lượt sau khoảng 4 giây.

Muốn dừng thì tắt công tắc “Cho agent chạy” ở Cài đặt → Agent. Muốn xoá hẳn thì quay lại bản code cũ rồi chạy các dòng SQL ghi ở đầu ba file sau, theo đúng thứ tự: `apps/api/prisma/migrations/20261227110000_eval_runs/migration.sql`, `apps/api/prisma/migrations/20261227070000_reports/migration.sql` rồi `apps/api/prisma/migrations/20261227040000_agent_runs/migration.sql`.

## Chấm mô hình

Không phải làm gì thêm. Khoảng bốn phút sau khi cập nhật, nếu có mô hình nào chưa có điểm thì máy chủ tự chấm một lần, tránh giờ ra lệnh phiên Mỹ và giờ agent chạy. Chấm xong thì thôi, lần sau khởi động chỉ đọc lại điểm cũ. Mỗi bản tốn chừng 65 KB database.

Lần chấm đầu trên máy chủ thật mất 1 phút, bộ nhớ cao nhất 269 MB. Đo trên máy bị ép còn đúng 0,1 CPU thì mất khoảng 2 phút rưỡi, 291 MB. Trong lúc đó app vẫn trả lời bình thường.

Xem ở trang **Mô hình**, hoặc mục `moHinh` của `/api/health`: `ban` là kết luận và điểm của từng bản, `dangCham` là tiến độ, `loi` là lý do nếu hỏng. Máy chủ bị tắt ngang ba lần liền giữa lúc chấm thì nó thôi tự chấm, phải vào trang Mô hình bấm **Chấm lại**.

Muốn xoá hẳn thì quay lại bản code cũ rồi chạy các dòng SQL ghi ở đầu file `apps/api/prisma/migrations/20261227110000_eval_runs/migration.sql`.

## Giám sát và lịch sử

Không phải cài gì thêm và không đổi database. Trang Giám sát bắt đầu canh sau khi máy chủ khởi động 4 phút, trang Lịch sử tự chấm báo cáo sau mỗi phiên đóng cửa. Muốn nhận tin sự cố thì nối Telegram, tắt riêng phần này bằng công tắc ở trang Giám sát. Muốn quay về bản trước chỉ cần đưa code cũ lên: những dòng đã ghi thêm vào `HealthEvent` và `AppSetting` không ảnh hưởng gì tới bản cũ.

## Giữ máy chủ luôn thức

Không phải làm gì thêm. Render miễn phí tắt máy sau 15 phút không có ai gọi, nên máy chủ tự gọi chính nó mỗi 9 phút, và GitHub Actions (`keepalive.yml`) gọi thêm mỗi 10 phút để dự phòng.

Muốn thêm một lớp nữa thì tạo monitor HTTP(s) trên https://uptimerobot.com, mỗi 5 phút, trỏ vào `https://<địa chỉ API>/api/cron/scan?token=<CRON_SECRET>` (`CRON_SECRET` nằm trong Render → Environment).

## Hạn mức các gói miễn phí

Số liệu lấy từ trang chính thức của từng nơi ngày 26/12/2026. Các nơi này hay đổi hạn mức, nên kiểm lại khi thấy lạ.

| Dịch vụ | Cho bao nhiêu | Hết thì sao |
| --- | --- | --- |
| [Render](https://render.com/docs/free) | 512 MB bộ nhớ, 0,1 CPU, 750 giờ mỗi tháng (đủ một máy chạy cả tháng) | Máy chủ bị treo tới tháng sau. Render cũng có thể khởi động lại máy bất cứ lúc nào, nên thứ gì chỉ nằm trong RAM là mất |
| [Neon](https://neon.com/docs/introduction/plans) | 1 GB, 100 CU-giờ và 5 GB tải ra mỗi tháng | Database bị treo tới kỳ sau, cả app không đăng nhập được. Vì vậy đừng để việc chạy nền nào đọc database liên tục |
| [Groq](https://console.groq.com/docs/rate-limits) | `gpt-oss-120b`: 100 lượt và 200.000 token mỗi ngày, 8.000 token mỗi phút | AI ngừng trả lời tới khi hạn mức hồi lại. Trang AI Trader hiện số lượt còn lại |
| [Twelve Data](https://twelvedata.com/pricing) | 800 lượt mỗi ngày, 8 lượt mỗi phút | Không lấy được nến. [Gói này chỉ cho dùng nội bộ](https://support.twelvedata.com/en/articles/18932660-how-you-can-use-the-data), mở app cho người khác dùng thì phải mua gói phù hợp |

## Cập nhật app sau này

```bash
git add . && git commit -m "update" && git push
```
Vercel + Render tự deploy lại khi push. Xong.

## Cài đặt

Bản có trang Cài đặt không thêm bảng nào. Lần chạy đầu, token bot Telegram trong database được đổi sang bản mã. Muốn quay về bản code cũ hơn thì sau khi quay về phải dán lại token bot, vì bản cũ không đọc được bản mã.

## Bảo mật

- **Đăng ký tự khoá** khi đã có tài khoản đầu tiên. Muốn mở lại, thêm biến `ALLOW_REGISTER` = `true` trên Render, dùng xong xoá đi.
- **Quên mật khẩu**: thêm biến `RESET_PASSWORD` = `email:mật khẩu mới` (8 ký tự trở lên) trên Render, chờ máy chủ khởi động lại rồi đăng nhập. Xong phải xoá biến này.
- `JWT_SECRET` phải là chuỗi ngẫu nhiên dài. Đổi biến này thì mọi máy phải đăng nhập lại, và phải dán lại token bot Telegram ở Cài đặt → Telegram, vì token được mã hoá bằng chính chuỗi này.
- Mục **Cài đặt → Bảo mật** trong app báo những điểm còn hở.
- Khoá API chỉ đặt trong Render → Environment, không ghi vào code vì kho code đang công khai.
- Ảnh nhật ký và file đính kèm nằm trong database (bảng `StoredFile`, tối đa 3 MB mỗi file, 80 MB mỗi tài khoản).
