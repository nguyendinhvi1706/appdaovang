//+------------------------------------------------------------------+
//| AppDaoVang_BotDCA.mq5                                            |
//| Bot DCA vàng có giới hạn lỗ, điều khiển từ màn hình Bot của app. |
//| CHỈ CHẠY TÀI KHOẢN DEMO. Tài khoản thật bị từ chối.              |
//|                                                                  |
//| Luật: mở rổ theo xu hướng 20 ngày, giá đi ngược thì vào thêm,    |
//| chốt cả rổ khi giá vượt giá trung bình một khoảng. Mọi lệnh đều  |
//| có SL chung đặt sẵn trên sàn, nên lỗ một rổ được biết trước.     |
//|                                                                  |
//| Trước khi chạy: Tools > Options > Expert Advisors, tick          |
//| "Allow WebRequest for listed URL" và thêm địa chỉ:               |
//| https://appdaovang-api-olkp.onrender.com                         |
//| Trong Strategy Tester bot tự chạy bằng thông số ở tab Inputs.    |
//+------------------------------------------------------------------+
#property copyright "AppDaoVang"
#property version   "1.00"
#property description "Bot DCA có giới hạn lỗ, điều khiển từ AppDaoVang. Chỉ chạy tài khoản demo."

#include <Trade/Trade.mqh>

input string InpKey      = "";    // Key lấy trong app (tab Tài khoản)
input double InpRuiRo    = 5.0;   // Lỗ tối đa một rổ (% vốn)
input int    InpSoLenh   = 3;     // Số lệnh tối đa trong rổ
input double InpNhanLot  = 1.0;   // Hệ số nhân lot lệnh sau
input double InpBuoc     = 4.0;   // Khoảng cách lệnh (x biên độ trung bình 1 giờ)
input double InpChotLoi  = 1.0;   // Chốt lời tính từ giá trung bình (x khoảng cách)
input int    InpHuong    = 0;     // 0 = theo xu hướng, 1 = chỉ mua, 2 = chỉ bán
input double InpSpread   = 0.50;  // Không mở rổ khi spread lớn hơn (USD)

#define DIA_CHI     "https://appdaovang-api-olkp.onrender.com"
#define MAGIC       23122028
#define MAT_APP_MS  600000   // mất liên lạc với app quá 10 phút thì không mở rổ mới
#define LENH_MAX    8
#define SK_MAX      60       // số dòng nhật ký chờ gửi
#define DIEM_MAX    60       // số điểm giá chờ gửi

enum TRANG_THAI { DUNG = 0, TAM_DUNG = 1, DANG_CHAY = 2 };

CTrade     g_trade;
string     g_key = "";
bool       g_tester = false;
TRANG_THAI g_tt = DUNG;
string     g_lyDo = "Chưa bấm Chạy";

// Cài đặt đang dùng
double g_rr = 0, g_nhan = 1, g_buocAtr = 0, g_tpX = 0, g_spr = 0;
int    g_max = 1, g_kieu = 0;

// Phiên hiện tại (thắng/thua đếm theo rổ)
long   g_batDau = 0;
double g_vonDau = 0, g_daChot = 0, g_phiSpread = 0, g_hoaHong = 0;
int    g_thang = 0, g_thua = 0;

