import numpy as np, pandas as pd, itertools, sys, time
import orblab as L
from multiprocessing import Pool
GR=list(itertools.product((540,600,900,930,960,990),(30,60,120),(None,.5),(None,1.5,3),(50,100)))
yr=L.DAYS.year.values
def evalall(cost):
    out=[]
    for a,m,sk,tp,tr in GR:
        t=L.orb(a,m,sk,tp,tr); r=((t.side*(t.ex-t.en)-cost*1e-4*t.en-.3e-4*t.en*(1+t.stop))/t.risk).values; y=t.index.year.values
        f=lambda k:(k.mean()/k.std()*len(k)**.5) if len(k)>30 else 0
        out.append((f(r),f(r[y<=2018]),f(r[(y>=2019)&(y<=2023)]),f(r[y>=2024])))
    return np.array(out)
O0,H0,L0,C0=(x.copy() for x in (L.o,L.h,L.l,L.c)); lo_=np.log(O0); 
def flip(seed):
    g=np.random.default_rng(seed); s=g.choice([-1.,1.],len(O0)); lp=np.r_[np.log(O0[0]),np.log(C0[:-1])]; gap=lo_-lp; bc=np.log(C0/O0); bh=np.log(H0/O0); bl=np.log(L0/O0)
    c=np.cumsum(s*(gap+bc))+np.log(O0[0]); o=np.r_[np.log(O0[0]),c[:-1]]+s*gap
    h=np.where(s>0,bh,-bl); l=np.where(s>0,bl,-bh); L.o[:]=np.exp(o);L.c[:]=np.exp(c);L.h[:]=np.exp(o+h);L.l[:]=np.exp(o+l)
    ch,en=L.st,L.en; Hd=np.maximum.reduceat(L.h,ch);Ld=np.minimum.reduceat(L.l,ch);C=L.c[en-1];pc=np.r_[np.nan,C[:-1]]
    L.C=C; L.ATR[:]=pd.Series(np.fmax(Hd-Ld,np.fmax(abs(Hd-pc),abs(Ld-pc)))).rolling(14).mean().shift().values
    z=evalall(.55); return z[:,0].max(), z[:,1:].min(axis=1).max(), z[:,0].mean()
if __name__=='__main__':
    for c in(0,.55,1.1):
        z=evalall(c); i=z[:,0].argmax(); j=z[:,1:].min(axis=1).argmax(); print('phí',c,'bp | max t',z[i].round(2),GR[i],'| đều nhất',z[j].round(2),GR[j],'| TB t cả họ',z[:,0].mean().round(2))
    t0=time.time()
    with Pool(2) as p: n=np.array(p.map(flip,range(300),chunksize=5))
    np.save('null.npy',n); a=evalall(.55); A=a[:,0].max();B=a[:,1:].min(axis=1).max();M=a[:,0].mean()
    print('null 300 lần,',round(time.time()-t0),'s'); print('max t: thật',A.round(2),'null 50/95/99%',np.percentile(n[:,0],[50,95,99]).round(2),'p=',(n[:,0]>=A).mean())
    print('đều cả 3 giai đoạn: thật',B.round(2),'null',np.percentile(n[:,1],[50,95,99]).round(2),'p=',(n[:,1]>=B).mean()); print('TB cả họ: thật',M.round(2),'null',np.percentile(n[:,2],[5,50,95,99]).round(2),'p=',(n[:,2]>=M).mean())
