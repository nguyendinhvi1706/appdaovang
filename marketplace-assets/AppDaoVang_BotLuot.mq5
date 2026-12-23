//+------------------------------------------------------------------+
//| AppDaoVang_BotLuot.mq5                                           |
//| Bot lướt nhanh XAUUSD, điều khiển từ màn hình Bot của AppDaoVang.|
//| CHỈ CHẠY TÀI KHOẢN DEMO. Tài khoản thật bị từ chối.              |
//|                                                                  |
//| Trước khi chạy: Tools > Options > Expert Advisors, tick          |
//| "Allow WebRequest for listed URL" và thêm địa chỉ:               |
//| https://appdaovang-api-olkp.onrender.com                         |
//| Trong Strategy Tester bot tự chạy bằng thông số ở tab Inputs.    |
//+------------------------------------------------------------------+
#property copyright "AppDaoVang"
#property version   "1.00"
#property description "Bot lướt nhanh, điều khiển từ AppDaoVang. Chỉ chạy tài khoản demo."

#include <Trade/Trade.mqh>

input string InpKey       = "";    // Key lấy trong app (tab Tài khoản)
input double InpLot       = 0.05;  // Khối lượng mỗi lệnh
input int    InpSoLenh    = 3;     // Số lệnh mở cùng lúc
input double InpLoPhien   = 3.0;   // Lỗ tối đa mỗi phiên (%)
input int    InpKieu      = 0;     // 0 = theo đà, 1 = ngược đà
input double InpChotLoi   = 0.15;  // Chốt lời (USD giá)
input double InpCatLo     = 0.60;  // Cắt lỗ (USD giá)
input double InpSpread    = 0.30;  // Không vào khi spread lớn hơn (USD)

#define DIA_CHI     "https://appdaovang-api-olkp.onrender.com"
#define MAGIC       23122027
#define CUA_SO_MS   3000     // đo đà giá trong 3 giây
#define BIEN_DO     0.20     // giá phải chạy tối thiểu (USD)
#define GIAN_CACH   1000     // ms giữa 2 lần vào lệnh
#define GIU_TOI_DA  20000    // ms giữ lệnh tối đa
#define MAT_APP_MS  120000   // mất liên lạc với app quá 2 phút thì ngừng vào lệnh
#define TICK_MAX    2048
#define SK_MAX      60       // số dòng nhật ký chờ gửi
#define DIEM_MAX    60       // số điểm giá chờ gửi

enum TRANG_THAI { DUNG = 0, TAM_DUNG = 1, DANG_CHAY = 2 };

CTrade     g_trade;
string     g_key = "";
bool       g_tester = false;
TRANG_THAI g_tt = DUNG;
string     g_lyDo = "Chưa bấm Chạy";

// Cài đặt đang dùng
double g_lot = 0, g_lo = 0, g_tp = 0, g_sl = 0, g_spr = 0;
int    g_max = 1, g_kieu = 0;

// Phiên hiện tại
long   g_batDau = 0;
double g_vonDau = 0, g_daChot = 0, g_phiSpread = 0, g_hoaHong = 0;
int    g_thang = 0, g_thua = 0;

// Tick gần đây
double g_gia[TICK_MAX];
long   g_tg[TICK_MAX];
int    g_dau = 0, g_dem = 0;
long   g_vaoCuoi = 0, g_choVao = 0, g_choDong = 0;

