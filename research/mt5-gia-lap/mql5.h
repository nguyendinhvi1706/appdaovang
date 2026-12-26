// Giả lập tối thiểu MQL5 bằng C++ để chạy đúng file .mq5 trên dữ liệu 14 năm
#pragma once
#include <bits/stdc++.h>
using namespace std::string_literals;
#define ulong uint64_t
typedef long long i64;
#define long i64
typedef i64 datetime;
struct string : std::string { using std::string::string; string(){} string(const std::string&s):std::string(s){} };
#define input static
template<class T> struct Arr{ std::vector<T> v; T& operator[](i64 i){ if(i<0||i>=(i64)v.size()){fprintf(stderr,"array out of range %lld/%zu\n",i,v.size());abort();} return v[i];} };
template<class T> int ArrayResize(Arr<T>&a,int n){a.v.resize(n);return n;}
template<class T,size_t N,class U> void ArrayInitialize(T(&a)[N],U x){for(auto&y:a)y=x;}
struct MqlRates{datetime time;double open,high,low,close;long tick_volume;int spread;long real_volume;};
struct MqlTick{datetime time;double bid,ask,last;};
struct MqlDateTime{int year,mon,day,hour,min,sec,day_of_week,day_of_year;};
template<class T> void ZeroMemory(T&x){memset(&x,0,sizeof x);}
datetime StructToTime(MqlDateTime&d){tm t{};t.tm_year=d.year-1900;t.tm_mon=d.mon-1;t.tm_mday=d.day;t.tm_hour=d.hour;t.tm_min=d.min;t.tm_sec=d.sec;return timegm(&t);}
bool TimeToStruct(datetime x,MqlDateTime&d){time_t y=x;tm t;gmtime_r(&y,&t);d={t.tm_year+1900,t.tm_mon+1,t.tm_mday,t.tm_hour,t.tm_min,t.tm_sec,t.tm_wday,t.tm_yday};return true;}
enum{TIME_DATE=1,TIME_MINUTES=2};
string TimeToString(datetime x,int f=3){MqlDateTime d;TimeToStruct(x,d);char b[40];string o;if(f&1){sprintf(b,"%04d.%02d.%02d",d.year,d.mon,d.day);o+=b;}if(f==3)o+=" ";if(f&2){sprintf(b,"%02d:%02d",d.hour,d.min);o+=b;}return o;}
double MathMax(double a,double b){return a>b?a:b;} double MathMin(double a,double b){return a<b?a:b;}
#define MathFloor floor
#define MathRound round
#define MathSqrt sqrt
#define MathAbs fabs
double NormalizeDouble(double x,int d){double p=pow(10,d);return round(x*p)/p;}
string DoubleToString(double x,int d=8){char b[60];sprintf(b,"%.*f",d,x);return string(b);} string IntegerToString(long x){return string(std::to_string(x));}
void StringToUpper(string&s){for(auto&c:s)c=toupper(c);} int StringFind(const string&a,const string&b){auto p=a.find(b);return p==std::string::npos?-1:(int)p;}
bool g_quiet=false; template<class...A> void Print(A...a){if(g_quiet)return;(std::cout<<...<<a)<<"\n";} string g_comment; void Comment(const string&s){g_comment=s;}
enum ENUM_TIMEFRAMES{PERIOD_M1,PERIOD_M5,PERIOD_H1};
enum ENUM_ORDER_TYPE{ORDER_TYPE_BUY,ORDER_TYPE_SELL,ORDER_TYPE_BUY_STOP=4,ORDER_TYPE_SELL_STOP=5};
enum ENUM_ORDER_TYPE_TIME{ORDER_TIME_GTC,ORDER_TIME_DAY,ORDER_TIME_SPECIFIED};
enum{INIT_SUCCEEDED,INIT_FAILED,INIT_PARAMETERS_INCORRECT}; enum{LOG_LEVEL_ERRORS=1};
enum{MQL_TESTER,MQL_OPTIMIZATION,MQL_TRADE_ALLOWED}; enum{ACCOUNT_TRADE_MODE,ACCOUNT_LOGIN}; enum{ACCOUNT_TRADE_MODE_DEMO,ACCOUNT_TRADE_MODE_REAL=2}; enum{ACCOUNT_BALANCE,ACCOUNT_MARGIN_FREE};
enum{SYMBOL_TRADE_STOPS_LEVEL,SYMBOL_EXPIRATION_MODE}; enum{SYMBOL_EXPIRATION_SPECIFIED=4}; enum{SYMBOL_TRADE_TICK_SIZE,SYMBOL_VOLUME_STEP,SYMBOL_VOLUME_MIN,SYMBOL_VOLUME_MAX};
enum{POSITION_MAGIC,POSITION_TIME}; enum{POSITION_SYMBOL}; enum{POSITION_PRICE_OPEN,POSITION_SL,POSITION_VOLUME,POSITION_PROFIT}; enum{ORDER_MAGIC,ORDER_TIME_SETUP}; enum{ORDER_SYMBOL}; enum{ORDER_SL,ORDER_PRICE_OPEN,ORDER_VOLUME_CURRENT};
enum{DEAL_MAGIC,DEAL_ENTRY,DEAL_POSITION_ID,DEAL_ORDER,DEAL_TYPE,DEAL_TIME}; enum{DEAL_SYMBOL}; enum{DEAL_PRICE,DEAL_VOLUME,DEAL_COMMISSION,DEAL_PROFIT,DEAL_SWAP}; enum{DEAL_ENTRY_IN,DEAL_ENTRY_OUT}; enum{DEAL_TYPE_BUY,DEAL_TYPE_SELL};
enum{TRADE_RETCODE_PLACED=10008,TRADE_RETCODE_DONE=10009,TRADE_RETCODE_DONE_PARTIAL=10010,TRADE_RETCODE_REJECT=10006,TRADE_RETCODE_INVALID_STOPS=10016};
enum{FILE_WRITE=1,FILE_CSV=2,FILE_ANSI=4,FILE_COMMON=8}; enum{INVALID_HANDLE=-1,TERMINAL_COMMONDATA_PATH=0}; enum{TERMINAL_TRADE_ALLOWED=1}; enum{ACCOUNT_CURRENCY}; enum{WHOLE_ARRAY=-1,CP_UTF8=65001};
// ---- sàn giả
string _Symbol="XAUUSDm"; double _Point=0.01; int _Digits=2;
struct Srv{ bool tester=true; int stops=0; bool expiry=true; double slip=0.55e-4,sprd=0.82e-4; int reject=0; double bal=100000; datetime now=0; double bid=0,ask=0; bool open=false;
 std::vector<MqlRates> bar[3];
 struct O{ulong t;int side;double px,sl,lot;datetime exp,setup;string sym;long mg;bool filled=false;}; std::vector<O> ord,hist; 
 struct P{ulong t;int side;double px,sl,lot;datetime at;}; std::vector<P> pos;
 struct D{ulong t;long pid;ulong ord;int side;int entry;double px,lot,profit;datetime at;}; std::vector<D> deals; ulong id=1; uint ret=0; long sel=-1; int maxpos=0; } S;