// Rổ đang mở
int    g_huong = 0;        // 1 = mua, -1 = bán, 0 = không có rổ
int    g_dem = 0;          // số lệnh đã vào trong rổ
int    g_roMax = 0;        // số lệnh tối đa, giữ nguyên tới hết rổ
double g_goc = 0;          // giá vào lệnh đầu
double g_buoc = 0;         // khoảng cách lệnh (USD)
double g_lot0 = 0, g_roNhan = 1, g_roTpX = 1;
double g_slRo = 0, g_tpRo = 0, g_tbRo = 0;
double g_chotTruocRo = 0;  // lãi/lỗ đã chốt trước khi mở rổ
double g_loMax = 0;        // lỗ dự tính nếu chạm SL
long   g_choVao = 0, g_choDong = 0, g_choSua = 0;
bool   g_dongHet = false;
ulong  g_lechTu = 0;         // từ lúc nào số lệnh trên sàn khác với số lệnh của rổ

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
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE) != ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
     {
      Print("Bot DCA cần tài khoản loại Hedging.");
      return(INIT_FAILED);
     }
   g_key = InpKey;
   StringTrimLeft(g_key);
   StringTrimRight(g_key);
   StringToUpper(g_key);

   DatCaiDat(InpRuiRo, InpSoLenh, InpNhanLot, InpBuoc, InpChotLoi, InpHuong, InpSpread);
   g_trade.SetExpertMagicNumber(MAGIC);
   g_trade.SetDeviationInPoints(100);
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
      DocLai();
      if(StringLen(g_key) == 0)
         Comment("AppDaoVang DCA: chưa có key. Nhấn F7 > Inputs rồi dán key lấy trong app.");
      EventSetMillisecondTimer(500);
     }
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
   LuuLai();
   if(!g_tester && DemLenh() > 0)
      Print("Bot đã gỡ khi rổ còn mở. SL và TP vẫn có trên máy chủ sàn; gắn lại bot để quản lý tiếp.");
  }

// Mọi cài đặt đều bị ép vào giới hạn, dù app gửi gì
void DatCaiDat(double rr, int soLenh, double nhan, double buoc, double tp, int kieu, double spr)
  {
   g_rr      = MathMax(0.5, MathMin(10.0, rr));
   g_max     = (int)MathMax(1, MathMin(LENH_MAX, soLenh));
   g_nhan    = MathMax(1.0, MathMin(2.0, nhan));
   g_buocAtr = MathMax(0.5, MathMin(8.0, buoc));
   g_tpX     = MathMax(0.2, MathMin(3.0, tp));
   g_kieu    = (kieu == 1 || kieu == 2) ? kieu : 0;
   g_spr     = MathMax(0.05, MathMin(3.0, spr));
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
   g_chotTruocRo = 0;
   g_tt = DANG_CHAY;
   g_lyDo = "Chờ điều kiện mở rổ";
   GhiSuKien("INFO", "", 0, 0, 0, 0, "Bắt đầu phiên mới");
   LuuLai();
  }

