# AppDaoVang — Trading Workspace (Giai đoạn 1)

Nền tảng giao dịch mã nguồn mở. Giai đoạn 1: Trading Workspace miễn phí 100%.

## Tính năng
- Đăng ký / Đăng nhập (JWT)
- Dashboard tổng quan
- Quản lý nhiều tài khoản MT5
- Watchlist
- Biểu đồ TradingView
- Lịch kinh tế (TradingView widget)
- Tin tức Forex (RSS FXStreet)
- Giá vàng XAUUSD realtime
- Nhật ký giao dịch + upload ảnh lệnh

## Công nghệ
- **Web:** Next.js 15, React 19, Tailwind CSS, TypeScript
- **API:** NestJS 10, Prisma, PostgreSQL, JWT
- **Hạ tầng:** pnpm workspaces, Docker (chỉ để chạy database trên máy)
- **Kiểm thử:** `tests/` chạy bằng tsx, `tests/e2e/` mở app thật bằng Playwright, cả hai tự chạy trên GitHub mỗi lần đẩy code

## Chạy dự án

```bash
# 1. Cài đặt
corepack enable && pnpm install

# 2. Khởi động PostgreSQL + Redis
docker compose up -d

# 3. Cấu hình môi trường
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local

# 4. Tạo database
pnpm db:generate && pnpm db:migrate

# 5. Chạy dev (web: http://localhost:3000, api: http://localhost:3001)
pnpm dev
```

## Kiểm thử

```bash
# Bài kiểm tra tính toán, không cần database hay mạng (khoảng 40 giây)
pnpm test

# Mở mọi trang trên trình duyệt thật, cỡ điện thoại và máy tính.
# Giá, tin, AI, Telegram đều là giả. Database bị XOÁ SẠCH mỗi lần chạy nên tên phải kết thúc bằng _test.
export DATABASE_URL=postgresql://appdaovang:appdaovang@localhost:5433/appdaovang_test NEXT_PUBLIC_API_URL=http://localhost:3999
pnpm --filter api prisma migrate deploy
pnpm --filter api build && pnpm --filter web build
pnpm exec playwright install chromium   # chỉ lần đầu
pnpm test:e2e
```

Thêm trang mới vào menu thì trang đó tự được kiểm. Thêm đường dẫn API mới mà quên khoá đăng nhập thì `access.spec.ts` báo hỏng.

## Việc nặng chạy ở luồng riêng

Máy chủ Render miễn phí chỉ có một phần mười CPU. Phép tính nào chạy quá vài chục mili giây thì khai báo trong `apps/api/src/compute/jobs.ts` và gọi qua `ComputeService`, để không làm đứng cả app và không báo trễ lệnh phiên Mỹ.

## Kho nến

Module `apps/api/src/data` giữ nến XAUUSD từ 05/2012 và lo mọi việc quanh nó. Nó chỉ đọc giá và ghi hai bảng `CandleBlock`, `HealthEvent`, không có đường nào tới lệnh hay bot.

- **Nạp lịch sử** (`sources.ts`, `history.ts`): lần đầu khởi động, máy chủ tự tải hai kho nến công khai ở đúng phiên bản đã kiểm, sai mã băm thì từ chối. Nạp theo bốn phần, đứt thì lần sau chạy tiếp. Repo này không chép dữ liệu của họ vì một kho không ghi giấy phép.
- **Ghi mỗi đêm** (`data.service.ts`): sau giờ đóng cửa New York 10 phút, đọc lại khoảng 17 ngày gần nhất rồi ghi thêm. Ngày trước thiếu nến mà nguồn đã bù thì kho tự lấp.
- **Bộ dò nến lỗi** (`quality.ts`): thiếu, trùng, sai thứ tự, lệch giờ, hỏng số, giá đứng im, giá đáng ngờ. Nến chắc chắn sai thì bỏ, nến đáng ngờ thì giữ lại và ghi vào sổ sự cố.
- **Lịch giao dịch** (`calendar.ts`) và **khung giờ** (`frames.ts`): nến H4 và D1 cắt theo 17:00 New York như MT5.
- **Chỉ báo** (`indicators.ts`): nơi duy nhất có công thức EMA, RSI, ATR, MACD, Bollinger. Đừng chép ra chỗ khác, bài kiểm tra sẽ báo hỏng.
- Nến nằm theo khối, mỗi dòng khoảng 2.800 nến nén lại, cả kho chừng 18 MB (`block.ts`, `store.ts`).

Tắt công tắc “Dùng kho nến” ở trang Thị trường thì mọi trang quay về lấy nến thẳng từ nguồn như trước.

## Cấu trúc
```
apps/
 ├── web    # Next.js frontend
 └── api    # NestJS backend
packages/
 └── shared # Types dùng chung
```

## Tiến độ 8 giai đoạn

- ✅ GĐ1 Trading Workspace — auth, dashboard, MT5 accounts, watchlist, chart, lịch kinh tế, tin tức, giá vàng, nhật ký
- ✅ GĐ2 AI Trader — chat phân tích bằng dữ liệu thật (Ollama/OpenAI), `/api/ai/chat`
- ✅ GĐ3 Smart Money Concept — BOS/CHOCH/OB/FVG/EQH-EQL/Premium-Discount/Session/Kill Zone trên Lightweight Charts
- ✅ GĐ4 Backtest — 3 chiến lược, win rate/drawdown/profit factor/expectancy, equity curve + Replay chart
- ✅ GĐ5 Trading Journal — ảnh trước/sau, cảm xúc, lỗi; AI tổng hợp điểm yếu theo phiên/thứ/cảm xúc
- ✅ GĐ6 Risk Manager — lot size, RR, margin, pip value, profit, drawdown
- ✅ GĐ7 Copy Strategy — chia sẻ chiến lược/template/indicator/journal/backtest, áp dụng 1 chạm
- ✅ GĐ8 Marketplace — indicator, EA, template, script, AI prompt, journal; upload file, rating, download

Hướng phát triển tiếp: MT5 Gateway (đồng bộ lệnh thật), import dữ liệu nến CSV cho backtest dài hạn, i18n, Docker hóa toàn bộ app.
