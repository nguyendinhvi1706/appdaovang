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
# Bài kiểm tra tính toán, không cần database hay mạng (khoảng một phút)
pnpm test

# Mở mọi trang trên trình duyệt thật, cỡ điện thoại và máy tính.
# Giá, tin, AI, Telegram đều là giả. Database bị XOÁ SẠCH mỗi lần chạy nên tên phải kết thúc bằng _test.
export DATABASE_URL=postgresql://appdaovang:appdaovang@localhost:5433/appdaovang_test NEXT_PUBLIC_API_URL=http://localhost:3999
pnpm --filter api prisma migrate deploy
pnpm --filter api build && pnpm --filter web build
pnpm exec playwright install chromium   # chỉ lần đầu
pnpm test:e2e
```

Thêm trang mới vào menu (`apps/web/src/lib/nav.ts`) thì trang đó tự được kiểm: mở được, không tràn, và đủ ba cảnh đang tải, máy chủ chết, mất mạng giữa chừng (`states.spec.ts`). Thêm đường dẫn API mới mà quên khoá đăng nhập thì `access.spec.ts` báo hỏng.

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

Tắt công tắc “Dùng kho nến” ở Cài đặt → Nguồn dữ liệu thì mọi trang quay về lấy nến thẳng từ nguồn như trước.

## Phân tích và agent

Module `apps/api/src/analysis` đọc thị trường: xu hướng, động lượng, cấu trúc, vĩ mô, biến động, những chỗ ngược nhau và mức chắc chắn. Toàn hàm thuần, không gọi AI: cùng số liệu thì luôn ra cùng kết quả. Các con số app trích dẫn về chính nó nằm ở `measured.ts`, đổi cách tính thì phải đo lại.

Module `apps/api/src/agents` chạy năm agent nối tiếp vào 13:30 và 21:00 giờ Việt Nam mỗi ngày giao dịch, và khi có người bấm (tối đa 3 lượt mỗi ngày):

| Agent | Việc | Hạn giờ | Gọi AI |
| --- | --- | --- | --- |
| Dữ liệu (`data.agent.ts`) | Lấy nến bốn khung và vĩ mô, soát thiếu, trễ, lệch | 30 giây | Không |
| Phân tích (`technical.agent.ts`) | Gọi `analysis/` | 10 giây | Không |
| Tin tức (`research.agent.ts`) | Chọn tin đáng đọc, tóm tắt, đối chiếu từng ý với tin gốc | 60 giây | 1 lần |
| Kiểm tra (`validation.agent.ts`, `review.agent.ts`) | Soát số liệu trước khi viết và soát cả bài sau khi viết. Sai thì chặn | 5 giây | Không |
| Báo cáo (`report.agent.ts`) | Kể lại số liệu đã duyệt cho dễ hiểu | 90 giây | Tối đa 2 lần |

Báo cáo hiện ở trang Hôm nay và được lưu trong bảng `AnalysisReport`.

- **AI không được cầm con số nào của app**: `brief.ts` thay mọi con số bằng mã như `{rsiD1}`, AI chép mã, app điền số thật vào sau. Rồi bài được soát bốn lớp: `check-text.ts` bắt số lạ, tên lạ, đoán giá, khuyên lệnh; `check-moves.ts` bắt chỗ nói ngược chiều tin gốc hoặc so sai với dự báo; `check-states.ts` bắt chỗ tả sai vị trí giá và chỗ nói quá (RSI 43 mà viết là áp lực bán mạnh); `check-effects.ts` bắt câu viết ngược vai của lợi suất và đô la với vàng. Bài nhồi quá bốn con số hay viết câu quá dài cũng bị trả lại. Bài sai thì bắt viết lại một lần, vẫn sai thì code tự viết. Ý nào về tin tức cũng kèm đường dẫn tới trang gốc.
- **AI hỏng thì báo cáo vẫn ra**: hết lượt, mất mạng hay trả lời sai mẫu đều rơi về bản do code viết (`byCode` trong `report.ts`). `tests/report-gate.test.ts` diễn lại 30 ngày với AI ngoan, AI cố tình nói dối và AI chết hẳn để canh hai điều trên.
- **Chỉ một cửa gọi AI** là `brain.ts`: tối đa 15 lần mỗi ngày, và khi nhà cung cấp báo còn từ 10 lượt trở xuống thì nhường hết cho phần hỏi đáp.
- **Sửa lời dặn AI** trong `prompts.ts` thì phải tăng `PROMPT_VERSION`. Bảng `ModelVersion` ghi lời dặn và model nào đã viết báo cáo nào. Lời dặn đổi thì máy chủ tự viết lại báo cáo đang hiện một lần, vào lúc hôm đó còn đủ ba lượt AI.
- **Thêm agent**: viết theo khuôn `Agent` trong `agent.ts` rồi xếp vào `orchestrator.ts`. Bộ điều phối lo hạn giờ, thử lại một lần và ghi nhật ký vào `AgentRun`, `AgentStep`.
- **Ranh giới**: agent không được có đường nào tới bot, tài khoản MT5, sổ lệnh hay Telegram. `tests/agents.test.ts` đi theo từng dòng import để canh điều này.
- **Không nhìn trước tương lai**: mọi nến đều đi qua `closedBy` trong `data/frames.ts`. `tests/no-future.test.ts` chạy 250 ngày, mỗi ngày hai lần, một lần như máy chủ đang sống lúc đó và một lần khi kho đã có cả tương lai. Hai lần phải giống nhau từng chữ.

## Chấm mô hình

Module `apps/api/src/evaluation` cho mọi mô hình thi trên cùng một kho nến (05/2012 tới 3/12/2026), rồi dùng bản đang chạy để đoán phiên tới giá đi rộng bao nhiêu. Kết quả ở trang Mô hình và trong bảng `EvalRun`.

- **Ba tập** (`split.ts`): học tới hết 2019, xác thực 2020–2022, kiểm thử từ 2023, giữa hai tập bỏ trống 22 phiên. Đừng đổi các mốc này, đổi là thành đề thi khác và điểm cũ mới không so được nữa.
- **Thước đo** (`metrics.ts`): MAE và RMSE cho dự báo, R, profit factor và sụt vốn cho luật giao dịch. Con số nào cũng đứng cạnh một cách đoán đơn giản: ADR 14, hoặc giá phá cạnh nào thì theo cạnh đó.
- **Dò rò rỉ** (`probes.ts`): cắt bỏ tương lai, xáo trộn dữ liệu, và điểm đẹp khó tin. Không qua thì trang Mô hình chỉ hiện lý do, không hiện điểm hay dự báo. `cheats.ts` có tám mô hình cố tình nhìn trước tương lai, lần chấm nào cũng cho chạy qua bộ dò trước, sót một kẻ là cả lượt bị bỏ.
- **Đếm số lần mở tập kiểm thử** (`judge.ts`): mỗi công thức được xem điểm kiểm thử là một lần, khả năng may rủi được nhân với số lần đó. Luật phiên Mỹ mang sẵn 1.100 lần vì được chọn sau ngần ấy cách thử trên cùng dữ liệu.
- **Thêm bản mới**: viết một `Forecaster` hay `Rule` rồi thêm vào `MODELS` trong `registry.ts`, máy chủ tự chấm bản nào chưa có điểm. Chỉ được chọn cách làm bằng dữ liệu trước 2023, và phải ghi đã thử bao nhiêu cách vào `tried`. Đừng sửa bản cũ: `tests/evaluation.test.ts` ghim dấu vân tay của từng bản.
- **Luật phiên Mỹ** được chấm bằng chính các hàm trong `daily/us-open.ts` mà app chạy mỗi ngày, không có bản chép thứ hai.

## Giám sát và lịch sử

`apps/api/src/monitor/` canh sáu chuyện mỗi phút: dữ liệu nến, nguồn giá và tin, AI, lượt phân tích, mô hình, mức sụt vốn của tài khoản MT5. `checks.ts` là hàm thuần quyết định có sự cố hay không và khi nào thì nhắn, `monitor.service.ts` ghi vào bảng `HealthEvent` và gửi Telegram. Mỗi sự cố nhắn đúng một lần, kể cả khi máy chủ khởi động lại; những sự cố đã nhắn nằm ở AppSetting `monitor:sent`. Từ nửa đêm tới 7 giờ sáng chỉ nhắn chuyện nặng. Sự cố của riêng một người có mã bắt đầu bằng `rieng:<mã người dùng>:` và không ai khác đọc được.

Phanh chung nằm ở `evaluation/brake.ts`: từ 20 lần chạy thật trở lên mà kém hơn cách đơn giản tới mức khó đổ cho xui thì ngừng. Mô hình biên độ bị phanh thì giấu dự báo, phần nhận định bị phanh thì báo cáo kèm lời nhắc. Luật phiên Mỹ giữ phanh riêng như cũ.

`agents/score.ts` và `agents/history.service.ts` tự chấm báo cáo: so giá lúc viết với giá đúng giờ đó 1, 3 và 5 phiên sau, ghi vào các cột `ret1`, `ret3`, `ret5`, `outcome` có sẵn của `AnalysisReport`. Mỗi phiên chỉ tính bài đầu tiên. Không có bảng mới.

## Giao diện và Cài đặt

Menu có mười khu, khai báo ở `apps/web/src/lib/nav.ts`. Khu có nhiều trang thì các trang hiện thành hàng tab ở đầu màn hình. Địa chỉ các trang cũ giữ nguyên.

- **Khung chung**: mọi trang dùng `components/Page.tsx`, lấy thẻ, nút, biểu tượng và trạng thái từ `components/ui.tsx`. Số liệu đi qua `useLoad` và `Loaded` để luôn có đủ đang tải, trống, lỗi, số cũ. Bấm nút thì dùng `useAction` để lỗi được nói ra. Không dùng emoji.
- **Trang Cài đặt** (`/settings`, `apps/api/src/settings/`): một đường dẫn `GET /api/settings` gom tình trạng của tám mục. Việc đổi vẫn do từng phần tự làm. Khoá API chỉ nói đã đặt, chưa đặt hoặc đang lỗi, không trả về dù chỉ vài ký tự (`common/key-book.ts`).
- **Token bot Telegram** được mã hoá bằng khoá suy ra từ `JWT_SECRET` trước khi vào database (`common/secret.ts`). Token lưu từ trước tự đổi sang bản mã ở lần đọc đầu tiên.
- **Nhật ký lỗi** (`common/error-book.ts`) giữ 60 loại lỗi gần nhất trong RAM. Mọi dòng đều qua `scrub()` để xoá khoá, mật khẩu, email. Thêm biến bí mật mới trên Render thì thêm tên vào `SECRETS`.

## AI Trader

`ai/ai.service.ts` chỉ ghép các phần và hẹn giờ. Việc thật nằm ở `chat-desk.ts` (hỏi đáp), `thesis-desk.ts` và `thesis-lab.ts` (luận điểm và phần kiểm chứng), `setup-maker.ts` và `setup-watch.ts` (tạo và theo dõi setup), `journal-insights.ts`, `usage-book.ts`, `market-context.ts`.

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