//+------------------------------------------------------------------+
//| Nhớ trạng thái qua lần khởi động lại MT5, vì một rổ có thể kéo   |
//| dài nhiều ngày                                                   |
//+------------------------------------------------------------------+
string Ten(const string k)
  {
   return("ADVDCA_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + _Symbol + "_" + k);
  }

void Luu(const string k, const double v)
  {
   GlobalVariableSet(Ten(k), v);
  }

double Doc(const string k)
  {
   string t = Ten(k);
   return(GlobalVariableCheck(t) ? GlobalVariableGet(t) : 0.0);
  }

void LuuLai()
  {
   if(g_tester)
      return;
   Luu("tt", (double)(int)g_tt);
   Luu("rr", g_rr);
   Luu("max", g_max);
   Luu("nhan", g_nhan);
   Luu("batr", g_buocAtr);
   Luu("tpx", g_tpX);
   Luu("kieu", g_kieu);
   Luu("spr", g_spr);
   Luu("bd", (double)g_batDau);
   Luu("von", g_vonDau);
   Luu("chot", g_daChot);
   Luu("phi", g_phiSpread);
   Luu("hh", g_hoaHong);
   Luu("thang", g_thang);
   Luu("thua", g_thua);
   Luu("huong", g_huong);
   Luu("dem", g_dem);
   Luu("romax", g_roMax);
   Luu("goc", g_goc);
   Luu("buoc", g_buoc);
   Luu("lot0", g_lot0);
   Luu("ronhan", g_roNhan);
   Luu("rotpx", g_roTpX);
   Luu("slro", g_slRo);
   Luu("tpro", g_tpRo);
   Luu("tbro", g_tbRo);
   Luu("truoc", g_chotTruocRo);
   Luu("lomax", g_loMax);
   GlobalVariablesFlush();
  }

void DocLai()
  {
   if(!GlobalVariableCheck(Ten("tt")))
      return;
   DatCaiDat(Doc("rr"), (int)Doc("max"), Doc("nhan"), Doc("batr"), Doc("tpx"), (int)Doc("kieu"), Doc("spr"));
   int tt = (int)Doc("tt");
   g_batDau = (long)Doc("bd");
   g_vonDau = Doc("von");
   g_daChot = Doc("chot");
   g_phiSpread = Doc("phi");
   g_hoaHong = Doc("hh");
   g_thang = (int)Doc("thang");
   g_thua = (int)Doc("thua");
   g_huong = (int)Doc("huong");
   g_dem = (int)Doc("dem");
   g_roMax = (int)Doc("romax");
   g_goc = Doc("goc");
   g_buoc = Doc("buoc");
   g_lot0 = Doc("lot0");
   g_roNhan = Doc("ronhan");
   g_roTpX = Doc("rotpx");
   g_slRo = Doc("slro");
   g_tpRo = Doc("tpro");
   g_tbRo = Doc("tbro");
   g_chotTruocRo = Doc("truoc");
   g_loMax = Doc("lomax");
   g_tt = (tt == 2) ? DANG_CHAY : (tt == 1) ? TAM_DUNG : DUNG;
   if(g_tt != DUNG)
     {
      g_lyDo = "MT5 vừa khởi động lại, chạy tiếp phiên cũ";
      GhiSuKien("INFO", "", 0, 0, 0, 0, g_lyDo);
     }
  }

//+------------------------------------------------------------------+
void OnTick()
  {
   MqlTick t;
   if(!SymbolInfoTick(_Symbol, t) || t.bid <= 0 || t.ask <= 0)
      return;
   int mo = DemLenh();
   if(g_huong != 0)
     {
      if(mo == g_dem)
         g_lechTu = 0;
      else if(g_lechTu == 0)
         g_lechTu = GetTickCount64();
      // Sàn báo lệnh chậm một nhịp, nên chờ 2 giây trước khi kết luận
      bool lech = (g_lechTu != 0 && (g_tester || GetTickCount64() - g_lechTu > 2000));
      if(g_dongHet || g_tt == DUNG)
        {
         if(mo > 0)
            DongTatCa(t);
         else if(lech)
            KetThucRo();
        }
      else if(mo == 0)
        {
         if(lech)
            KetThucRo();
        }
      else if(mo < g_dem)
        {
         if(lech)
            DongTatCa(t);            // SL/TP đã đóng một phần thì đóng nốt phần còn lại
        }
      else
        {
         QuanLyRo(t);
         return;
        }
     }
   else if(mo > 0)
      DongTatCa(t);                  // lệnh lạc không thuộc rổ nào
   if(g_huong == 0 && DemLenh() == 0 && g_tt == DANG_CHAY)
      MoRo(t);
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
//| Mở rổ mới                                                        |
//+------------------------------------------------------------------+
// Biên độ trung bình của 24 nến 1 giờ đã đóng
double BienDoGio()
  {
   MqlRates r[];
   if(CopyRates(_Symbol, PERIOD_H1, 1, 24, r) != 24)
      return(0.0);
   double tong = 0;
   for(int i = 0; i < 24; i++)
      tong += r[i].high - r[i].low;
   return(tong / 24.0);
  }

// So giá đóng hôm qua với 20 ngày giao dịch trước đó (bỏ nến cuối tuần)
int XuHuong()
  {
   MqlRates r[];
   int n = CopyRates(_Symbol, PERIOD_D1, 1, 40, r);
   double moi = 0;
   int dem = 0;
   for(int i = n - 1; i >= 0; i--)
     {
      int thu = (int)(((long)r[i].time / 86400 + 4) % 7);
      if(thu == 0 || thu == 6)
         continue;
      if(dem == 0)
         moi = r[i].close;
      if(dem == 20)
         return(moi > r[i].close ? 1 : moi < r[i].close ? -1 : 0);
      dem++;
     }
   return(0);
  }

double LotThu(const double lot0, const double nhan, const int i)
  {
   return(ChuanLot(lot0 * MathPow(nhan, i)));
  }

// Số tiền mất nếu cả rổ khớp đủ lệnh rồi chạm SL
double LoNeuChamSL(const double lot0, const double buoc)
  {
   double tong = 0;
   for(int i = 0; i < g_max; i++)
      tong += DoiTien((g_max - i) * buoc, LotThu(lot0, g_nhan, i));
   return(tong);
  }

void MoRo(const MqlTick &t)
  {
   if(t.time_msc < g_choVao)
      return;
   g_choVao = t.time_msc + 1000;
   if(!g_tester)
     {
      if(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) == 0 || MQLInfoInteger(MQL_TRADE_ALLOWED) == 0)
        {
         g_lyDo = "Nút Algo Trading trong MT5 đang tắt";
         return;
        }
      if(GetTickCount64() - g_guiDuoc > MAT_APP_MS)
        {
         g_lyDo = "Mất liên lạc với app, không mở rổ mới";
         return;
        }
     }
   int gio = (int)(((long)t.time % 86400) / 3600);
   if(gio >= 21 || gio < 1)
     {
      g_lyDo = "Nghỉ lúc giao phiên (21h đến 1h giờ sàn)";
      return;
     }
   if(t.ask - t.bid > g_spr + _Point / 2)
     {
      g_lyDo = "Spread " + DoubleToString(t.ask - t.bid, 2) + " cao hơn mức cho phép " + DoubleToString(g_spr, 2);
      return;
     }
   int huong = (g_kieu == 1) ? 1 : (g_kieu == 2) ? -1 : XuHuong();
   double buoc = BienDoGio() * g_buocAtr;
   if(huong == 0 || buoc <= 0)
     {
      g_lyDo = "Đang chờ MT5 tải đủ nến ngày và nến giờ";
      return;
     }

   double von = AccountInfoDouble(ACCOUNT_EQUITY);
   double choPhep = von * g_rr / 100.0;
   double nho = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN);
   double nac = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP);
   double loNho = LoNeuChamSL(nho, buoc);
   if(loNho > choPhep || loNho <= 0 || nac <= 0)
     {
      g_lyDo = "Vốn chưa đủ: rổ nhỏ nhất có thể lỗ " + DoubleToString(loNho, 0) + ", vượt mức " + DoubleToString(g_rr, 1) +
               "% (" + DoubleToString(choPhep, 0) + "). Giảm khoảng cách hoặc số lệnh";
      return;
     }
   double lot0 = ChuanLot(nho * choPhep / loNho);
   while(lot0 > nho && LoNeuChamSL(lot0, buoc) > choPhep)
      lot0 = NormalizeDouble(lot0 - nac, 2);

   double tongLot = 0;
   for(int i = 0; i < g_max; i++)
      tongLot += LotThu(lot0, g_nhan, i);
   double kyQuy = 0;
   if(!OrderCalcMargin(huong > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, tongLot, t.ask, kyQuy) ||
      kyQuy > AccountInfoDouble(ACCOUNT_MARGIN_FREE) * 0.5)
     {
      g_lyDo = "Không đủ ký quỹ cho cả rổ " + DoubleToString(tongLot, 2) + " lot";
      return;
     }

   double gia = (huong > 0) ? t.ask : t.bid;
   g_buoc = buoc;
   g_roMax = g_max;
   g_roNhan = g_nhan;
   g_roTpX = g_tpX;
   g_lot0 = lot0;
   g_loMax = LoNeuChamSL(lot0, buoc);
   g_slRo = NormalizeDouble(gia - huong * g_max * buoc, _Digits);
   g_tpRo = NormalizeDouble(gia + huong * g_tpX * buoc, _Digits);
   g_chotTruocRo = g_daChot;
   g_dem = 0;
   if(!VaoLenh(t, huong))
     {
      g_choVao = t.time_msc + 10000;
      return;
     }
   g_goc = gia;
   g_huong = huong;
   g_dongHet = false;
   g_lechTu = 0;
   TinhTrungBinh();
   g_lyDo = MoTaRo();
   LuuLai();
  }

