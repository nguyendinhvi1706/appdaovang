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

(Groq chạy Llama 3.3 70B miễn phí — thông minh hơn hẳn llama3.2 3B chạy local.)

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
3. Vào app → mục **AI Trader → Setup lệnh** → thẻ "📲 Báo lệnh qua Telegram" → dán Token + Username vào form → "💾 Lưu cấu hình bot"
4. Bấm "🔗 Kết nối Telegram" → bot sẽ tự nhắn xác nhận khi liên kết xong (không cần redeploy, có hiệu lực ngay)
5. Từ giờ mỗi lần tạo setup mới, khớp entry, thắng hoặc thua đều có tin nhắn báo tự động — kể cả lúc không mở app (server tự quét nền mỗi ~90 giây trong lúc đang thức)

Nếu chưa cấu hình, thẻ Telegram trong app tự hiện form nhập — không ảnh hưởng gì đến các tính năng khác. (Vẫn có thể đặt qua biến môi trường `TELEGRAM_BOT_TOKEN`/`TELEGRAM_BOT_USERNAME` trên Render nếu muốn, nhưng không bắt buộc nữa.)

## Bước 7 — Nến giá spot thật cho AI Setup lệnh (khuyến nghị)

Yahoo Finance đã gỡ bỏ ticker giá spot vàng (`XAUUSD=X`, lỗi 404 vĩnh viễn), nên mặc định hệ thống phải dùng tạm hợp đồng tương lai COMEX (`GC=F`) để phân tích cấu trúc/tính entry — vẫn dùng được nhưng độ chính xác thấp hơn một chút. Để dùng đúng giá spot thật:

1. Đăng ký tài khoản miễn phí tại https://twelvedata.com (chỉ cần email, không cần thẻ, không có bước xác minh phức tạp)
2. Vào **Dashboard** → copy **API Key**
3. Vào Render → service API → **Environment** → thêm biến `TWELVEDATA_API_KEY` = key vừa copy → Save Changes (Render tự deploy lại)

Không cấu hình vẫn hoạt động bình thường (tự rơi về GC=F), đây chỉ là bước nâng cao độ chính xác. Việc theo dõi thắng/thua của setup đã tạo không dùng Twelve Data (dùng giá spot Swissquote không giới hạn), nên gói miễn phí (800 request/ngày) vẫn đủ dùng thoải mái chỉ cho việc tạo setup mới.

## Bước 8 — UptimeRobot chủ động quét + báo Telegram (khuyến nghị)

Vòng lặp quét nền bên trong server (mỗi 90 giây kiểm tra kết quả, mỗi 15 phút tìm setup mới) chỉ chạy trong lúc server đang thức — Render free tier tự "ngủ" sau 15 phút không có truy cập, và mỗi lần thức dậy lại vòng lặp phải tính lại từ đầu. Để chủ động, đáng tin cậy hơn (không phụ thuộc lịch ngủ/thức), trỏ UptimeRobot thẳng vào endpoint quét thay vì chỉ ping giữ máy thức:

1. Vào Render → service API → **Environment** → tìm biến `CRON_SECRET` (Render tự sinh sẵn) → copy giá trị
2. Vào https://uptimerobot.com → **Add New Monitor**:
   - Monitor Type: **HTTP(s)**
   - URL: `https://appdaovang-api-olkp.onrender.com/api/cron/scan?token=<CRON_SECRET vừa copy>`
   - Monitoring Interval: **5 phút** (Render free ngủ sau 15 phút không traffic, ping dưới mốc đó để máy luôn thức)
3. Create Monitor

Mỗi lần UptimeRobot ping, server sẽ kiểm tra toàn bộ setup đang mở (báo thắng/thua nếu có) và tìm setup mới cho mọi user đã kết nối Telegram — không cần mở app.

## Giới hạn free tier cần biết

- **Render free ngủ sau 15 phút không dùng** → lần mở đầu chờ ~30-50 giây cho API thức dậy. Mẹo: dùng https://uptimerobot.com (free) ping URL API mỗi 10 phút để không ngủ.
- **Ảnh upload (nhật ký, marketplace) sẽ MẤT khi Render redeploy** (disk tạm). Khắc phục sau bằng Cloudinary free nếu cần giữ ảnh lâu dài.
- Neon free: 0.5GB — thoải mái cho journal + setup.
- Groq free: ~14k request/ngày — dư dùng cá nhân.

## Cập nhật app sau này

```bash
git add . && git commit -m "update" && git push
```
Vercel + Render tự deploy lại khi push. Xong.

## Bảo mật

- **Đăng ký tự khoá** khi đã có tài khoản đầu tiên. Muốn mở lại, thêm biến `ALLOW_REGISTER` = `true` trên Render, dùng xong xoá đi.
- **Quên mật khẩu**: thêm biến `RESET_PASSWORD` = `email:mật khẩu mới` (8 ký tự trở lên) trên Render, chờ máy chủ khởi động lại rồi đăng nhập. Xong phải xoá biến này.
- `JWT_SECRET` phải là chuỗi ngẫu nhiên dài. Đổi biến này thì mọi máy phải đăng nhập lại.
- Trang **Tài khoản → Bảo mật** trong app báo những điểm còn hở.
- Ảnh nhật ký và file đính kèm nằm trong database (bảng `StoredFile`, tối đa 3 MB mỗi file, 80 MB mỗi tài khoản).
