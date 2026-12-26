//+------------------------------------------------------------------+
//| AppDaoVang_PhienMy.mq5                                           |
//| Bot "Phá vùng phiên Mỹ", đúng luật ở trang Hôm nay của app.      |
//| CHỈ CHẠY TÀI KHOẢN DEMO hoặc Strategy Tester.                    |
//|                                                                  |
//| Luật, tối đa 1 lệnh mỗi ngày:                                    |
//|  1. Giá đóng phiên trước cao hơn 100 phiên trước đó: chỉ MUA.    |
//|     Thấp hơn: chỉ BÁN.                                           |
//|  2. Đo cao nhất và thấp nhất từ 09:30 đến 10:30 giờ New York.    |
//|  3. Giá phá vùng đúng chiều thì vào. Phá ngược chiều trước thì   |
//|     bỏ cả ngày.                                                  |
//|  4. Cắt lỗ ở cạnh bên kia của vùng. Đóng lúc 16:00 New York.     |
//|     Không đặt chốt lời, không nhồi lệnh, không tăng lot.         |
//|                                                                  |
//| Nối với app (không bắt buộc): dán key vào InpKey, rồi vào Tools   |
//| > Options > Expert Advisors, tick "Allow WebRequest for listed    |
//| URL" và thêm https://appdaovang-api-olkp.onrender.com             |
//| Bot chỉ gửi kết quả lên app để so, app không điều khiển được bot. |
//|                                                                  |
//| Các con số của luật không nằm trong Inputs, để không tối ưu cho  |
//| đẹp trên quá khứ. Gắn vào biểu đồ vàng, khung nào cũng được.     |
//+------------------------------------------------------------------+
#property copyright "AppDaoVang"
#property version   "1.10"
#property description "Phá vùng phiên Mỹ theo xu hướng 100 phiên. Chỉ chạy demo và Strategy Tester."

#include <Trade/Trade.mqh>

enum DONG_HO
  {
   TU_NHAN  = 0,  // Tự nhận giờ sàn
   NY_CONG7 = 1,  // New York + 7 (đa số sàn GMT+2/+3)
   DONG_AU  = 2,  // GMT+2/+3 đổi giờ theo châu Âu
   GMT_0    = 3,  // GMT+0 quanh năm (Exness)
   GMT_2    = 4,  // GMT+2 quanh năm
   GMT_3    = 5   // GMT+3 quanh năm
  };

input string  InpKey       = "";       // Key của app (tab Tài khoản), để trống nếu không nối
input double  InpRuiRo     = 0.5;      // Rủi ro mỗi lệnh (% vốn)
input double  InpSpreadMax = 1.00;     // Không vào khi spread lớn hơn (USD)
input bool    InpVuotRuiRo = false;    // Vốn nhỏ: vẫn vào lot nhỏ nhất dù vượt rủi ro
input double  InpPhanh     = 25.0;     // Ngừng khi sụt quá số R này (0 = tắt, không áp dụng khi backtest)
input DONG_HO InpDongHo    = TU_NHAN;  // Giờ của sàn
input bool    InpGhiFile   = true;     // Backtest xong thì ghi file kết quả

#define MAGIC      23122029
#define TEN_FILE   "PhienMy_ketqua.csv"
#define PHIEN_BAN  "1.10"
#define DIA_CHI    "https://appdaovang-api-olkp.onrender.com"
#define PHUT_DAU   570      // 09:30 New York
#define PHUT_HET   630      // 10:30
#define PHUT_DONG  960      // 16:00
#define SO_PHIEN   100
#define SO_DONG_HO 5
#define NAM_DAU    2012
#define SO_NAM     15

// Kết quả kiểm định của app từng năm (2012 đến 12/2026), để so với backtest trên sàn của bạn
int    KD_LENH[SO_NAM] = {25, 118, 130, 114, 115, 111, 132, 126, 134, 95, 119, 122, 127, 144, 129};
double KD_R[SO_NAM]    = {4.0, 11.7, -5.9, -0.5, 8.1, 12.8, 13.4, 12.1, 0.9, 6.1, 6.2, 12.0, -2.0, 14.8, 0.3};

CTrade  g_trade;
bool    g_tester = false;
int     g_dh = NY_CONG7;       // đồng hồ đang dùng
long    g_tuan = -1;           // tuần đã nhận giờ
long    g_nhanLai = 0;         // lúc nào thì thử nhận giờ lại nếu chưa đủ dữ liệu
long    g_lech = 0;            // giờ sàn trừ giờ New York (giây)

long    g_ngay = -1;           // phiên hiện tại, đếm ngày từ 1970 theo New York
int     g_huong = 0;           // 1 = mua, -1 = bán
double  g_dongTruoc = 0, g_dong100 = 0;
bool    g_coVung = false;
double  g_cao = 0, g_thap = 0;
bool    g_daDat = false;       // hôm nay đã gửi lệnh rồi thì không gửi nữa
bool    g_xong = false;
string  g_lyDo = "";
long    g_thuLai = 0;
int     g_soLoi = 0;
bool    g_phanh = false;
int     g_boVon = 0;           // số ngày phải bỏ vì vốn quá nhỏ

// Kết quả đọc từ lịch sử lệnh
int     g_n = 0;
long    g_kNgay[];
int     g_kHuong[];
double  g_kVao[], g_kSl[], g_kRa[], g_kR[], g_kTien[], g_kLot[];
long    g_kLuc[], g_kLucRa[];      // giờ sàn lúc vào và lúc ra

// Nối với app
string  g_key = "";
string  g_dau = "";                // trạng thái ở lần gửi trước, đổi thì gửi ngay
ulong   g_guiLuc = 0, g_docLuc = 0;
int     g_loiMang = 0;             // số lần gửi hỏng liên tiếp
string  g_appNoi = "";