string MoTaRo()
  {
   return(string(g_huong > 0 ? "Rổ mua " : "Rổ bán ") + IntegerToString(g_dem) + "/" + IntegerToString(g_roMax) + " lệnh");
  }

bool VaoLenh(const MqlTick &t, const int huong)
  {
   double lot = LotThu(g_lot0, g_roNhan, g_dem);
   ulong dau = GetTickCount64();
   bool ok = (huong > 0) ? g_trade.Buy(lot, _Symbol, 0.0, g_slRo, g_tpRo, "ADVDCA")
                         : g_trade.Sell(lot, _Symbol, 0.0, g_slRo, g_tpRo, "ADVDCA");
   int ms = (int)(GetTickCount64() - dau);
   uint ma = g_trade.ResultRetcode();
   if(!ok || (ma != TRADE_RETCODE_DONE && ma != TRADE_RETCODE_PLACED))
     {
      g_lyDo = "Sàn từ chối lệnh, mã " + IntegerToString((long)ma);
      GhiSuKien("INFO", "", 0, 0, 0, 0, g_lyDo);
      return(false);
     }
   g_dem++;
   g_phiSpread += DoiTien(t.ask - t.bid, lot);
   double khop = g_trade.ResultPrice();
   GhiSuKien("OPEN", huong > 0 ? "BUY" : "SELL", lot, khop > 0 ? khop : (huong > 0 ? t.ask : t.bid), 0, ms, "");
   return(true);
  }

