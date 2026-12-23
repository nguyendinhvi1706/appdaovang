//+------------------------------------------------------------------+
//| AppDaoVang_TaiKhoan.mq5                                          |
//| Gửi số liệu tài khoản MT5 lên tab "Tài khoản" của AppDaoVang.    |
//| CHỈ ĐỌC: không đặt, sửa hay đóng lệnh; không nhận lệnh từ app.   |
//| Không gửi tên chủ tài khoản và mật khẩu.                         |
//|                                                                  |
//| Trước khi chạy: Tools > Options > Expert Advisors, tick          |
//| "Allow WebRequest for listed URL" và thêm địa chỉ:               |
//| https://appdaovang-api-olkp.onrender.com                         |
//+------------------------------------------------------------------+
#property copyright "AppDaoVang"
#property version   "1.00"
#property description "Gửi số liệu tài khoản (chỉ xem) lên AppDaoVang. Không giao dịch."

input string InpKey = ""; // Key lấy trong app (tab Tài khoản)

#define DIA_CHI    "https://appdaovang-api-olkp.onrender.com"
#define GUI_NHANH  5     // giây, khi có lệnh mở
#define GUI_CHAM   15    // giây, khi không có lệnh
#define SO_NGAY    90    // số ngày cho lịch lãi/lỗ
#define SO_LENH    200   // số lệnh đã đóng gửi lên
#define TOI_DA_MO  100   // số lệnh mở gửi chi tiết

string   g_key      = "";
ulong    g_lanCuoi  = 0;
int      g_loiCuoi  = 0;
datetime g_guiDuoc  = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   g_key = InpKey;
   StringTrimLeft(g_key);
   StringTrimRight(g_key);
   StringToUpper(g_key);
   if(MQLInfoInteger(MQL_TESTER) != 0)
     {
      Print("EA này không chạy trong Strategy Tester. Hãy kéo vào một biểu đồ.");
      return(INIT_FAILED);
     }
   if(StringLen(g_key) == 0)
      Comment("AppDaoVang: chưa có key. Nhấn F7 > Inputs rồi dán key lấy trong app.");
   else
      Comment("AppDaoVang: đang kết nối...");
   EventSetTimer(1);
   return(INIT_SUCCEEDED);
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

void OnTimer()
  {
   if(StringLen(g_key) == 0 || AccountInfoInteger(ACCOUNT_LOGIN) == 0)
      return;
   GhiSutGiam();
   ulong nhip = (ulong)(PositionsTotal() > 0 ? GUI_NHANH : GUI_CHAM) * 1000;
   if(g_loiCuoi != 0)
      nhip = 20000;                       // đang lỗi thì thử lại thưa hơn
   if(g_lanCuoi != 0 && GetTickCount64() - g_lanCuoi < nhip)
      return;

   string traLoi = "";
   int ma = Gui("/api/mt5-live/push", TaoSoLieu(), traLoi);
   if(ma == 200 && StringFind(traLoi, "\"hist\":1") >= 0)
     {
      string bo = "";
      int maLichSu = Gui("/api/mt5-live/history", TaoLichSu(), bo);
      if(maLichSu != 200)
         Print("AppDaoVang: chưa gửi được lịch sử, mã ", maLichSu);
     }
   g_lanCuoi = GetTickCount64();
   BaoTrangThai(ma);
  }

//+------------------------------------------------------------------+
void BaoTrangThai(const int ma)
  {
   string lan = (g_guiDuoc == 0) ? "chưa có" : TimeToString(g_guiDuoc, TIME_SECONDS);
   if(ma == 200)
     {
      g_guiDuoc = TimeLocal();
      if(g_loiCuoi != 0 || lan == "chưa có")
         Print("AppDaoVang: đã kết nối, đang gửi số liệu.");
      g_loiCuoi = 0;
      Comment("AppDaoVang: đã gửi lúc ", TimeToString(g_guiDuoc, TIME_SECONDS));
      return;
     }
   string loi = "máy chủ trả mã " + IntegerToString(ma);
   if(ma == -4014)
      loi = "MT5 chưa cho phép. Tools > Options > Expert Advisors > Allow WebRequest, thêm " + DIA_CHI;
   else if(ma < 0)
      loi = "không nối được máy chủ (lỗi " + IntegerToString(-ma) + "), sẽ tự thử lại";
   else if(ma == 401)
      loi = "key sai hoặc đã bị thay. Tạo key mới trong app, nhấn F7 > Inputs để dán lại";
   if(g_loiCuoi != ma)
      Print("AppDaoVang: ", loi);
   g_loiCuoi = ma;
   Comment("AppDaoVang: ", loi, "\nLần gửi được gần nhất: ", lan);
  }