//+------------------------------------------------------------------+
//| Đổi giờ                                                          |
//+------------------------------------------------------------------+
int ThuTrongTuan(const long t)
  {
   return((int)((t / 86400 + 4) % 7));     // 0 = Chủ nhật
  }

long NgayDau(const int nam, const int thang)
  {
   MqlDateTime d;
   ZeroMemory(d);
   d.year = nam;
   d.mon = thang;
   d.day = 1;
   return((long)StructToTime(d));
  }

int NamCua(const long t)
  {
   MqlDateTime d;
   TimeToStruct((datetime)t, d);
   return(d.year);
  }

// Giờ mùa hè Mỹ: Chủ nhật thứ hai của tháng 3 đến Chủ nhật đầu tháng 11
bool MuaHeMy(const long utc)
  {
   static int  nam = 0;
   static long tu = 0, den = 0;
   int y = NamCua(utc);
   if(y != nam)
     {
      long a = NgayDau(y, 3), b = NgayDau(y, 11);
      tu  = a + ((7 - ThuTrongTuan(a)) % 7 + 7) * 86400 + 7 * 3600;
      den = b + ((7 - ThuTrongTuan(b)) % 7) * 86400 + 6 * 3600;
      nam = y;
     }
   return(utc >= tu && utc < den);
  }

// Giờ mùa hè châu Âu: Chủ nhật cuối tháng 3 đến Chủ nhật cuối tháng 10
bool MuaHeAu(const long utc)
  {
   static int  nam = 0;
   static long tu = 0, den = 0;
   int y = NamCua(utc);
   if(y != nam)
     {
      long a = NgayDau(y, 4) - 86400, b = NgayDau(y, 11) - 86400;
      tu  = a - ThuTrongTuan(a) * 86400 + 3600;
      den = b - ThuTrongTuan(b) * 86400 + 3600;
      nam = y;
     }
   return(utc >= tu && utc < den);
  }

long SanSangNY(const long san, const int dh)
  {
   if(dh == NY_CONG7)
      return(san - 7 * 3600);
   long utc = san;
   if(dh == DONG_AU)
      utc = MuaHeAu(san - 3 * 3600) ? san - 3 * 3600 : san - 2 * 3600;
   if(dh == GMT_2)
      utc = san - 2 * 3600;
   if(dh == GMT_3)
      utc = san - 3 * 3600;
   return(utc - (MuaHeMy(utc) ? 4 : 5) * 3600);
  }

// Phiên vàng mở 18:00 hôm trước, nên từ 18:00 trở đi tính là phiên của ngày hôm sau
long PhienCua(const long ny)
  {
   return((ny + 6 * 3600) / 86400);
  }

long GioSan(const long ngay, const int phut)
  {
   return(ngay * 86400 + phut * 60 + g_lech);
  }

string TenDongHo(const int dh)
  {
   if(dh == NY_CONG7) return("New York + 7");
   if(dh == DONG_AU)  return("GMT+2/+3 theo châu Âu");
   if(dh == GMT_0)    return("GMT+0");
   if(dh == GMT_2)    return("GMT+2");
   return("GMT+3");
  }

// Vàng nghỉ từ 17:00 đến 18:00 New York mỗi ngày. Đồng hồ đúng là đồng hồ không có nến nào rơi vào giờ nghỉ,
// và có đủ nến ở giờ ngay trước đó.
// Trả về 0 khi sàn chưa tải đủ lịch sử giá.
int NhanDongHo()
  {
   if(InpDongHo != TU_NHAN)
      return((int)InpDongHo);
   MqlRates r[];
   int n = CopyRates(_Symbol, PERIOD_H1, 0, 7000, r);
   if(n < 200)
      return(0);
   int tot = NY_CONG7, itNhat = 2 * n;
   for(int k = 1; k <= SO_DONG_HO; k++)
     {
      int sai = 0;
      for(int i = 0; i < n; i++)
        {
         long ny = SanSangNY((long)r[i].time, k);
         int gio = (int)((ny / 3600) % 24), thu = ThuTrongTuan(ny);
         if(gio == 17 || thu == 6 || (thu == 0 && gio < 17))
            sai++;
         else if(gio == 16)
            sai--;
        }
      if(sai < itNhat)
        {
         itNhat = sai;
         tot = k;
        }
     }
   return(tot);
  }

//+------------------------------------------------------------------+
//| Ngày nghỉ và xu hướng                                            |
//+------------------------------------------------------------------+
string NgayNghi(const long ngay)
  {
   MqlDateTime d;
   TimeToStruct((datetime)(ngay * 86400), d);
   if(d.day_of_week == 0 || d.day_of_week == 6)
      return("Cuối tuần");
   if(d.mon == 12 && d.day == 25)
      return("Giáng Sinh");
   if(d.mon == 1 && d.day == 1)
      return("Năm mới");
   int y = d.year, a = y % 19, b = y / 100, c = y % 100, e = b % 4, f = (b + 8) / 25;
   int g = (b - f + 1) / 3, h = (19 * a + b - b / 4 - g + 15) % 30, l = (32 + 2 * e + 2 * (c / 4) - h - c % 4) % 7;
   int m = (a + 11 * h + 22 * l) / 451, s = h + l - 7 * m + 114;
   long phucSinh = NgayDau(y, s / 31) / 86400 + s % 31;
   if(ngay == phucSinh - 2)
      return("Thứ Sáu Tuần Thánh");
   return("");
  }

