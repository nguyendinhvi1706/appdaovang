import pandas as pd, numpy as np, ctypes as ct, itertools, sys
f=pd.read_pickle('fine.pkl'); dv=f.day.values; ch=np.flatnonzero(np.r_[True,dv[1:]!=dv[:-1]]); st=ch.astype(np.int32); en=np.r_[ch[1:],len(f)].astype(np.int32)
DAYS=pd.DatetimeIndex(dv[ch]); nd=len(DAYS); mn=f['min'].values.astype(np.int32); o,h,l,c=(f[x].values.astype(float).copy() for x in 'ohlc')
Hd=np.maximum.reduceat(h,ch); Ld=np.minimum.reduceat(l,ch); C=c[en-1]; pc=np.r_[np.nan,C[:-1]]; TR=np.fmax(Hd-Ld,np.fmax(abs(Hd-pc),abs(Ld-pc)))
ATR=pd.Series(TR).rolling(14).mean().shift().values.copy()
def trend(n): c_=pd.Series(C); return np.nan_to_num(np.sign(c_.shift(1)-c_.shift(1+n)).values).copy()
lib=ct.CDLL('/home/claude/research/orb.so'); P=lambda x:x.ctypes.data_as(ct.c_void_p)
def orb(a,m,stopK,tpR,tr=None,kend=1380,exitm=1380):
    b=[np.zeros(nd,np.int32)]+[np.zeros(nd) for _ in range(4)]+[np.zeros(nd,np.int32) for _ in range(2)]; T=trend(tr) if tr else None
    n=lib.orb(nd,P(st),P(en),P(mn),P(o),P(h),P(l),P(c),P(ATR),P(T) if tr else None,a,m,kend,exitm,ct.c_double(stopK or 0),ct.c_double(tpR or 0),0,*[P(x) for x in b])
    t=pd.DataFrame({k:v[:n] for k,v in zip(['i','side','en','risk','ex','stop','both'],b)},index=DAYS[b[0][:n]]); return t
def R(t,cost='nay',slip=.3):  # cost: 'nay' = 1,1bp/lượt (0,4$ ở giá ~3.700); hoặc số $; slip bp mỗi lệnh dừng
    c_=1.1e-4*t.en if cost=='nay' else cost
    return (t.side*(t.ex-t.en)-c_-slip*1e-4*t.en*(1+t.stop))/t.risk
def ts(r): return r.mean()/r.std()*len(r)**.5 if len(r)>30 else 0
if __name__=='__main__':
    rows=[]
    for a,m,sk,tp,tr in itertools.product((540,600,900,930,960,990),(15,30,60,120),(None,.25,.5),(None,1.5,3),(None,50,100)):
        t=orb(a,m,sk,tp,tr); r=R(t); d=dict(giờNY=f"{(a//60-7)%24:02d}:{a%60:02d}",m=m,sl=sk,tp=tp,tr=tr,n=len(r),both=int(t.both.sum()))
        for nm,x,y in(('A','2012','2018'),('B','2019','2023'),('C','2024','2026')): z=r.loc[x:y]; d[nm+'t']=ts(z); d[nm+'R']=z.sum()
        d['gross']=ts(R(t,0,0)); rows.append(d)
    x=pd.DataFrame(rows); x.to_pickle('orb.pkl'); pd.set_option('display.width',220)
    print(x.groupby(['giờNY','m'])[['At','Bt','Ct','gross']].mean().round(2).to_string())
    print(x.sort_values('At',ascending=False).head(12).round(2).to_string()); z=x[(x.At>1)&(x.Bt>1)]; print('qua A,B:',len(z),'/',len(x)); print(z.sort_values('Bt',ascending=False).head(12).round(2).to_string())