//+------------------------------------------------------------------+
//| Vào thêm lệnh, giữ SL và TP chung cho cả rổ                      |
//+------------------------------------------------------------------+
void TinhTrungBinh()
  {
   double lot = 0, tien = 0;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(!CuaBot(i))
         continue;
      double v = PositionGetDouble(POSITION_VOLUME);
      lot  += v;
      tien += v * PositionGetDouble(POSITION_PRICE_OPEN);
     }
   if(lot <= 0)
      return;
   g_tbRo = tien / lot;
   g_tpRo = NormalizeDouble(g_tbRo + g_huong * g_roTpX * g_buoc, _Digits);
  }

void QuanLyRo(const MqlTick &t)
  {
   TinhTrungBinh();
   if(g_dem < g_roMax && t.time_msc >= g_choVao)
     {
      double ke = g_goc - g_huong * g_dem * g_buoc;
      double gia = (g_huong > 0) ? t.ask : t.bid;
      double raGia = (g_huong > 0) ? t.bid : t.ask;
      if((gia - ke) * g_huong <= 0 && (raGia - g_slRo) * g_huong > g_buoc * 0.1)
        {
         if(VaoLenh(t, g_huong))
           {
            TinhTrungBinh();
            LuuLai();
           }
         else
            g_choVao = t.time_msc + 5000;
        }
     }
   if(g_tt == TAM_DUNG)
      g_lyDo = "Không mở rổ mới, rổ đang mở vẫn được quản lý";
   else
      g_lyDo = MoTaRo();

   if(t.time_msc < g_choSua)
      return;
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      if(!CuaBot(i))
         continue;
      if(MathAbs(PositionGetDouble(POSITION_TP) - g_tpRo) > _Point / 2 || MathAbs(PositionGetDouble(POSITION_SL) - g_slRo) > _Point / 2)
         if(!g_trade.PositionModify((ulong)PositionGetInteger(POSITION_TICKET), g_slRo, g_tpRo))
           {
            g_choSua = t.time_msc + 2000;
            break;
           }
     }
  }

void KetThucRo()
  {
   double kq = g_daChot - g_chotTruocRo;
   if(kq > 0)
      g_thang++;
   else
      g_thua++;
   GhiSuKien("INFO", "", 0, 0, 0, 0, "Đóng rổ " + IntegerToString(g_dem) + " lệnh, kết quả " + DoubleToString(kq, 2));
   g_huong = 0;
   g_dem = 0;
   g_tbRo = 0;
   g_dongHet = false;
   g_lechTu = 0;
   if(g_tt == DANG_CHAY)
      g_lyDo = "Chờ điều kiện mở rổ";
   LuuLai();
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
   g_daChot  += rong;
   g_hoaHong -= phi;
   GhiSuKien("CLOSE", buy ? "BUY" : "SELL", lot, giaRa, rong, 0, "");
  }