// Giá đóng phiên gần nhất so với 100 phiên trước đó, tự gom từ nến H1 để sàn nào cũng ra như nhau
int XuHuong(const long ngay)
  {
   g_dongTruoc = 0;
   g_dong100 = 0;
   MqlRates r[];
   int n = CopyRates(_Symbol, PERIOD_H1, 0, 3400, r);
   long truoc = -1;
   int dem = 0;
   for(int i = n - 1; i >= 0; i--)
     {
      long p = PhienCua(SanSangNY((long)r[i].time, g_dh));
      int thu = ThuTrongTuan(p * 86400);
      if(p >= ngay || p == truoc || thu == 0 || thu == 6)
         continue;
      truoc = p;
      if(dem == 0)
         g_dongTruoc = r[i].close;
      if(dem == SO_PHIEN)
        {
         g_dong100 = r[i].close;
         break;
        }
      dem++;
     }
   if(g_dongTruoc <= 0 || g_dong100 <= 0)
      return(0);
   return(g_dongTruoc > g_dong100 ? 1 : (g_dongTruoc < g_dong100 ? -1 : 0));
  }

//+------------------------------------------------------------------+
int OnInit()
  {
   g_tester = (bool)MQLInfoInteger(MQL_TESTER);
   string ten = _Symbol;
   StringToUpper(ten);
   if(StringFind(ten, "XAU") < 0 && StringFind(ten, "GOLD") < 0)
     {
      Print("Bot này chỉ dành cho vàng (XAUUSD). Hãy gắn vào biểu đồ vàng.");
      return(INIT_FAILED);
     }
   if(!g_tester && AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_REAL)
     {
      Print("Bot phiên Mỹ chỉ chạy tài khoản demo.");
      return(INIT_FAILED);
     }
   if(InpRuiRo < 0.05 || InpRuiRo > 5.0)
     {
      Print("Rủi ro mỗi lệnh phải từ 0.05% đến 5%.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   g_trade.SetExpertMagicNumber(MAGIC);
   g_trade.SetDeviationInPoints(100);
   g_trade.SetTypeFillingBySymbol(_Symbol);
   g_trade.LogLevel(LOG_LEVEL_ERRORS);
   g_key = InpKey;
   StringTrimLeft(g_key);
   StringTrimRight(g_key);
   if(!g_tester)
      EventSetTimer(1);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
   if(!g_tester && (TimViThe() > 0 || TimLenhCho() > 0))
      Print("Bot đã gỡ khi còn lệnh. Cắt lỗ vẫn nằm trên sàn, nhưng bot không còn đóng lệnh lúc 16:00 New York.");
  }

void OnTick()
  {
   ChayLuat();
  }

void OnTimer()
  {
   ChayLuat();
   HienBang();
   GuiApp();
  }

//+------------------------------------------------------------------+
//| Tìm lệnh của bot                                                 |
//+------------------------------------------------------------------+
ulong TimViThe()
  {
   for(int i = PositionsTotal() - 1; i >= 0; i--)
     {
      ulong t = PositionGetTicket(i);
      if(t > 0 && PositionGetInteger(POSITION_MAGIC) == MAGIC && PositionGetString(POSITION_SYMBOL) == _Symbol)
         return(t);
     }
   return(0);
  }

ulong TimLenhCho()
  {
   for(int i = OrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = OrderGetTicket(i);
      if(t > 0 && OrderGetInteger(ORDER_MAGIC) == MAGIC && OrderGetString(ORDER_SYMBOL) == _Symbol)
         return(t);
     }
   return(0);
  }

// Sau khi MT5 khởi động lại: hôm nay bot đã gửi lệnh chưa. Lệnh đang mở thì ChayLuat tự nhận ra.
bool DaGuiHomNay()
  {
   if(!HistorySelect((datetime)GioSan(g_ngay, 0), (datetime)(GioSan(g_ngay, 0) + 86400)))
      return(false);
   for(int i = HistoryOrdersTotal() - 1; i >= 0; i--)
     {
      ulong t = HistoryOrderGetTicket(i);
      if(t > 0 && HistoryOrderGetInteger(t, ORDER_MAGIC) == MAGIC && HistoryOrderGetString(t, ORDER_SYMBOL) == _Symbol
         && HistoryOrderGetInteger(t, ORDER_TIME_SETUP) >= GioSan(g_ngay, PHUT_DAU))
         return(true);
     }
   return(false);
  }

void BoNgay(const string lyDo)
  {
   g_xong = true;
   g_lyDo = lyDo;
   if(!g_tester)
      Print("Hôm nay không vào lệnh: ", lyDo);
  }

//+------------------------------------------------------------------+
//| Luật                                                             |
//+------------------------------------------------------------------+
void NgayMoi(const long ngay)
  {
   g_ngay = ngay;
   g_coVung = false;
   g_cao = 0;
   g_thap = 0;
   g_daDat = false;
   g_xong = false;
   g_lyDo = "";
   g_thuLai = 0;
   g_soLoi = 0;
   g_huong = 0;
   string nghi = NgayNghi(ngay);
   if(nghi != "")
     {
      BoNgay(nghi);
      return;
     }
   g_huong = XuHuong(ngay);
   if(!g_tester)
     {
      g_daDat = DaGuiHomNay();
      KiemTraPhanh();
      if(g_phanh && !g_daDat)
         BoNgay("Phanh an toàn đang bật: đã sụt quá mức cho phép");
     }
  }

void ChayLuat()
  {
   MqlTick t;
   if(!SymbolInfoTick(_Symbol, t) || t.bid <= 0 || t.ask <= 0)
      return;
   long san = g_tester ? (long)TimeCurrent() : (long)TimeTradeServer();

   // Giờ mùa hè chỉ đổi vào Chủ nhật, nên mỗi tuần nhận lại đồng hồ một lần là đủ
   long tuan = (san / 86400 + 4) / 7;
   if(tuan != g_tuan)
     {
      if(san < g_nhanLai)
         return;
      int dh = NhanDongHo();
      if(dh == 0)
        {
         g_nhanLai = san + (g_tester ? 3600 : 5);
         return;
        }
      if(g_tuan < 0 || dh != g_dh)
         Print("Giờ sàn: ", TenDongHo(dh), ". Bây giờ ở New York là ", TimeToString((datetime)SanSangNY(san, dh), TIME_DATE | TIME_MINUTES));
      g_dh = dh;
      g_tuan = tuan;
     }
   long ny = SanSangNY(san, g_dh);
   g_lech = san - ny;
   long ngay = PhienCua(ny);
   int phut = (int)((ny - ngay * 86400) / 60);      // âm = tối hôm trước
   if(ngay != g_ngay)
      NgayMoi(ngay);

   // 1. Đang có lệnh: chỉ chờ cắt lỗ trên sàn hoặc hết giờ
   ulong ve = TimViThe();
   if(ve > 0)
     {
      if(!PositionSelectByTicket(ve))
         return;
      long ngayVao = PhienCua(SanSangNY((long)PositionGetInteger(POSITION_TIME), g_dh));
      if(ngayVao == ngay)
         g_daDat = true;                  // lệnh sót từ phiên đóng sớm hôm trước thì không tính cho hôm nay
      if(ngayVao < ngay || phut >= PHUT_DONG)
        {
         if(san >= g_thuLai && !g_trade.PositionClose(ve))
           {
            g_thuLai = san + 5;
            Print("Chưa đóng được lệnh, thử lại sau 5 giây: ", g_trade.ResultRetcodeDescription());
           }
        }
      return;
     }

   // 2. Đang có lệnh chờ: giá phá ngược trước hoặc hết giờ thì huỷ
   ulong cho = TimLenhCho();
   if(cho > 0)
     {
      if(!OrderSelect(cho))
         return;
      long ngayDat = PhienCua(SanSangNY((long)OrderGetInteger(ORDER_TIME_SETUP), g_dh));
      if(ngayDat == ngay)
         g_daDat = true;
      bool cu = (ngayDat < ngay || phut >= PHUT_DONG);
      if(!cu && !g_coVung)
         TinhVung(ngay);
      bool nguoc = (g_coVung && (g_huong > 0 ? t.bid < g_thap : t.bid > g_cao));
      if((cu || nguoc) && san >= g_thuLai)
        {
         if(g_trade.OrderDelete(cho))
           {
            if(ngayDat == ngay)
               BoNgay(nguoc ? "Giá phá ngược chiều trước" : "Giá không ra khỏi vùng");
           }
         else
            g_thuLai = san + 2;
        }
      return;
     }

   if(g_xong || g_daDat)
      return;
   if(g_huong == 0)
     {
      // Khi chạy thật, MT5 cần vài giây để tải lịch sử giá nên thử lại, không bỏ cả ngày
      if(g_tester || phut >= PHUT_HET + 30)
         BoNgay("Chưa đủ 100 phiên giá để xác định xu hướng");
      else if(san >= g_thuLai)
        {
         g_thuLai = san + 10;
         g_lyDo = "Đang tải lịch sử giá";
         g_huong = XuHuong(ngay);
        }
      return;
     }
   if(phut < PHUT_HET)
      return;
   if(phut >= PHUT_DONG)
     {
      // Còn vướng spread hay bị sàn từ chối thì nói đúng lý do đó
      BoNgay(!g_coVung ? "Bot bật khi phiên đã xong" : (g_lyDo != "" ? g_lyDo : "Giá không ra khỏi vùng"));
      return;
     }

   // 3. Đo vùng giá giờ đầu
   if(!g_coVung)
     {
      if(!TinhVung(ngay))
         return;
      // Bot bật muộn hoặc vừa mất mạng: nếu giá đã ra khỏi vùng thì không đuổi theo
      if(san > GioSan(ngay, PHUT_HET) + 120 && DaPhaVung(ngay, san))
        {
         BoNgay("Bot vào muộn, giá đã ra khỏi vùng");
         return;
        }
     }

   // 4. Vào lệnh
   if(g_huong > 0 ? t.bid < g_thap : t.bid > g_cao)
     {
      BoNgay("Giá phá ngược chiều trước");
      return;
     }
   if(san < g_thuLai)
      return;
   if(t.ask - t.bid > InpSpreadMax)
     {
      g_lyDo = "Chờ spread giảm";
      return;
     }
   DatLenh(t, ngay, san);
  }

bool TinhVung(const long ngay)
  {
   MqlRates r[];
   int n = CopyRates(_Symbol, PERIOD_M5, (datetime)GioSan(ngay, PHUT_DAU), (datetime)(GioSan(ngay, PHUT_HET) - 1), r);
   if(n < 9)
     {
      BoNgay("Thiếu dữ liệu giá trong giờ đầu phiên Mỹ");
      return(false);
     }
   double cao = r[0].high, thap = r[0].low;
   for(int i = 1; i < n; i++)
     {
      cao = MathMax(cao, r[i].high);
      thap = MathMin(thap, r[i].low);
     }
   if(cao - thap < cao * 0.0004)
     {
      BoNgay("Thị trường gần như đứng yên");
      return(false);
     }
   g_cao = cao;
   g_thap = thap;
   g_coVung = true;
   return(true);
  }

bool DaPhaVung(const long ngay, const long san)
  {
   MqlRates r[];
   int n = CopyRates(_Symbol, PERIOD_M1, (datetime)GioSan(ngay, PHUT_HET), (datetime)san, r);
   for(int i = 0; i < n; i++)
      if(r[i].high > g_cao || r[i].low < g_thap)
         return(true);
   return(false);
  }

double LamTronGia(const double gia)
  {
   double buoc = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE);
   if(buoc <= 0)
      buoc = _Point;
   return(NormalizeDouble(MathRound(gia / buoc) * buoc, _Digits));
  }

// Biểu đồ vẽ theo giá Bid. Lệnh mua khớp theo giá Ask nên cộng thêm spread, để chỉ khớp khi giá trên biểu đồ thật sự phá vùng.
void DatLenh(const MqlTick &t, const long ngay, const long san)
  {
   double spread = t.ask - t.bid, cach = SymbolInfoInteger(_Symbol, SYMBOL_TRADE_STOPS_LEVEL) * _Point;
   ENUM_ORDER_TYPE loai = g_huong > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   double gia = LamTronGia(g_huong > 0 ? g_cao + spread : g_thap);
   double sl = LamTronGia(g_huong > 0 ? g_thap : g_cao + spread);
   double vung = g_cao - g_thap;
   bool daPha = (g_huong > 0 ? t.bid >= g_cao : t.bid <= g_thap);
   if(daPha)
     {
      // Lệnh chờ chưa kịp đặt mà giá đã phá: vào ngay nếu chưa chạy xa
      double truot = g_huong > 0 ? t.bid - g_cao : g_thap - t.bid;
      if(truot > vung * 0.15)
        {
         BoNgay("Giá chạy quá xa khi chưa kịp đặt lệnh");
         return;
        }
      gia = g_huong > 0 ? t.ask : t.bid;
      sl = LamTronGia(g_huong > 0 ? gia - spread - vung : gia + spread + vung);
     }
   else if((g_huong > 0 ? gia - t.ask : t.bid - gia) < cach)
     {
      g_lyDo = "Giá sát cạnh vùng, chờ phá để vào ngay";
      return;
     }

   double lot = TinhLot(loai, gia, sl);
   if(lot <= 0)
      return;
   bool ok;
   if(daPha)
      ok = g_huong > 0 ? g_trade.Buy(lot, _Symbol, 0, sl, 0, "Phien My") : g_trade.Sell(lot, _Symbol, 0, sl, 0, "Phien My");
   else
     {
      bool coHan = ((SymbolInfoInteger(_Symbol, SYMBOL_EXPIRATION_MODE) & SYMBOL_EXPIRATION_SPECIFIED) != 0);
      ENUM_ORDER_TYPE_TIME kieu = coHan ? ORDER_TIME_SPECIFIED : ORDER_TIME_GTC;
      datetime han = coHan ? (datetime)GioSan(ngay, PHUT_DONG) : (datetime)0;
      ok = g_huong > 0 ? g_trade.BuyStop(lot, gia, _Symbol, sl, 0, kieu, han, "Phien My")
                       : g_trade.SellStop(lot, gia, _Symbol, sl, 0, kieu, han, "Phien My");
     }
   uint ma = g_trade.ResultRetcode();
   if(ok && (ma == TRADE_RETCODE_DONE || ma == TRADE_RETCODE_PLACED || ma == TRADE_RETCODE_DONE_PARTIAL))
     {
      g_daDat = true;
      g_lyDo = "";
      if(!g_tester)
         Print(g_huong > 0 ? "Mua" : "Bán", daPha ? " ngay " : " chờ ", DoubleToString(lot, 2), " lot ở ", DoubleToString(gia, _Digits), ", cắt lỗ ", DoubleToString(sl, _Digits));
      return;
     }
   g_soLoi++;
   g_thuLai = san + 5;
   g_lyDo = "Sàn từ chối lệnh: " + g_trade.ResultRetcodeDescription();
   if(g_soLoi == 1 || g_soLoi % 60 == 0)
      Print(g_lyDo);
  }

double TinhLot(const ENUM_ORDER_TYPE loai, const double gia, const double sl)
  {
   double lo1 = 0;
   if(!OrderCalcProfit(loai, _Symbol, 1.0, gia, sl, lo1) || lo1 >= 0)
     {
      g_thuLai = (long)TimeCurrent() + 5;
      return(0);
     }
   double buoc = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP), nho = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN), to = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MAX);
   if(buoc <= 0)
      buoc = 0.01;
   double lot = AccountInfoDouble(ACCOUNT_BALANCE) * InpRuiRo / 100.0 / (-lo1);
   double kq = 0;
   if(OrderCalcMargin(loai, _Symbol, 1.0, gia, kq) && kq > 0)
      lot = MathMin(lot, AccountInfoDouble(ACCOUNT_MARGIN_FREE) * 0.9 / kq);
   lot = MathFloor(MathMin(lot, to) / buoc + 0.0000001) * buoc;
   if(lot < nho - 0.0000001)
     {
      if(!InpVuotRuiRo)
        {
         g_boVon++;
         BoNgay("Vốn quá nhỏ cho mức rủi ro này");
         return(0);
        }
      lot = nho;
     }
   return(NormalizeDouble(lot, 2));
  }