// Chờ gửi lên app
string g_sk[SK_MAX];
long   g_skId[SK_MAX];
int    g_soSk = 0;
long   g_idSk = 0;
double g_diem[DIEM_MAX];
long   g_diemTg[DIEM_MAX];
int    g_soDiem = 0;
long   g_run = 0;
long   g_lenhCuoi = 0;
ulong  g_guiCuoi = 0, g_guiDuoc = 0;
int    g_loi = 0;
bool   g_daNoi = false;
long   g_gocMs = 0;             // mốc giờ UTC (ms) để đồng hồ luôn tăng đều
ulong  g_gocTick = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   g_tester = (MQLInfoInteger(MQL_TESTER) != 0);
   if(!g_tester && AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_DEMO)
     {
      Print("Bot này chỉ chạy tài khoản DEMO nên đã dừng.");
      return(INIT_FAILED);
     }
   g_key = InpKey;
   StringTrimLeft(g_key);
   StringTrimRight(g_key);
   StringToUpper(g_key);

   DatCaiDat(InpLot, InpSoLenh, InpLoPhien, InpKieu, InpChotLoi, InpCatLo, InpSpread);
   g_trade.SetExpertMagicNumber(MAGIC);
   g_trade.SetDeviationInPoints(50);
   g_trade.SetTypeFillingBySymbol(_Symbol);
   g_trade.LogLevel(LOG_LEVEL_ERRORS);
   g_run = (long)TimeLocal();
   g_gocMs = (long)TimeGMT() * 1000;
   g_gocTick = GetTickCount64();
   g_guiDuoc = GetTickCount64();

   if(g_tester)
      BatDauPhien();
   else
     {
      if(StringLen(g_key) == 0)
         Comment("AppDaoVang Bot: chưa có key. Nhấn F7 > Inputs rồi dán key lấy trong app.");
      EventSetMillisecondTimer(500);
     }
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
   if(!g_tester && DemLenh() > 0)
      Print("Bot đã gỡ khi còn lệnh mở. Các lệnh vẫn có SL và TP trên máy chủ sàn.");
  }

// Mọi cài đặt đều bị ép vào giới hạn, dù app gửi gì
void DatCaiDat(double lot, int soLenh, double lo, int kieu, double tp, double sl, double spr)
  {
   g_lot  = MathMax(0.01, MathMin(1.0, lot));
   g_max  = (int)MathMax(1, MathMin(5, soLenh));
   g_lo   = MathMax(0.5, MathMin(20.0, lo));
   g_kieu = (kieu == 1) ? 1 : 0;
   g_tp   = MathMax(0.05, MathMin(5.0, tp));
   g_sl   = MathMax(0.10, MathMin(10.0, sl));
   g_spr  = MathMax(0.05, MathMin(2.0, spr));
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) != ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      g_max = 1;
  }

void BatDauPhien()
  {
   g_batDau = (long)TimeGMT();
   g_vonDau = AccountInfoDouble(ACCOUNT_EQUITY);
   g_daChot = 0;
   g_phiSpread = 0;
   g_hoaHong = 0;
   g_thang = 0;
   g_thua = 0;
   g_tt = DANG_CHAY;
   g_lyDo = "Chờ tín hiệu";
   GhiSuKien("INFO", "", 0, 0, 0, 0, "Bắt đầu phiên mới");
  }

//+------------------------------------------------------------------+
void OnTick()
  {
   MqlTick t;
   if(!SymbolInfoTick(_Symbol, t) || t.bid <= 0 || t.ask <= 0)
      return;
   LuuTick(t);
   KiemTraLoPhien();
   if(g_tt == DUNG)
     {
      DongTatCa(t);
      return;
     }
   QuanLyLenh(t);
   if(g_tt == DANG_CHAY)
      TimLenh(t);
  }

void OnTimer()
  {
   LayDiemGia();
   if(StringLen(g_key) == 0)
      return;
   ulong nhip = (g_tt == DANG_CHAY) ? 2000 : 4000;
   if(g_loi != 0)
      nhip = 15000;
   if(g_guiCuoi != 0 && GetTickCount64() - g_guiCuoi < nhip)
      return;
   g_guiCuoi = GetTickCount64();
   DongBo();
  }

//+------------------------------------------------------------------+
//| Tín hiệu và vào lệnh                                             |
//+------------------------------------------------------------------+
void LuuTick(const MqlTick &t)
  {
   if(g_dem == TICK_MAX)
     {
      g_dau = (g_dau + 1) % TICK_MAX;
      g_dem--;
     }
   int cuoi = (g_dau + g_dem) % TICK_MAX;
   g_gia[cuoi] = (t.bid + t.ask) / 2.0;
   g_tg[cuoi]  = t.time_msc;
   g_dem++;
   while(g_dem > 1 && t.time_msc - g_tg[g_dau] > CUA_SO_MS)
     {
      g_dau = (g_dau + 1) % TICK_MAX;
      g_dem--;
     }
  }