// Trả về mã HTTP, hoặc số âm của mã lỗi MT5
int Gui(const string duong, const string noiDung, string &traLoi)
  {
   char duLieu[], ketQua[];
   string dauVe = "";
   int dai = StringToCharArray(noiDung, duLieu, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(duLieu, MathMax(0, dai - 1));    // bỏ ký tự kết thúc chuỗi
   string dau = "Content-Type: application/json\r\nX-Mt5-Key: " + g_key + "\r\n";
   ResetLastError();
   int ma = WebRequest("POST", DIA_CHI + duong, dau, 10000, duLieu, ketQua, dauVe);
   if(ma == -1)
     {
      int loi = GetLastError();
      return(loi > 0 ? -loi : -1);
     }
   traLoi = CharArrayToString(ketQua, 0, WHOLE_ARRAY, CP_UTF8);
   return(ma);
  }

//+------------------------------------------------------------------+
//| JSON                                                             |
//+------------------------------------------------------------------+
string Chu(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", " ");
   StringReplace(s, "\n", " ");
   StringReplace(s, "\t", " ");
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

string Ngay(const datetime t)
  {
   string s = TimeToString(t, TIME_DATE);
   StringReplace(s, ".", "-");
   return(s);
  }

// Giờ server sàn -> giây UTC. Độ lệch làm tròn 15 phút.
long GiayUtc(const datetime t)
  {
   long lech = (long)MathRound((double)((long)TimeTradeServer() - (long)TimeGMT()) / 900.0) * 900;
   return((long)t - lech);
  }

datetime DauNgay()
  {
   datetime gio = TimeTradeServer();
   return((datetime)((long)gio - (long)gio % 86400));
  }

bool LaMuaBan(const ulong deal)
  {
   long loai = HistoryDealGetInteger(deal, DEAL_TYPE);
   return(loai == DEAL_TYPE_BUY || loai == DEAL_TYPE_SELL);
  }

bool LaDong(const ulong deal)
  {
   long e = HistoryDealGetInteger(deal, DEAL_ENTRY);
   return(e == DEAL_ENTRY_OUT || e == DEAL_ENTRY_OUT_BY || e == DEAL_ENTRY_INOUT);
  }

double TienDeal(const ulong deal)
  {
   return(HistoryDealGetDouble(deal, DEAL_PROFIT) + HistoryDealGetDouble(deal, DEAL_SWAP) +
          HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_FEE));
  }

//+------------------------------------------------------------------+
//| Mức sụt giảm lớn nhất trong ngày, nhớ qua lần khởi động lại MT5  |
//+------------------------------------------------------------------+
string TenSutGiam(const datetime ngay)
  {
   return("ADV_DD_" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "_" + TimeToString(ngay, TIME_DATE));
  }

void GhiSutGiam()
  {
   double soDu = AccountInfoDouble(ACCOUNT_BALANCE);
   if(soDu <= 0)
      return;
   double sut = MathMax(0.0, -AccountInfoDouble(ACCOUNT_PROFIT) / soDu * 100.0);
   string ten = TenSutGiam(DauNgay());
   if(!GlobalVariableCheck(ten) || GlobalVariableGet(ten) < sut)
      GlobalVariableSet(ten, sut);
  }

double DocSutGiam(const datetime ngay)
  {
   string ten = TenSutGiam(ngay);
   return(GlobalVariableCheck(ten) ? GlobalVariableGet(ten) : 0.0);
  }

//+------------------------------------------------------------------+
//| Số liệu hiện tại                                                 |
//+------------------------------------------------------------------+
double DaChotHomNay()
  {
   double tong = 0;
   if(!HistorySelect(DauNgay(), TimeTradeServer() + 3600))
      return(0);
   for(int i = HistoryDealsTotal() - 1; i >= 0; i--)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal > 0 && LaMuaBan(deal))
         tong += TienDeal(deal);
     }
   return(tong);
  }