//+------------------------------------------------------------------+
//| Kết quả theo R (1R = số tiền mất khi chạm cắt lỗ)                |
//+------------------------------------------------------------------+
void DocKetQua()
  {
   g_n = 0;
   if(!HistorySelect(0, (datetime)((long)TimeCurrent() + 86400)))
      return;
   int tong = HistoryDealsTotal();
   ArrayResize(g_kNgay, tong);
   ArrayResize(g_kHuong, tong);
   ArrayResize(g_kVao, tong);
   ArrayResize(g_kSl, tong);
   ArrayResize(g_kRa, tong);
   ArrayResize(g_kR, tong);
   ArrayResize(g_kTien, tong);
   ArrayResize(g_kLot, tong);
   ArrayResize(g_kLuc, tong);
   ArrayResize(g_kLucRa, tong);
   for(int i = 0; i < tong; i++)
     {
      ulong d = HistoryDealGetTicket(i);
      if(d == 0 || HistoryDealGetInteger(d, DEAL_MAGIC) != MAGIC || HistoryDealGetString(d, DEAL_SYMBOL) != _Symbol || HistoryDealGetInteger(d, DEAL_ENTRY) != DEAL_ENTRY_IN)
         continue;
      long viThe = HistoryDealGetInteger(d, DEAL_POSITION_ID);
      ulong lenh = (ulong)HistoryDealGetInteger(d, DEAL_ORDER);
      int huong = HistoryDealGetInteger(d, DEAL_TYPE) == DEAL_TYPE_BUY ? 1 : -1;
      double vao = HistoryDealGetDouble(d, DEAL_PRICE), sl = HistoryOrderGetDouble(lenh, ORDER_SL), lot = HistoryDealGetDouble(d, DEAL_VOLUME);
      double tien = HistoryDealGetDouble(d, DEAL_COMMISSION), ra = 0, lo = 0;
      long lucRa = 0;
      // Lệnh ra nằm ngay sau lệnh vào, vì mỗi lúc chỉ có một lệnh
      for(int j = i + 1; j < tong && j < i + 200; j++)
        {
         ulong x = HistoryDealGetTicket(j);
         if(x == 0 || HistoryDealGetInteger(x, DEAL_POSITION_ID) != viThe || HistoryDealGetInteger(x, DEAL_ENTRY) == DEAL_ENTRY_IN)
            continue;
         tien += HistoryDealGetDouble(x, DEAL_PROFIT) + HistoryDealGetDouble(x, DEAL_COMMISSION) + HistoryDealGetDouble(x, DEAL_SWAP);
         ra = HistoryDealGetDouble(x, DEAL_PRICE);
         lucRa = (long)HistoryDealGetInteger(x, DEAL_TIME);
         break;
        }
      if(ra <= 0 || sl <= 0 || !OrderCalcProfit(huong > 0 ? ORDER_TYPE_BUY : ORDER_TYPE_SELL, _Symbol, lot, vao, sl, lo) || lo >= 0)
         continue;
      g_kNgay[g_n] = PhienCua(SanSangNY((long)HistoryDealGetInteger(d, DEAL_TIME), g_dh));
      g_kHuong[g_n] = huong;
      g_kVao[g_n] = vao;
      g_kSl[g_n] = sl;
      g_kRa[g_n] = ra;
      g_kTien[g_n] = tien;
      g_kLot[g_n] = lot;
      g_kLuc[g_n] = (long)HistoryDealGetInteger(d, DEAL_TIME);
      g_kLucRa[g_n] = lucRa;
      g_kR[g_n] = tien / (-lo);
      g_n++;
     }
  }