void TimLenh(const MqlTick &t)
  {
   if(!g_tester)
     {
      if(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) == 0 || MQLInfoInteger(MQL_TRADE_ALLOWED) == 0)
        {
         g_lyDo = "Nút Algo Trading trong MT5 đang tắt";
         return;
        }
      if(GetTickCount64() - g_guiDuoc > MAT_APP_MS)
        {
         g_lyDo = "Mất liên lạc với app, tạm ngừng vào lệnh";
         return;
        }
     }
   double spread = t.ask - t.bid;
   if(spread > g_spr + _Point / 2)
     {
      g_lyDo = "Spread " + DoubleToString(spread, 2) + " cao hơn mức cho phép " + DoubleToString(g_spr, 2);
      return;
     }
   if(t.time_msc < g_choVao || t.time_msc - g_vaoCuoi < GIAN_CACH)
      return;
   g_lyDo = "Chờ tín hiệu";
   if(g_dem < 3)
      return;
   double chay = (t.bid + t.ask) / 2.0 - g_gia[g_dau];
   int huong = 0;
   if(chay >= BIEN_DO)
      huong = 1;
   if(chay <= -BIEN_DO)
      huong = -1;
   if(g_kieu == 1)
      huong = -huong;
   if(huong == 0)
      return;

   int soLenh = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(!CuaBot(i))
         continue;
      soLenh++;
      int h = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? 1 : -1;
      if(h != huong)
         return;                     // không ôm hai chiều cùng lúc
     }
   if(soLenh >= g_max)
      return;
   VaoLenh(t, huong);
  }

void VaoLenh(const MqlTick &t, const int huong)
  {
   double lot = ChuanLot(g_lot);
   double gia = (huong > 0) ? t.ask : t.bid;
   ENUM_ORDER_TYPE loai = (huong > 0) ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   double kyQuy = 0;
   if(!OrderCalcMargin(loai, _Symbol, lot, gia, kyQuy) || kyQuy > AccountInfoDouble(ACCOUNT_MARGIN_FREE))
     {
      g_lyDo = "Không đủ ký quỹ cho " + DoubleToString(lot, 2) + " lot";
      g_choVao = t.time_msc + 5000;
      return;
     }
   // SL và TP đặt sẵn trên máy chủ sàn, vẫn có tác dụng khi MT5 tắt hoặc mất mạng
   double xa = (double)SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point + _Point;
   double sl, tp;
   if(huong > 0)
     {
      sl = MathMin(gia - g_sl, t.bid - xa);
      tp = MathMax(gia + g_tp, t.bid + xa);
     }
   else
     {
      sl = MathMax(gia + g_sl, t.ask + xa);
      tp = MathMin(gia - g_tp, t.ask - xa);
     }
   sl = NormalizeDouble(sl, _Digits);
   tp = NormalizeDouble(tp, _Digits);

   ulong dau = GetTickCount64();
   bool ok = (huong > 0) ? g_trade.Buy(lot, _Symbol, 0.0, sl, tp, "ADV") : g_trade.Sell(lot, _Symbol, 0.0, sl, tp, "ADV");
   int ms = (int)(GetTickCount64() - dau);
   uint ma = g_trade.ResultRetcode();
   if(ok && (ma == TRADE_RETCODE_DONE || ma == TRADE_RETCODE_PLACED))
     {
      g_vaoCuoi = t.time_msc;
      g_phiSpread += DoiTien(t.ask - t.bid, lot);
      double khop = g_trade.ResultPrice();
      GhiSuKien("OPEN", huong > 0 ? "BUY" : "SELL", lot, khop > 0 ? khop : gia, 0, ms, "");
     }
   else
     {
      g_choVao = t.time_msc + 5000;
      g_lyDo = "Sàn từ chối lệnh, mã " + IntegerToString((long)ma);
      GhiSuKien("INFO", "", 0, 0, 0, 0, g_lyDo);
     }
  }