string LenhMo()
  {
   string ra = "";
   int dem = 0;
   for(int i = PositionsTotal() - 1; i >= 0 && dem < TOI_DA_MO; i--)
     {
      ulong ve = PositionGetTicket(i);
      if(ve == 0)
         continue;
      string ma = PositionGetString(POSITION_SYMBOL);
      int le = (int)SymbolInfoInteger(ma, SYMBOL_DIGITS);
      ra += (dem == 0 ? "" : ",");
      ra += "{\"ticket\":\"" + IntegerToString((long)ve) + "\",\"symbol\":" + Chu(ma);
      ra += ",\"side\":" + (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY ? "\"BUY\"" : "\"SELL\"");
      ra += ",\"lots\":" + So(PositionGetDouble(POSITION_VOLUME)) + ",\"digits\":" + IntegerToString(le);
      ra += ",\"open\":" + So(PositionGetDouble(POSITION_PRICE_OPEN), le);
      ra += ",\"price\":" + So(PositionGetDouble(POSITION_PRICE_CURRENT), le);
      ra += ",\"sl\":" + So(PositionGetDouble(POSITION_SL), le) + ",\"tp\":" + So(PositionGetDouble(POSITION_TP), le);
      ra += ",\"time\":" + IntegerToString(GiayUtc((datetime)PositionGetInteger(POSITION_TIME)));
      ra += ",\"profit\":" + So(PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP));
      ra += ",\"magic\":\"" + IntegerToString(PositionGetInteger(POSITION_MAGIC)) + "\"}";
      dem++;
     }
   return("[" + ra + "]");
  }

// Tên EA đang gắn trên các biểu đồ khác
string CacBot()
  {
   string ra = "";
   int dem = 0;
   for(long c = ChartFirst(); c >= 0 && dem < 30; c = ChartNext(c))
     {
      if(c == ChartID())
         continue;
      string ten = ChartGetString(c, CHART_EXPERT_NAME);
      if(ten == "" || ten == MQLInfoString(MQL_PROGRAM_NAME))
         continue;
      ra += (dem == 0 ? "" : ",") + "{\"symbol\":" + Chu(ChartSymbol(c)) + ",\"name\":" + Chu(ten) + "}";
      dem++;
     }
   return("[" + ra + "]");
  }

string TaoSoLieu()
  {
   string s = "{\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\"";
   s += ",\"server\":" + Chu(AccountInfoString(ACCOUNT_SERVER));
   s += ",\"broker\":" + Chu(AccountInfoString(ACCOUNT_COMPANY));
   s += ",\"currency\":" + Chu(AccountInfoString(ACCOUNT_CURRENCY));
   s += ",\"demo\":" + DungSai(AccountInfoInteger(ACCOUNT_TRADE_MODE) != ACCOUNT_TRADE_MODE_REAL);
   s += ",\"connected\":" + DungSai(TerminalInfoInteger(TERMINAL_CONNECTED) != 0);
   s += ",\"algo\":" + DungSai(TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) != 0);
   s += ",\"balance\":" + So(AccountInfoDouble(ACCOUNT_BALANCE));
   s += ",\"equity\":" + So(AccountInfoDouble(ACCOUNT_EQUITY));
   s += ",\"margin\":" + So(AccountInfoDouble(ACCOUNT_MARGIN));
   s += ",\"freeMargin\":" + So(AccountInfoDouble(ACCOUNT_MARGIN_FREE));
   s += ",\"floating\":" + So(AccountInfoDouble(ACCOUNT_PROFIT));
   s += ",\"closedToday\":" + So(DaChotHomNay());
   s += ",\"dayDd\":" + So(DocSutGiam(DauNgay()));
   s += ",\"day\":\"" + Ngay(TimeTradeServer()) + "\"";
   s += ",\"positionCount\":" + IntegerToString(PositionsTotal());
   s += ",\"positions\":" + LenhMo() + ",\"bots\":" + CacBot() + "}";
   return(s);
  }