void KiemTraPhanh()
  {
   if(InpPhanh <= 0)
      return;
   DocKetQua();
   double tong = 0, dinh = 0, sut = 0;
   for(int i = 0; i < g_n; i++)
     {
      tong += g_kR[i];
      dinh = MathMax(dinh, tong);
      sut = MathMax(sut, dinh - tong);
     }
   g_phanh = (sut > InpPhanh);
  }

string DauR(const double r)
  {
   return((r >= 0 ? "+" : "") + DoubleToString(r, 1) + "R");
  }

double OnTester()
  {
   DocKetQua();
   double tong = 0, binh = 0, dinh = 0, sut = 0;
   int thang = 0;
   int    nLenh[SO_NAM];
   double nR[SO_NAM];
   ArrayInitialize(nLenh, 0);
   ArrayInitialize(nR, 0);
   for(int i = 0; i < g_n; i++)
     {
      tong += g_kR[i];
      binh += g_kR[i] * g_kR[i];
      if(g_kR[i] > 0)
         thang++;
      dinh = MathMax(dinh, tong);
      sut = MathMax(sut, dinh - tong);
      int k = NamCua(g_kNgay[i] * 86400) - NAM_DAU;
      if(k >= 0 && k < SO_NAM)
        {
         nLenh[k]++;
         nR[k] += g_kR[i];
        }
     }
   Print("===== KẾT QUẢ BOT PHIÊN MỸ =====");
   Print("Giờ sàn: ", TenDongHo(g_dh));
   if(g_boVon > 0)
      Print("CHÚ Ý: bỏ ", g_boVon, " ngày vì vốn quá nhỏ cho mức rủi ro. Hãy tăng vốn ban đầu của backtest để đủ lệnh.");
   if(g_n < 2)
     {
      Print("Không đủ lệnh để đánh giá. Kiểm tra lại khoảng ngày và dữ liệu giá.");
      return(0);
     }
   double tb = tong / g_n, lech = MathSqrt(MathMax(0.000001, binh / g_n - tb * tb)), t = tb / lech * MathSqrt(g_n);
   Print("Số lệnh ", g_n, ", thắng ", DoubleToString(100.0 * thang / g_n, 0), "%, tổng ", DauR(tong), ", trung bình ", DoubleToString(tb, 3), "R mỗi lệnh, sụt sâu nhất ", DoubleToString(sut, 1), "R");
   Print("Kiểm định của app: 1741 lệnh, trung bình 0.054R mỗi lệnh, sụt sâu nhất 21R");
   for(int k = 0; k < SO_NAM; k++)
      if(nLenh[k] > 0)
         Print(NAM_DAU + k, ": bot ", nLenh[k], " lệnh ", DauR(nR[k]), " | kiểm định cả năm ", KD_LENH[k], " lệnh ", DauR(KD_R[k]));
   Print("Độ chắc chắn (t) = ", DoubleToString(t, 1), ". Dưới 2 thì chưa phân biệt được với may rủi.");
   if(InpGhiFile && !MQLInfoInteger(MQL_OPTIMIZATION))
      GhiFile();
   return(tong);
  }

