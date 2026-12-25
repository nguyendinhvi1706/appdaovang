#include <math.h>
// ro DCA dung luat EA. gia tri tra ve R (1R = lo toi da cua ro)
int dca(int n,const double*o,const double*h,const double*l,const double*c,const int*hr,const int*day,const double*step,const double*tr,const double*swL,const double*swS,
 int mx,double tpx,int mode,double cbp,int*oi,double*oR,int*ocnt,int*odir,int*oe){
 int m=0,dir=0,cnt=0,lastday=-1,i0=0; double g=0,s=0,sl=0,tp=0,avg=0,cost=0;
 for(int i=0;i<n;i++){
  if(!dir){ if(hr[i]>=21||hr[i]<1)continue; if(!(step[i]>0))continue; int d=mode==1?1:mode==2?-1:(int)tr[i]; if(!d)continue;
    dir=d;g=o[i];s=step[i];cnt=1;avg=g;sl=g-d*mx*s;tp=g+d*tpx*s;cost=cbp*1e-4*g;i0=i;lastday=day[i]; }
  if(day[i]!=lastday){ cost+=cnt*(dir>0?swL[i]:-swS[i])*o[i]; lastday=day[i]; }
  double adv=dir>0?l[i]:h[i],fav=dir>0?h[i]:l[i]; int added=0;
  while(cnt<mx&&(adv-(g-dir*cnt*s))*dir<=0){ double p=g-dir*cnt*s; avg=(avg*cnt+p)/(cnt+1);cnt++;cost+=cbp*1e-4*p;tp=avg+dir*tpx*s;added=1; }
  double ex=NAN; if((adv-sl)*dir<=0){ ex=(dir>0?fmin(sl,o[i]):fmax(sl,o[i])); if(i==i0)ex=sl; cost+=cnt*.3e-4*sl; }
  else if(!added&&(fav-tp)*dir>=0) ex=i>i0&&(o[i]-tp)*dir>0?o[i]:tp;
  if(!isnan(ex)){ double R1=0; for(int k=0;k<mx;k++)R1+=(mx-k)*s; oR[m]=((ex-avg)*dir*cnt-cost)/R1; oi[m]=i;ocnt[m]=cnt;odir[m]=dir;oe[m]=i0;m++;dir=0;cnt=0; } }
 return m; }