//+------------------------------------------------------------------+
//| Quản lý và đóng lệnh                                             |
//+------------------------------------------------------------------+
void QuanLyLenh(const MqlTick &t)
  {
   if(t.time_msc < g_choDong)
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(!CuaBot(i))
         continue;
      double mo = PositionGetDouble(POSITION_PRICE_OPEN);
      double lai = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? t.bid - mo : mo - t.ask;
      long giu = t.time_msc - PositionGetInteger(POSITION_TIME_MSC);
      if(lai >= g_tp - _Point / 2 || lai <= -g_sl + _Point / 2 || giu >= GIU_TOI_DA)
         Dong((ulong)PositionGetInteger(POSITION_TICKET), t);
     }
  }

void Dong(const ulong ve, const MqlTick &t)
  {
   if(!g_trade.PositionClose(ve))
      g_choDong = t.time_msc + 1000;
  }

void DongTatCa(const MqlTick &t)
  {
   if(t.time_msc < g_choDong)
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(CuaBot(i))
         Dong((ulong)PositionGetInteger(POSITION_TICKET), t);
  }

void KiemTraLoPhien()
  {
   if(g_tt == DUNG || g_vonDau <= 0)
      return;
   double loHienTai = -(g_daChot + ThaNoi());
   if(loHienTai < g_vonDau * g_lo / 100.0)
      return;
   g_tt = DUNG;
   g_lyDo = "Chạm mức lỗ tối đa " + DoubleToString(g_lo, 1) + "% của phiên, đã dừng";
   GhiSuKien("INFO", "", 0, 0, 0, 0, g_lyDo);
   Print(g_lyDo);
  }

void OnTradeTransaction(const MqlTradeTransaction &trans, const MqlTradeRequest &request, const MqlTradeResult &result)
  {
   if(trans.type != TRADE_TRANSACTION_DEAL_ADD || !HistoryDealSelect(trans.deal))
      return;
   if(HistoryDealGetString(trans.deal, DEAL_SYMBOL) != _Symbol ||
      HistoryDealGetInteger(trans.deal, DEAL_ENTRY) != DEAL_ENTRY_OUT)
      return;
   double giaRa = HistoryDealGetDouble(trans.deal, DEAL_PRICE);
   double lot   = HistoryDealGetDouble(trans.deal, DEAL_VOLUME);
   bool   buy   = (HistoryDealGetInteger(trans.deal, DEAL_TYPE) == DEAL_TYPE_SELL);
   long   id    = HistoryDealGetInteger(trans.deal, DEAL_POSITION_ID);
   if(!HistorySelectByPosition(id))
      return;
   bool cuaBot = false;
   double rong = 0, phi = 0;
   for(int i = HistoryDealsTotal() - 1; i >= 0; i--)
     {
      ulong d = HistoryDealGetTicket(i);
      if(HistoryDealGetInteger(d, DEAL_ENTRY) == DEAL_ENTRY_IN && HistoryDealGetInteger(d, DEAL_MAGIC) == MAGIC)
         cuaBot = true;
      double p = HistoryDealGetDouble(d, DEAL_COMMISSION) + HistoryDealGetDouble(d, DEAL_FEE);
      phi  += p;
      rong += p + HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP);
     }
   if(!cuaBot)
      return;
   if(rong > 0)
      g_thang++;
   else
      g_thua++;
   g_daChot  += rong;
   g_hoaHong -= phi;
   GhiSuKien("CLOSE", buy ? "BUY" : "SELL", lot, giaRa, rong, 0, "");
  }

double OnTester()
  {
   int n = g_thang + g_thua;
   if(n == 0)
      return(0.0);
   Print(StringFormat("Lệnh: %d | Thắng %.1f%% | Lãi/lỗ ròng %.2f | Phí spread ước tính %.2f | Hoa hồng %.2f | Mỗi lệnh %.3f",
                      n, 100.0 * g_thang / n, g_daChot, g_phiSpread, g_hoaHong, g_daChot / n));
   return(g_daChot / n);
  }