void GhiFile()
  {
   int f = FileOpen(TEN_FILE, FILE_WRITE | FILE_CSV | FILE_ANSI | FILE_COMMON, ',');
   if(f == INVALID_HANDLE)
     {
      Print("Không ghi được file kết quả, mã lỗi ", GetLastError());
      return;
     }
   FileWrite(f, "ngay", "chieu", "vao", "cat_lo", "ra", "R", "tien");
   for(int i = 0; i < g_n; i++)
      FileWrite(f, TimeToString((datetime)(g_kNgay[i] * 86400), TIME_DATE), g_kHuong[i] > 0 ? "MUA" : "BAN", DoubleToString(g_kVao[i], 2), DoubleToString(g_kSl[i], 2),
                DoubleToString(g_kRa[i], 2), DoubleToString(g_kR[i], 3), DoubleToString(g_kTien[i], 2));
   FileClose(f);
   Print("Đã ghi từng lệnh vào ", TerminalInfoString(TERMINAL_COMMONDATA_PATH), "\\Files\\", TEN_FILE);
  }

//+------------------------------------------------------------------+
//| Bảng trạng thái trên biểu đồ                                     |
//+------------------------------------------------------------------+
void HienBang()
  {
   if(g_ngay < 0)
     {
      Comment("Bot phiên Mỹ: đang chờ giá từ sàn");
      return;
     }
   long ny = SanSangNY((long)TimeTradeServer(), g_dh), gmt = (long)TimeGMT() - (long)TimeTradeServer();
   string s = "BOT PHIÊN MỸ (demo)\n";
   s += "New York " + TimeToString((datetime)ny, TIME_MINUTES) + ", giờ sàn " + TenDongHo(g_dh) + "\n";
   if(g_huong != 0)
      s += string("Hôm nay chỉ ") + (g_huong > 0 ? "MUA" : "BÁN") + ": giá đóng phiên trước " + DoubleToString(g_dongTruoc, 2) + ", 100 phiên trước " + DoubleToString(g_dong100, 2) + "\n";
   if(g_coVung)
      s += "Vùng giá " + DoubleToString(g_thap, 2) + " đến " + DoubleToString(g_cao, 2) + "\n";
   if(TimViThe() > 0)
      s += "Đang có lệnh, đóng lúc 16:00 New York";
   else if(TimLenhCho() > 0)
      s += "Đang chờ giá phá vùng";
   else if(g_xong)
      s += "Không vào lệnh: " + g_lyDo;
   else if(g_daDat)
      s += "Lệnh hôm nay đã xong";
   else
      s += "Có lệnh lúc " + TimeToString((datetime)(GioSan(g_ngay, PHUT_HET) + gmt + 7 * 3600), TIME_MINUTES) + " giờ Việt Nam" + (g_lyDo != "" ? ". " + g_lyDo : "");
   if(g_appNoi != "")
      s += "\n" + g_appNoi;
   Comment(s);
  }