int secs[3]={60,300,3600};
long MQLInfoInteger(int k){return k==MQL_TESTER?S.tester:k==MQL_TRADE_ALLOWED?1:0;} long TerminalInfoInteger(int){return 1;} string AccountInfoString(int){return "USD";}
bool MathIsValidNumber(double x){return std::isfinite(x);} void ResetLastError(){} uint64_t GetTickCount64(){return (uint64_t)S.now*1000+1000;}
int StringReplace(string&s,const string&a,const string&b){size_t p=0;int n=0;while((p=s.find(a,p))!=std::string::npos){s.replace(p,a.size(),b);p+=b.size();n++;}return n;} void StringTrimLeft(string&s){s.erase(0,s.find_first_not_of(" \t"));} void StringTrimRight(string&s){s.erase(s.find_last_not_of(" \t")+1);}
int StringToCharArray(const string&s,Arr<char>&a,int,int,int){a.v.assign(s.begin(),s.end());a.v.push_back(0);return a.v.size();}
// Ghi lại mọi gói bot gửi lên app: giờ sàn, tab, nội dung. netDown = giả mất mạng
FILE*g_net=0;bool g_netDown=false; int WebRequest(const string&,const string&,const string&,int,Arr<char>&d,Arr<char>&,string&){if(g_netDown)return -1;if(g_net){fprintf(g_net,"%lld\t",S.now);fwrite(d.v.data(),1,d.v.size(),g_net);fputc('\n',g_net);}return 200;} long g_mode=0; long AccountInfoInteger(int k){return k==ACCOUNT_TRADE_MODE?g_mode:1;} double AccountInfoDouble(int k){return S.bal;}
long SymbolInfoInteger(const string&,int k){return k==SYMBOL_TRADE_STOPS_LEVEL?S.stops:(S.expiry?15:3);} double SymbolInfoDouble(const string&,int k){return k==SYMBOL_VOLUME_MAX?100:0.01;}
bool SymbolInfoTick(const string&,MqlTick&t){t={S.now,S.bid,S.ask,0};return S.now>0;}
datetime TimeCurrent(){return S.now;} datetime TimeTradeServer(){return S.now;} datetime TimeGMT(){return S.now;} int GetLastError(){return 0;} string TerminalInfoString(int){return "Common";}
void EventSetTimer(int){} void EventKillTimer(){}
bool OrderCalcProfit(int ty,const string&,double lot,double a,double b,double&o){o=(ty==ORDER_TYPE_BUY?1:-1)*(b-a)*100*lot;return true;}
bool OrderCalcMargin(int,const string&,double lot,double px,double&o){o=lot*100*px/500;return true;}
int CopyRates(const string&,int tf,int st,int n,Arr<MqlRates>&r){auto&b=S.bar[tf];i64 e=(i64)b.size()-st,s=std::max<i64>(0,e-n);if(e<=0)return -1;r.v.assign(b.begin()+s,b.begin()+e);return (int)r.v.size();}
int CopyRates(const string&,int tf,datetime a,datetime z,Arr<MqlRates>&r){auto&b=S.bar[tf];auto c=[](const MqlRates&x,datetime t){return x.time<t;};auto l=std::lower_bound(b.begin(),b.end(),a,c),h=std::lower_bound(b.begin(),b.end(),z+1,c);r.v.assign(l,h);return r.v.empty()?-1:(int)r.v.size();}
int PositionsTotal(){return S.pos.size();} ulong PositionGetTicket(int i){S.sel=i;return S.pos[i].t;} bool PositionSelectByTicket(ulong t){for(size_t i=0;i<S.pos.size();i++)if(S.pos[i].t==t){S.sel=i;return true;}return false;}
long PositionGetInteger(int k){return k==POSITION_MAGIC?23122029:S.pos[S.sel].at;} string PositionGetString(int){return _Symbol;} double PositionGetDouble(int k){auto&p=S.pos[S.sel];return k==POSITION_PRICE_OPEN?p.px:k==POSITION_SL?p.sl:k==POSITION_VOLUME?p.lot:p.side*((p.side>0?S.bid:S.ask)-p.px)*100*p.lot;}
long osel=-1; int OrdersTotal(){return S.ord.size();} ulong OrderGetTicket(int i){osel=i;return S.ord[i].t;} bool OrderSelect(ulong t){for(size_t i=0;i<S.ord.size();i++)if(S.ord[i].t==t){osel=i;return true;}return false;}
long OrderGetInteger(int k){return k==ORDER_MAGIC?23122029:S.ord[osel].setup;} string OrderGetString(int){return _Symbol;} double OrderGetDouble(int k){auto&o=S.ord[osel];return k==ORDER_SL?o.sl:k==ORDER_PRICE_OPEN?o.px:o.lot;}
std::vector<int> hs,hd; bool HistorySelect(datetime a,datetime b){hs.clear();hd.clear();for(size_t i=0;i<S.hist.size();i++)if(S.hist[i].setup>=a&&S.hist[i].setup<=b)hs.push_back(i);for(size_t i=0;i<S.deals.size();i++)if(S.deals[i].at>=a&&S.deals[i].at<=b)hd.push_back(i);return true;}
int HistoryOrdersTotal(){return hs.size();} ulong HistoryOrderGetTicket(int i){return S.hist[hs[i]].t;} long HistoryOrderGetInteger(ulong t,int k); string HistoryOrderGetString(ulong,int){return _Symbol;}
std::unordered_map<ulong,int> hix,dix; long HistoryOrderGetInteger(ulong t,int k){return k==ORDER_TIME_SETUP?S.hist[hix[t]].setup:23122029;} double HistoryOrderGetDouble(ulong t,int k){auto&o=S.hist[hix[t]];return k==ORDER_SL?o.sl:o.px;}
int HistoryDealsTotal(){return hd.size();} ulong HistoryDealGetTicket(int i){return S.deals[hd[i]].t;} string HistoryDealGetString(ulong,int){return _Symbol;}
long HistoryDealGetInteger(ulong t,int k){auto&d=S.deals[dix[t]];switch(k){case DEAL_MAGIC:return 23122029;case DEAL_ENTRY:return d.entry;case DEAL_POSITION_ID:return d.pid;case DEAL_ORDER:return d.ord;case DEAL_TYPE:return d.side>0?0:1;default:return d.at;}}
double HistoryDealGetDouble(ulong t,int k){auto&d=S.deals[dix[t]];return k==DEAL_PRICE?d.px:k==DEAL_VOLUME?d.lot:k==DEAL_PROFIT?d.profit:0;}
FILE*fo=0; int FileOpen(const string&n,int,char){fo=fopen(n.c_str(),"w");return fo?1:-1;} void FileClose(int){fclose(fo);} template<class...A> void FileWrite(int,A...a){std::ostringstream o;bool f=true;((o<<(f?"":",")<<a,f=false),...);fprintf(fo,"%s\n",o.str().c_str());}
void addDeal(int side,int entry,double px,double lot,double pr,long pid,ulong ord){S.deals.push_back({S.id,pid,ord,side,entry,px,lot,pr,S.now});dix[S.id]=S.deals.size()-1;S.id++;}
void toHist(Srv::O o){S.hist.push_back(o);hix[o.t]=S.hist.size()-1;}
void openPos(Srv::O o,double px){toHist(o);S.pos.push_back({o.t,o.side,px,o.sl,o.lot,S.now});S.maxpos=std::max(S.maxpos,(int)S.pos.size());addDeal(o.side,0,px,o.lot,0,o.t,o.t);}
void closePos(size_t i,double px){auto p=S.pos[i];double pr=p.side*(px-p.px)*100*p.lot;S.bal+=pr;addDeal(-p.side,1,px,p.lot,pr,p.t,S.id+1000000);S.pos.erase(S.pos.begin()+i);}
#define const_string const string&
struct CTrade{ void SetExpertMagicNumber(long){} void SetDeviationInPoints(int){} void SetTypeFillingBySymbol(const string&){} void LogLevel(int){} uint ResultRetcode(){return S.ret;} string ResultRetcodeDescription(){return string(S.ret==10016?"invalid stops":S.ret==10006?"rejected":"done");}
 bool chk(int side,double px,double sl){ if(S.reject>0){S.reject--;S.ret=10006;return false;} if((side>0?px-sl:sl-px)<S.stops*_Point){S.ret=10016;return false;} return true;}
 bool stop(int side,double lot,double px,double sl,int tt,datetime ex){ if(!chk(side,px,sl))return false; if((side>0?px-S.ask:S.bid-px)<S.stops*_Point-1e-9||(side>0?px<=S.ask:px>=S.bid)){ if((side>0?px<S.ask-1e-9:px>S.bid+1e-9)||S.stops){S.ret=10016;return false;} } S.ord.push_back({S.id++,side,px,sl,lot,tt==ORDER_TIME_SPECIFIED?ex:0,S.now,_Symbol,0});S.ret=10008;return true;}
 bool BuyStop(double l,double p,const string&,double sl,double,ENUM_ORDER_TYPE_TIME t,datetime e,const string&){return stop(1,l,p,sl,t,e);} bool SellStop(double l,double p,const string&,double sl,double,ENUM_ORDER_TYPE_TIME t,datetime e,const string&){return stop(-1,l,p,sl,t,e);}
 bool mk(int side,double lot,double sl){double px=side>0?S.ask:S.bid;if(!chk(side,px,sl))return false;openPos({S.id++,side,px,sl,lot,0,S.now,_Symbol,0},px*(1+side*S.slip));S.ret=10009;return true;}
 bool Buy(double l,const string&,double,double sl,double,const string&){return mk(1,l,sl);} bool Sell(double l,const string&,double,double sl,double,const string&){return mk(-1,l,sl);}
 bool PositionClose(ulong t){ if(S.reject>0){S.reject--;S.ret=10006;return false;} for(size_t i=0;i<S.pos.size();i++)if(S.pos[i].t==t){closePos(i,S.pos[i].side>0?S.bid:S.ask);S.ret=10009;return true;}return false;}
 bool OrderDelete(ulong t){for(size_t i=0;i<S.ord.size();i++)if(S.ord[i].t==t){toHist(S.ord[i]);S.ord.erase(S.ord.begin()+i);S.ret=10009;return true;}return false;} };