//+------------------------------------------------------------------+
//| Hàm phụ                                                          |
//+------------------------------------------------------------------+
bool CuaBot(const int i)
  {
   if(PositionGetTicket(i) == 0)
      return(false);
   return(PositionGetString(POSITION_SYMBOL) == _Symbol && PositionGetInteger(POSITION_MAGIC) == MAGIC);
  }

int DemLenh()
  {
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(CuaBot(i))
         n++;
   return(n);
  }

double ThaNoi()
  {
   double tong = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
      if(CuaBot(i))
         tong += PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP);
   return(tong);
  }

double ChuanLot(const double lot)
  {
   double buoc = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double v = lot;
   if(buoc > 0)
      v = MathFloor(lot / buoc + 0.0000001) * buoc;
   v = MathMax(SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN), MathMin(SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX), v));
   return(NormalizeDouble(v, 2));
  }

double DoiTien(const double khoang, const double lot)
  {
   double ts = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(ts <= 0)
      return(0.0);
   return(khoang / ts * SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE) * lot);
  }

string Chu(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", " ");
   StringReplace(s, "\n", " ");
   return("\"" + s + "\"");
  }

string So(const double v, const int le = 2)
  {
   if(!MathIsValidNumber(v))
      return("0");
   return(DoubleToString(v, le));
  }

string DungSai(const bool b)
  {
   return(b ? "true" : "false");
  }

// Giờ hiện tại, mili giây UTC
long BayGioMs()
  {
   return(g_gocMs + (long)(GetTickCount64() - g_gocTick));
  }

//+------------------------------------------------------------------+
//| Dữ liệu chờ gửi lên app                                          |
//+------------------------------------------------------------------+
void GhiSuKien(const string loai, const string chieu, const double lot, const double gia, const double lai, const int ms, const string chu)
  {
   if(g_tester)
      return;
   if(g_soSk == SK_MAX)               // đầy thì bỏ dòng cũ nhất
     {
      for(int i = 1; i < SK_MAX; i++)
        {
         g_sk[i - 1] = g_sk[i];
         g_skId[i - 1] = g_skId[i];
        }
      g_soSk--;
     }
   g_idSk++;
   g_skId[g_soSk] = g_idSk;
   g_sk[g_soSk] = "{\"id\":" + IntegerToString(g_idSk) + ",\"t\":" + IntegerToString(BayGioMs()) + ",\"kind\":\"" + loai +
                  "\",\"side\":\"" + chieu + "\",\"lots\":" + So(lot) + ",\"price\":" + So(gia, _Digits) +
                  ",\"profit\":" + So(lai) + ",\"ms\":" + IntegerToString(ms) + ",\"text\":" + Chu(chu) + "}";
   g_soSk++;
  }

void LayDiemGia()
  {
   MqlTick t;
   if(!SymbolInfoTick(_Symbol, t) || t.bid <= 0)
      return;
   if(g_soDiem > 0 && g_diem[g_soDiem - 1] == t.bid)
      return;
   if(g_soDiem == DIEM_MAX)
     {
      for(int i = 1; i < DIEM_MAX; i++)
        {
         g_diem[i - 1] = g_diem[i];
         g_diemTg[i - 1] = g_diemTg[i];
        }
      g_soDiem--;
     }
   g_diem[g_soDiem] = t.bid;
   g_diemTg[g_soDiem] = BayGioMs();
   g_soDiem++;
  }