//+------------------------------------------------------------------+
//| Gửi kết quả lên app để so với lệnh app tính                      |
//| Chỉ gửi đi, không nhận lệnh. Lỗi mạng không ảnh hưởng việc đánh. |
//+------------------------------------------------------------------+
string Chu(string v)
  {
   StringReplace(v, "\\", "\\\\");
   StringReplace(v, "\"", "\\\"");
   StringReplace(v, "\r", " ");
   StringReplace(v, "\n", " ");
   return("\"" + v + "\"");
  }

string So(const double v, const int le)
  {
   if(!MathIsValidNumber(v))
      return("0");
   return(DoubleToString(v, le));
  }

long NYSangUTC(const long ny)
  {
   long utc = ny + 4 * 3600;
   return(MuaHeMy(utc) ? utc : ny + 5 * 3600);
  }

string TenNgay(const long ngay)
  {
   string v = TimeToString((datetime)(ngay * 86400), TIME_DATE);
   StringReplace(v, ".", "-");
   return(v);
  }

// Vị trí lệnh của phiên hôm nay trong danh sách kết quả, -1 nếu chưa có
int LenhHomNay()
  {
   for(int i = g_n - 1; i >= 0; i--)
      if(g_kNgay[i] == g_ngay)
         return(i);
   return(-1);
  }

string GiaiDoan(const int phut)
  {
   if(TimViThe() > 0)
      return("CHAY");
   if(TimLenhCho() > 0)
      return("CHO_PHA");
   if(g_daDat)
      return(LenhHomNay() >= 0 ? "XONG" : "BO");
   if(g_xong)
      return(NgayNghi(g_ngay) != "" ? "NGHI" : "BO");
   if(phut < PHUT_DAU)
      return("CHO");
   if(phut < PHUT_HET)
      return("VUNG");
   return("CHUA_DAT");
  }