//+------------------------------------------------------------------+
//| Lịch sử: lệnh đã đóng gần nhất + lãi/lỗ từng ngày                |
//+------------------------------------------------------------------+
string TaoLichSu()
  {
   string s = "{\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\"";
   datetime dau = (datetime)((long)DauNgay() - (long)(SO_NGAY - 1) * 86400);
   // lùi thêm 30 ngày để tìm được giá vào của lệnh giữ lâu
   if(!HistorySelect((datetime)((long)dau - 30 * 86400), TimeTradeServer() + 3600))
      return(s + ",\"trades\":[],\"daily\":[]}");

   int tong = HistoryDealsTotal();
   double lai[SO_NGAY], nap[SO_NGAY], doi[SO_NGAY];
   int    soLenh[SO_NGAY];
   ArrayInitialize(lai, 0.0);
   ArrayInitialize(nap, 0.0);
   ArrayInitialize(doi, 0.0);
   ArrayInitialize(soLenh, 0);

   ulong dong[];
   long  viThe[];
   ArrayResize(dong, SO_LENH);
   ArrayResize(viThe, SO_LENH);
   int nDong = 0;

   for(int i = tong - 1; i >= 0; i--)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         continue;
      datetime luc = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
      if(luc < dau)
         break;
      int d = (int)(((long)luc - (long)dau) / 86400);
      if(d < 0 || d >= SO_NGAY)
         continue;
      double tien = TienDeal(deal);
      doi[d] += tien;
      if(!LaMuaBan(deal))
        {
         nap[d] += tien;
         continue;
        }
      lai[d] += tien;
      if(!LaDong(deal))
         continue;
      soLenh[d]++;
      if(nDong < SO_LENH)
        {
         dong[nDong]  = deal;
         viThe[nDong] = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
         nDong++;
        }
     }

   // Tìm giá và giờ vào của các lệnh sẽ gửi; cộng cả phí lúc vào lệnh
   double   giaVao[], phiVao[];
   datetime gioVao[];
   ArrayResize(giaVao, SO_LENH);
   ArrayResize(phiVao, SO_LENH);
   ArrayResize(gioVao, SO_LENH);
   ArrayInitialize(giaVao, 0.0);
   ArrayInitialize(phiVao, 0.0);
   ArrayInitialize(gioVao, 0);
   int conLai = nDong;
   for(int i = tong - 1; i >= 0 && conLai > 0; i--)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0 || HistoryDealGetInteger(deal, DEAL_ENTRY) != DEAL_ENTRY_IN || !LaMuaBan(deal))
         continue;
      long id = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      double lotVao = HistoryDealGetDouble(deal, DEAL_VOLUME);
      for(int k = 0; k < nDong; k++)
        {
         if(viThe[k] != id || gioVao[k] != 0)
            continue;
         giaVao[k] = HistoryDealGetDouble(deal, DEAL_PRICE);
         gioVao[k] = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
         double phan = lotVao > 0 ? MathMin(1.0, HistoryDealGetDouble(dong[k], DEAL_VOLUME) / lotVao) : 0;
         phiVao[k] = TienDeal(deal) * phan;
         conLai--;
        }
     }

   string ds = "";
   for(int k = 0; k < nDong; k++)
     {
      ulong deal = dong[k];
      string ma = HistoryDealGetString(deal, DEAL_SYMBOL);
      int le = (int)SymbolInfoInteger(ma, SYMBOL_DIGITS);
      double giaRa = HistoryDealGetDouble(deal, DEAL_PRICE);
      datetime gioRa = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
      // Deal đóng ngược chiều lệnh gốc: deal SELL là đóng lệnh BUY
      bool buy = (HistoryDealGetInteger(deal, DEAL_TYPE) == DEAL_TYPE_SELL);
      ds += (k == 0 ? "" : ",");
      ds += "[\"" + IntegerToString((long)deal) + "\"," + Chu(ma) + (buy ? ",\"BUY\"," : ",\"SELL\",");
      ds += So(HistoryDealGetDouble(deal, DEAL_VOLUME)) + "," + So(giaVao[k], le) + "," + So(giaRa, le) + ",";
      ds += IntegerToString(gioVao[k] == 0 ? 0 : GiayUtc(gioVao[k])) + "," + IntegerToString(GiayUtc(gioRa)) + ",";
      ds += So(TienDeal(deal) + phiVao[k]) + "," + IntegerToString(le) + "]";
     }

   // Số dư cuối từng ngày: tính lùi từ số dư hiện tại. Bỏ ngày trống cho nhẹ.
   string ngay = "";
   double soDu = AccountInfoDouble(ACCOUNT_BALANCE);
   bool dauTien = true;
   for(int d = SO_NGAY - 1; d >= 0; d--)
     {
      datetime t = (datetime)((long)dau + (long)d * 86400);
      double sut = DocSutGiam(t);
      if(soLenh[d] > 0 || nap[d] != 0 || lai[d] != 0 || sut > 0)
        {
         ngay += (dauTien ? "" : ",") + "[\"" + Ngay(t) + "\"," + So(lai[d]) + "," + IntegerToString(soLenh[d]) + "," +
                 So(nap[d]) + "," + So(soDu) + "," + So(sut) + "]";
         dauTien = false;
        }
      soDu -= doi[d];
     }
   return(s + ",\"trades\":[" + ds + "],\"daily\":[" + ngay + "]}");
  }
//+------------------------------------------------------------------+
