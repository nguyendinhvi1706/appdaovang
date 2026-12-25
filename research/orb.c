#include <math.h>
// mô phỏng phá vùng: trả R gộp, entry, risk, cờ stop, cờ nến phá 2 cạnh. Chỉ tối đa 1 lệnh/ngày.
int orb(int nd,const int*st,const int*en,const int*mn,const double*o,const double*h,const double*l,const double*c,
 const double*atr,const double*tr,int a,int m,int kend,int exitm,double stopK,double tpR,int revSame,
 int*oi,double*oside,double*oen,double*ork,double*oex,int*ostop,int*oboth){
 int n=0;
 for(int d=0;d<nd;d++){ if(!(atr[d]>0))continue; double hi=-1e18,lo=1e18;int j=st[d],cnt=0;
  for(;j<en[d]&&mn[j]<a+m;j++) if(mn[j]>=a){ if(h[j]>hi)hi=h[j]; if(l[j]<lo)lo=l[j]; cnt++; }
  if(cnt<1||j>=en[d])continue; double rg=hi-lo; if(rg<=0)continue;
  for(;j<en[d]&&mn[j]<kend;j++){ int u=h[j]>hi,w=l[j]<lo; if(!u&&!w)continue;
   int both=u&&w; int sd; if(both) sd = (fabs(o[j]-hi)<fabs(o[j]-lo))?1:-1; else sd=u?1:-1;
   if(tr&&tr[d]!=0&&tr[d]!=sd)break; if(tr&&tr[d]==0)break;
   double e=sd>0?fmax(hi,o[j]):fmin(lo,o[j]); double rk=stopK>0?stopK*atr[d]:rg; double sl=e-sd*rk,tp=tpR>0?e+sd*tpR*rk:0;
   double ex=NAN;int s=0;
   for(int k=j;k<en[d];k++){ if(k>j&&mn[k]>=exitm){ex=o[k];break;}
     if(sd>0){ if(l[k]<=sl){ex=(k>j)?fmin(sl,o[k]):sl;s=1;break;} if(tpR>0&&k>j&&h[k]>=tp){ex=fmax(tp,o[k]);break;} }
     else { if(h[k]>=sl){ex=(k>j)?fmax(sl,o[k]):sl;s=1;break;} if(tpR>0&&k>j&&l[k]<=tp){ex=fmin(tp,o[k]);break;} } }
   if(isnan(ex))ex=c[en[d]-1];
   oi[n]=d;oside[n]=sd;oen[n]=e;ork[n]=rk;oex[n]=ex;ostop[n]=s;oboth[n]=both;n++;break; } }
 return n; }