double OnTester()
  {
   int n = g_thang + g_thua;
   if(n == 0)
      return(0.0);
   Print(StringFormat("Rổ: %d | Thắng %.1f%% | Lãi/lỗ ròng %.2f | Phí spread ước tính %.2f | Hoa hồng %.2f",
                      n, 100.0 * g_thang / n, g_daChot, g_phiSpread, g_hoaHong));
   return(g_daChot);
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

   string s = "{\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\",\"kind\":\"DCA\",\"symbol\":" + Chu(_Symbol);
   s += ",\"server\":" + Chu(AccountInfoString(ACCOUNT_SERVER)) + ",\"currency\":" + Chu(AccountInfoString(ACCOUNT_CURRENCY));
   s += ",\"digits\":" + IntegerToString(_Digits);
   s += ",\"demo\":" + DungSai(AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO);
   s += ",\"algo\":" + DungSai(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0 && MQLInfoInteger(MQL_TRADE_ALLOWED) != 0);
   s += ",\"run\":" + IntegerToString(g_run) + ",\"state\":\"" + tt + "\",\"note\":" + Chu(g_lyDo);
   s += ",\"lastCmd\":" + IntegerToString(g_lenhCuoi);
   s += ",\"config\":{\"risk\":" + So(g_rr) + ",\"max\":" + IntegerToString(g_max) + ",\"mult\":" + So(g_nhan);
   s += ",\"step\":" + So(g_buocAtr) + ",\"tp\":" + So(g_tpX) + ",\"mode\":" + IntegerToString(g_kieu) + ",\"spread\":" + So(g_spr) + "}";
   if(g_huong != 0)
     {
      s += ",\"basket\":{\"side\":" + string(g_huong > 0 ? "\"BUY\"" : "\"SELL\"") + ",\"count\":" + IntegerToString(g_dem);
      s += ",\"max\":" + IntegerToString(g_roMax) + ",\"avg\":" + So(g_tbRo, _Digits) + ",\"tp\":" + So(g_tpRo, _Digits);
      s += ",\"sl\":" + So(g_slRo, _Digits) + ",\"next\":" + So(g_dem < g_roMax ? g_goc - g_huong * g_dem * g_buoc : 0, _Digits);
      s += ",\"loss\":" + So(g_loMax) + "}";
     }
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
      Print("AppDaoVang DCA: đã nối với app.");
   g_daNoi = true;
   g_loi = 0;
   g_guiDuoc = GetTickCount64();
   XoaDaGui(idDaGui);
   string traLoi = CharArrayToString(ketQua, 0, WHOLE_ARRAY, CP_UTF8);
   NhanLenh(traLoi);
   string ten = (g_tt == DANG_CHAY) ? "ĐANG CHẠY" : (g_tt == TAM_DUNG) ? "TẠM DỪNG" : "ĐÃ DỪNG";
   Comment("AppDaoVang DCA: ", ten, " | ", g_lyDo, "\nĐiều khiển trong app, tab Bot");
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
      Print("AppDaoVang DCA: ", chu);
   g_loi = m;
   Comment("AppDaoVang DCA: ", chu);
  }

// Lệnh dạng: id|RUN|rủi ro|số lệnh|nhân lot|khoảng cách|chốt lời|hướng|spread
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
   DatCaiDat(StringToDouble(phan[2]), (int)StringToInteger(phan[3]), StringToDouble(phan[4]), StringToDouble(phan[5]),
             StringToDouble(phan[6]), (int)StringToInteger(phan[7]), StringToDouble(phan[8]));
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
         g_huong = 0;
         BatDauPhien();
        }
      else if(g_tt == TAM_DUNG)
        {
         g_tt = DANG_CHAY;
         g_lyDo = "Chạy tiếp";
         GhiSuKien("INFO", "", 0, 0, 0, 0, g_lyDo);
        }
     }
   else if(lenh == "PAUSE" && g_tt == DANG_CHAY)
     {
      g_tt = TAM_DUNG;
      g_lyDo = "Không mở rổ mới, rổ đang mở vẫn được quản lý";
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Tạm dừng");
     }
   else if(lenh == "STOP" && g_tt != DUNG)
     {
      g_tt = DUNG;
      g_dongHet = true;
      g_lyDo = "Bạn đã bấm Dừng";
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Dừng và đóng hết lệnh");
      MqlTick t;
      if(SymbolInfoTick(_Symbol, t))
         DongTatCa(t);
     }
   else if(lenh == "CONFIG")
      GhiSuKien("INFO", "", 0, 0, 0, 0, "Đã đổi cài đặt, áp dụng từ rổ sau");
   LuuLai();
   g_guiCuoi = 1;                     // gửi lại ngay để app thấy trạng thái mới
  }
//+------------------------------------------------------------------+
