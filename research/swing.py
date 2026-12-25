import pandas as pd, numpy as np, glob, itertools
P='/home/claude/soberctrader/xauusd/phase2/'
x=pd.concat([pd.read_csv(f,names=list('dtohlcv'),compression='gzip') for f in sorted(glob.glob(P+'*D1*'))]); x.index=pd.to_datetime(x.d)+pd.Timedelta(days=1)
x=x[list('ohlc')]; x=x[~x.index.duplicated()].sort_index(); x=x[x.index.dayofweek<5]
print(len(x),x.index[0].date(),x.index[-1].date(),x.c.iloc[[0,-1]].tolist())
FF=dict(zip(range(1998,2027),[5.35,4.97,6.24,3.88,1.67,1.13,1.35,3.22,4.97,5.02,1.92,.16,.18,.10,.14,.11,.09,.13,.40,1.0,1.83,2.16,.37,.08,1.68,5.02,5.14,4.2,3.8]))
rf=pd.Series([FF[y] for y in x.index.year],index=x.index)/100
days=pd.Series(x.index,index=x.index).diff().dt.days.fillna(1)
ret=x.c.pct_change().fillna(0)
MK=2.5/100 # phần chênh sàn CFD cộng vào phí qua đêm
swapL=(rf+MK)/365*days; swapS=-(rf-MK)/365*days   # bán: nhận rf−2,5% (âm khi lãi suất thấp)
vol=ret.ewm(span=40).std()*252**.5
def bt(sig,tv=None,cost=1.5e-4,swap=True):
    p=sig.shift(1).fillna(0)                       # tín hiệu cuối ngày → vào phiên sau
    if tv: p=p*(tv/vol.shift(1)).clip(upper=2).fillna(0)
    r=p*ret-p.diff().abs().fillna(0)*cost
    if swap: r=r-np.where(p>0,p*swapL,-p*swapS)
    return r,p
def rep(r,a=None,b=None):
    r=r.loc[a:b]; e=(1+r).cumprod(); y=len(r)/259; s=r.mean()/r.std()*259**.5 if r.std()>0 else 0
    return f"{e.iloc[-1]**(1/y)*100-100:+6.1f}%/năm Sharpe {s:+.2f} sụt {100*(e/e.cummax()-1).min():6.1f}%"
c=x.c
S={'Mua & giữ (không swap - vàng miếng)':(pd.Series(1.,x.index),False),'Mua & giữ CFD':(pd.Series(1.,x.index),True)}
def mom(n): return np.sign(c-c.shift(n)).fillna(0)
def sma(n): return np.sign(c-c.rolling(n).mean()).fillna(0)
def don(n,m,short):
    hi=x.h.rolling(n).max().shift(); lo=x.l.rolling(n).min().shift(); xl=x.l.rolling(m).min().shift(); xh=x.h.rolling(m).max().shift(); p=0;o=[]
    for i in range(len(x)):
        ci=c.iloc[i]
        if p>0 and ci<xl.iloc[i]: p=0
        if p<0 and ci>xh.iloc[i]: p=0
        if p==0 and ci>hi.iloc[i]: p=1
        elif p==0 and short and ci<lo.iloc[i]: p=-1
        o.append(p)
    return pd.Series(o,x.index,dtype=float)
for n in (20,50,100,200,250): S[f'Động lượng {n} – chỉ mua']=(mom(n).clip(lower=0),True); S[f'Động lượng {n} – mua/bán']=(mom(n),True)
for n in (50,100,200): S[f'Trên TB {n} – chỉ mua']=(sma(n).clip(lower=0),True)
for n,m in((20,10),(55,20),(100,50)): S[f'Phá kênh {n}/{m} – chỉ mua']=(don(n,m,0),True); S[f'Phá kênh {n}/{m} – mua/bán']=(don(n,m,1),True)
ens=(mom(20).clip(lower=0)+mom(60).clip(lower=0)+mom(120).clip(lower=0)+mom(250).clip(lower=0))/4; S['Gộp 20/60/120/250 – chỉ mua']=(ens,True)
S['Gộp 20/60/120/250 – mua/bán']=((mom(20)+mom(60)+mom(120)+mom(250))/4,True)
if __name__=="__main__":
  for k,(s,sw) in S.items():
      r,p=bt(s,None,swap=sw); print(k.ljust(40),'|1999-2011',rep(r,'1999','2011'),'|2012-2018',rep(r,'2012','2018'),'|2019-2026',rep(r,'2019','2026'),'| đổi lệnh/năm',round(p.diff().abs().sum()/28/ (1 if p.max()<=1 else 1),0))
