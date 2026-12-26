#include "mql5.h"
long TimViThe_(); 
#include "ea.inc"
struct Bar{i64 utc;double o,h,l,c;int len;};
bool usdst(i64 u){return MuaHeMy(u);} 
i64 toSrv(i64 utc,int dh){ if(dh==1)return utc-(usdst(utc)?4:5)*3600+7*3600; if(dh==2)return utc+(MuaHeAu(utc)?3:2)*3600; if(dh==3)return utc; if(dh==4)return utc+7200; return utc+10800; }
void bars(double p){for(int k=0;k<3;k++){auto&b=S.bar[k];i64 t=S.now/secs[k]*secs[k];if(b.empty()||b.back().time!=t)b.push_back({t,p,p,p,p,1,0,0});else{auto&x=b.back();x.high=std::max(x.high,p);x.low=std::min(x.low,p);x.close=p;x.tick_volume++;}}}
void tick(i64 t,double p,bool op,bool alive){ S.now=t;S.bid=p;S.ask=NormalizeDouble(p*(1+S.sprd),2);bars(p);double sp=S.ask-S.bid;
 for(size_t i=0;i<S.pos.size();){auto q=S.pos[i];bool hit=q.side>0?S.bid<=q.sl:S.ask>=q.sl;if(hit){double x=op?(q.side>0?S.bid:S.ask):q.sl;closePos(i,x*(1-q.side*S.slip));}else i++;}
 for(size_t i=0;i<S.ord.size();){auto o=S.ord[i];if(o.exp&&t>=o.exp){toHist(o);S.ord.erase(S.ord.begin()+i);continue;}bool hit=o.side>0?S.ask>=o.px:S.bid<=o.px;if(hit){S.ord.erase(S.ord.begin()+i);double x=op?(o.side>0?S.ask:S.bid):o.px;openPos(o,x*(1+o.side*S.slip));}else i++;}
 (void)sp; if(alive){OnTick(); if(!S.tester)OnTimer();} }
int main(int c,char**v){ // dh file mode seed
 int dh=atoi(v[1]);std::string mode=c>2?v[2]:"";bool fine=c>3;S.stops=mode=="stops"?300:mode=="stops50"?50:0;if(mode=="noexp")S.expiry=false;if(mode=="live"||mode=="restart"||mode=="offline")S.tester=false;
 std::vector<Bar>B;FILE*f=fopen("bars.bin","rb");double r[6];while(fread(r,8,6,f)==6)B.push_back({(i64)r[0],r[1],r[2],r[3],r[4],(int)r[5]});fclose(f);
 if(getenv("BAL"))S.bal=atof(getenv("BAL")); if(getenv("NET")){g_net=fopen(getenv("NET"),"w");} std::mt19937 g(7); g_quiet=false; if(OnInit()!=INIT_SUCCEEDED){puts("INIT FAIL");return 1;} if(!S.tester)g_quiet=true; if(g_net)g_key="ADV-TEST"; bool alive=true; i64 back=0;
 i64 from=getenv("FROM")?atoll(getenv("FROM")):0; FILE*net=g_net;
 for(auto&b:B){ i64 s=toSrv(b.utc,dh); g_net=b.utc>=from?net:0;
  if(mode=="restart"&&g()%200==0){OnDeinit(0);g_ngay=-1;g_tuan=-1;g_dh=1;g_huong=0;g_coVung=g_daDat=g_xong=false;g_lyDo="";OnInit();}
  if(mode=="reject"&&g()%50==0)S.reject=g()%4;
  if(mode=="offline"){if(alive&&g()%800==0){alive=false;back=s+(g()%240)*60;}if(!alive&&s>=back)alive=true;}
  double a[4]={b.o,0,0,b.c};bool up=fabs(b.o-b.h)<fabs(b.o-b.l);a[1]=up?b.h:b.l;a[2]=up?b.l:b.h;int q=b.len/4;
  if(fine){double last=a[0];tick(s,NormalizeDouble(a[0],2),true,alive);for(int k=1;k<4;k++){double st=0.10,d=a[k]-last;int m=std::max(1,(int)(fabs(d)/st));for(int z=1;z<=m;z++)tick(s+(k-1)*q+(i64)((k==3?b.len-1-2*q:q)*(double)z/m),NormalizeDouble(last+d*z/m,2),false,alive);last=a[k];}continue;}
  for(int k=0;k<4;k++)tick(s+(k==3?b.len-1:k*q),NormalizeDouble(a[k],2),k==0,alive); }
 g_quiet=false;S.tester=true;OnTester();printf("vi the toi da cung luc %d, con mo %zu, lenh cho con %zu, von cuoi %.0f\n",S.maxpos,S.pos.size(),S.ord.size(),S.bal);if(mode=="live")printf("%s\n",g_comment.c_str());}