string TaoGoi(const string gd)
  {
   MqlTick t;
   if(!SymbolInfoTick(_Symbol, t))
      return("");
   bool choPhep = (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0 && MQLInfoInteger(MQL_TRADE_ALLOWED) != 0);
   string lyDo = g_lyDo;
   if(gd == "BO" && lyDo == "")
      lyDo = "Giá không ra khỏi vùng";
   string s = "{\"v\":\"" + PHIEN_BAN + "\",\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\",\"symbol\":" + Chu(_Symbol);
   s += ",\"demo\":" + string(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_REAL ? "true" : "false");
   s += ",\"algo\":" + string(choPhep ? "true" : "false") + ",\"clock\":" + Chu(TenDongHo(g_dh)) + ",\"risk\":" + So(InpRuiRo, 2);
   s += ",\"brake\":" + string(g_phanh ? "true" : "false") + ",\"spread\":" + So(t.ask - t.bid, 3);
   s += ",\"balance\":" + So(AccountInfoDouble(ACCOUNT_BALANCE), 2) + ",\"currency\":" + Chu(AccountInfoString(ACCOUNT_CURRENCY));
   s += ",\"day\":\"" + TenNgay(g_ngay) + "\",\"phase\":\"" + gd + "\",\"why\":" + Chu(lyDo) + ",\"side\":" + IntegerToString(g_huong);
   s += ",\"last\":" + So(g_dongTruoc, 2) + ",\"ref\":" + So(g_dong100, 2) + ",\"hi\":" + So(g_cao, 2) + ",\"lo\":" + So(g_thap, 2);

   ulong ve = TimViThe(), cho = TimLenhCho();
   if(ve > 0 && PositionSelectByTicket(ve))
     {
      s += ",\"order\":{\"price\":" + So(PositionGetDouble(POSITION_PRICE_OPEN), 2) + ",\"sl\":" + So(PositionGetDouble(POSITION_SL), 2) + ",\"lot\":" + So(PositionGetDouble(POSITION_VOLUME), 2);
      s += ",\"t\":" + IntegerToString(NYSangUTC(SanSangNY((long)PositionGetInteger(POSITION_TIME), g_dh))) + ",\"profit\":" + So(PositionGetDouble(POSITION_PROFIT), 2) + "}";
     }
   else if(cho > 0 && OrderSelect(cho))
      s += ",\"order\":{\"price\":" + So(OrderGetDouble(ORDER_PRICE_OPEN), 2) + ",\"sl\":" + So(OrderGetDouble(ORDER_SL), 2) + ",\"lot\":" + So(OrderGetDouble(ORDER_VOLUME_CURRENT), 2) + ",\"t\":0,\"profit\":0}";

   s += ",\"trades\":[";
   int tu = MathMax(0, g_n - 40);
   for(int i = tu; i < g_n; i++)
     {
      s += (i > tu ? ",{" : "{") + string("\"d\":\"") + TenNgay(g_kNgay[i]) + "\",\"side\":" + IntegerToString(g_kHuong[i]) + ",\"lot\":" + So(g_kLot[i], 2);
      s += ",\"en\":" + So(g_kVao[i], 2) + ",\"sl\":" + So(g_kSl[i], 2) + ",\"ex\":" + So(g_kRa[i], 2) + ",\"r\":" + So(g_kR[i], 4) + ",\"money\":" + So(g_kTien[i], 2);
      s += ",\"ti\":" + IntegerToString(NYSangUTC(SanSangNY(g_kLuc[i], g_dh))) + ",\"to\":" + IntegerToString(NYSangUTC(SanSangNY(g_kLucRa[i], g_dh))) + "}";
     }
   return(s + "]}");
  }

void GuiApp()
  {
   if(g_tester || g_key == "" || g_ngay < 0)
      return;
   ulong bay = GetTickCount64();
   int phut = (int)((SanSangNY((long)TimeTradeServer(), g_dh) - g_ngay * 86400) / 60);
   // Lúc sắp đặt lệnh thì không gửi gì, để không làm chậm lệnh dù chỉ một giây
   if(phut >= PHUT_HET - 1 && phut < PHUT_HET + 1 && !g_daDat && !g_xong)
      return;
   if(g_loiMang > 0 && bay - g_guiLuc < (ulong)MathMin(300, 15 * g_loiMang) * 1000)
      return;

   string dau = IntegerToString(g_ngay) + "|" + IntegerToString((long)TimViThe()) + "|" + IntegerToString((long)TimLenhCho()) + "|" + IntegerToString(g_daDat ? 1 : 0) + IntegerToString(g_xong ? 1 : 0) + IntegerToString(g_coVung ? 1 : 0) + "|" + g_lyDo;
   bool doi = (dau != g_dau);
   ulong nhip = (phut >= PHUT_DAU - 60 && phut <= PHUT_DONG + 10) ? 20000 : 60000;
   if(!doi && g_guiLuc > 0 && bay - g_guiLuc < nhip)
      return;
   if(doi || g_docLuc == 0 || bay - g_docLuc > 600000)
     {
      DocKetQua();
      g_docLuc = bay;
     }
   string goi = TaoGoi(GiaiDoan(phut));
   if(goi == "")
      return;

   char duLieu[], ketQua[];
   string dauVe = "";
   int dai = StringToCharArray(goi, duLieu, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(duLieu, MathMax(0, dai - 1));
   ResetLastError();
   int ma = WebRequest("POST", DIA_CHI + "/api/daily/bot", "Content-Type: application/json\r\nX-Mt5-Key: " + g_key + "\r\n", 4000, duLieu, ketQua, dauVe);
   int loi = GetLastError();
   g_guiLuc = GetTickCount64();
   if(ma >= 200 && ma < 300)
     {
      if(g_loiMang != 0 || g_dau == "")
         Print("Đã nối với app, kết quả sẽ hiện ở trang Bot.");
      g_loiMang = 0;
      g_dau = dau;
      g_appNoi = "Đã nối với app";
      return;
     }
   string chu = "App trả mã " + IntegerToString(ma) + ", sẽ tự thử lại";
   if(ma == -1 && loi == 4014)
      chu = "MT5 chưa cho gửi lên app. Tools > Options > Expert Advisors > Allow WebRequest, thêm " + DIA_CHI;
   else if(ma == -1)
      chu = "Chưa gửi được lên app (lỗi " + IntegerToString(loi) + "), sẽ tự thử lại";
   else if(ma == 401)
      chu = "Key của app sai hoặc đã bị thay. Nhấn F7 > Inputs để dán lại";
   if(g_loiMang == 0 || chu != g_appNoi)
      Print(chu);
   g_appNoi = chu;
   g_loiMang++;
  }

//+------------------------------------------------------------------+