string TaoGoi()
  {
   MqlTick t;
   SymbolInfoTick(_Symbol, t);
   string tt = "STOP";
   if(g_tt == DANG_CHAY)
      tt = "RUN";
   if(g_tt == TAM_DUNG)
      tt = "PAUSE";

   string s = "{\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\",\"symbol\":" + Chu(_Symbol);
   s += ",\"server\":" + Chu(AccountInfoString(ACCOUNT_SERVER)) + ",\"currency\":" + Chu(AccountInfoString(ACCOUNT_CURRENCY));
   s += ",\"digits\":" + IntegerToString(_Digits);
   s += ",\"demo\":" + DungSai(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
   s += ",\"algo\":" + DungSai(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0 && MQLInfoInteger(MQL_TRADE_ALLOWED) != 0);
   s += ",\"run\":" + IntegerToString(g_run) + ",\"state\":\"" + tt + "\",\"note\":" + Chu(g_lyDo);
   s += ",\"lastCmd\":" + IntegerToString(g_lenhCuoi);
   s += ",\"config\":{\"lot\":" + So(g_lot) + ",\"max\":" + IntegerToString(g_max) + ",\"lossPct\":" + So(g_lo);
   s += ",\"mode\":" + IntegerToString(g_kieu) + ",\"tp\":" + So(g_tp) + ",\"sl\":" + So(g_sl) + ",\"spread\":" + So(g_spr) + "}";
   s += ",\"start\":" + IntegerToString(g_batDau) + ",\"startEquity\":" + So(g_vonDau);
   s += ",\"closed\":" + So(g_daChot) + ",\"floating\":" + So(ThaNoi());
   s += ",\"wins\":" + IntegerToString(g_thang) + ",\"losses\":" + IntegerToString(g_thua);
   s += ",\"spreadCost\":" + So(g_phiSpread) + ",\"commission\":" + So(g_hoaHong);
   s += ",\"balance\":" + So(AccountInfoDouble(ACCOUNT_BALANCE)) + ",\"equity\":" + So(AccountInfoDouble(ACCOUNT_EQUITY));
   s += ",\"bid\":" + So(t.bid, _Digits) + ",\"ask\":" + So(t.ask, _Digits);

   string lenh = "";
   int n = 0;
   for(int i = PositionsTotal() - 1; i >= 0 && n < 10; i--)
     {
      if(!CuaBot(i))
         continue;
      lenh += (n == 0 ? "" : ",");
      lenh += "{\"ticket\":\"" + IntegerToString(PositionGetInteger(POSITION_TICKET)) + "\"";
      lenh += (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? ",\"side\":\"BUY\"" : ",\"side\":\"SELL\"";
      lenh += ",\"lots\":" + So(PositionGetDouble(POSITION_VOLUME)) + ",\"open\":" + So(PositionGetDouble(POSITION_PRICE_OPEN), _Digits);
      lenh += ",\"price\":" + So(PositionGetDouble(POSITION_PRICE_CURRENT), _Digits);
      lenh += ",\"profit\":" + So(PositionGetDouble(POSITION_PROFIT)) + ",\"time\":0}";
      n++;
     }
   string sk = "";
   for(int i = 0; i < g_soSk; i++)
      sk += (i == 0 ? "" : ",") + g_sk[i];
   string diem = "";
   for(int i = 0; i < g_soDiem; i++)
      diem += (i == 0 ? "[" : ",[") + IntegerToString(g_diemTg[i]) + "," + So(g_diem[i], _Digits) + "]";
   return(s + ",\"positions\":[" + lenh + "],\"events\":[" + sk + "],\"points\":[" + diem + "]}");
  }

//+------------------------------------------------------------------+
//| Gửi số liệu và nhận lệnh từ app                                  |
//+------------------------------------------------------------------+
void DongBo()
  {
   char duLieu[], ketQua[];
   string dauVe = "";
   long idDaGui = g_idSk;
   int dai = StringToCharArray(TaoGoi(), duLieu, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(duLieu, MathMax(0, dai - 1));
   string dau = "Content-Type: application/json\r\nX-Mt5-Key: " + g_key + "\r\n";
   ResetLastError();
   int ma = WebRequest("POST", DIA_CHI + "/api/mt5-bot/sync", dau, 4000, duLieu, ketQua, dauVe);
   if(ma != 200)
     {
      BaoLoi(ma, GetLastError());
      return;
     }
   if(!g_daNoi || g_loi != 0)
      Print("AppDaoVang Bot: đã nối với app.");
   g_daNoi = true;
   g_loi = 0;
   g_guiDuoc = GetTickCount64();
   XoaDaGui(idDaGui);
   string traLoi = CharArrayToString(ketQua, 0, WHOLE_ARRAY, CP_UTF8);
   NhanLenh(traLoi);
   string ten = (g_tt == DANG_CHAY) ? "ĐANG CHẠY" : (g_tt == TAM_DUNG) ? "TẠM DỪNG" : "ĐÃ DỪNG";
   Comment("AppDaoVang Bot: ", ten, " | ", g_lyDo, "\nĐiều khiển trong app, tab Bot");
  }

void XoaDaGui(const long idDaGui)
  {
   int giu = 0;
   for(int i = 0; i < g_soSk; i++)
     {
      if(g_skId[i] <= idDaGui)
         continue;
      g_sk[giu] = g_sk[i];
      g_skId[giu] = g_skId[i];
      giu++;
     }
   g_soSk = giu;
   if(g_soDiem > 1)                   // giữ điểm cuối để không gửi trùng giá
     {
      g_diem[0] = g_diem[g_soDiem - 1];
      g_diemTg[0] = g_diemTg[g_soDiem - 1];
      g_soDiem = 1;
     }
  }

void BaoLoi(const int ma, const int loi)
  {
   string chu = "máy chủ trả mã " + IntegerToString(ma);
   if(ma == -1 && loi == 4014)
      chu = "MT5 chưa cho phép. Tools > Options > Expert Advisors > Allow WebRequest, thêm " + DIA_CHI;
   else if(ma == -1)
      chu = "không nối được app (lỗi " + IntegerToString(loi) + "), sẽ tự thử lại";
   else if(ma == 401)
      chu = "key sai hoặc đã bị thay. Nhấn F7 > Inputs để dán lại";
   int m = (ma == -1) ? -MathMax(1, loi) : MathMax(1, ma);
   if(m != g_loi)
      Print("AppDaoVang Bot: ", chu);
   g_loi = m;
   Comment("AppDaoVang Bot: ", chu);
  }

// Lệnh dạng: id|RUN|lot|số lệnh|lỗ %|kiểu|chốt lời|cắt lỗ|spread
void NhanLenh(const string traLoi)
  {
   int a = StringFind(traLoi, "\"cmd\":\"");
   if(a < 0)
      return;
   a += 7;
   int b = StringFind(traLoi, "\"", a);
   if(b <= a)
      return;
   string phan[];
   if(StringSplit(StringSubstr(traLoi, a, b - a), '|', phan) != 9)
      return;
   long id = StringToInteger(phan[0]);
   if(id <= g_lenhCuoi)
      return;
   g_lenhCuoi = id;
   DatCaiDat(StringToDouble(phan[2]), (int)StringToInteger(phan[3]), StringToDouble(phan[4]), (int)StringToInteger(phan[5]),
             StringToDouble(phan[6]), StringToDouble(phan[7]), StringToDouble(phan[8]));
   string lenh = phan[1];
   if(lenh == "RUN")
     {
      if(g_tt == DUNG)
        {
         if(DemLenh() > 0)
           {
            GhiSuKien("INFO", "", 0, 0, 0, 0, "Đang đóng lệnh cũ, hãy bấm Chạy lại sau vài giây");
            return;
           }
         BatDauPhien();
        }
      else if(g_tt == TAM_DUNG)
        {
         g_tt = DANG_CHAY;
         g_lyDo = "Chờ tín hiệu";
         GhiSuKien("INFO", "", 0, 0, 0, 0, "Chạy tiếp");
        }
     }
   else if(lenh == "PAUSE" && g_tt == DANG_CHAY)
     {
      g_tt = TAM_DUNG;
      g_lyDo = "Không vào lệnh mới, lệnh đang mở vẫn được quản lý";
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Tạm dừng");
     }
   else if(lenh == "STOP" && g_tt != DUNG)
     {
      g_tt = DUNG;
      g_lyDo = "Bạn đã bấm Dừng";
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Dừng và đóng hết lệnh");
      MqlTick t;
      if(SymbolInfoTick(_Symbol, t))
         DongTatCa(t);
     }
   else if(lenh == "CONFIG")
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Đã đổi cài đặt");
   g_guiCuoi = 1;                     // gửi lại ngay để app thấy trạng thái mới
  }
//+------------------------------------------------------------------+
