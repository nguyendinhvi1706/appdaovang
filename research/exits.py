import numpy as np, pandas as pd
import orblab as L
ts=lambda r:r.mean()/r.std()*len(r)**.5
def net(t,c=.55,s=.55): return (t.side*(t.ex-t.en)-c*1e-4*t.en-s*1e-4*t.en*(1+t.stop))/t.risk
def line(nm,r): e=r.cumsum(); print(nm.ljust(46),f"n={len(r)} thắng={(r>0).mean():.0%} TB={r.mean():+.3f} tổng={r.sum():+.0f}R t={ts(r):.2f} [{ts(r[:'2018']):.2f} {ts(r['2019':'2023']):.2f} {ts(r['2024':]):.2f}] sụt={(e-e.cummax()).min():.0f}")
print('phí: spread 0,20$ + trượt 0,20$ mỗi lệnh dừng (ở giá 3.650)')
for ex,l in((1080,'11:00'),(1140,'12:00 (0h VN)'),(1200,'13:00'),(1260,'14:00'),(1320,'15:00'),(1380,'16:00 (4h VN)')):
    line(f'đóng {l} NY',net(L.orb(990,60,None,None,100,1380 if ex>1260 else ex-30,ex)))
for tp in(1,1.5,2,3): line(f'TP {tp}R hoặc 16:00',net(L.orb(990,60,None,tp,100)))
# giữ qua đêm tới 07:00 VN (00:00 UTC) có SL, cộng swap
f=L.f; t=L.orb(990,60,None,None,100); idx=f.index; day=f.day.values; H=f.h.values; Lo=f.l.values; O=f.o.values; C=f.c.values
def hold(t,h_after):
    out=[]
    FF=dict(zip(range(2012,2027),[.14,.11,.09,.13,.40,1.0,1.83,2.16,.37,.08,1.68,5.02,5.14,4.2,3.8]))
    for d,r in t.iterrows():
        if r.stop: out.append(r.ex); continue
        i=int(np.searchsorted(day,np.datetime64(d),'right')); j=i; sl=r.en-r.side*r.risk; ex=None  # đầu phiên sau
        tm=0; t0=idx[min(i,len(idx)-1)]
        while j<len(idx) and idx[j]<t0+pd.Timedelta(hours=h_after):
            if (r.side>0 and Lo[j]<=sl) or (r.side<0 and H[j]>=sl): ex=min(sl,O[j]) if r.side>0 else max(sl,O[j]); break
            j+=1
        if ex is None: ex=O[min(j,len(idx)-1)]
        n=3 if d.dayofweek==4 else 1; rf=FF[d.year]/100; sw=((rf+.025) if r.side>0 else (.025-rf))/365*n*r.en
        out.append(ex-r.side*sw)
    u=t.copy(); u['ex']=out; return u
line('giữ tới ~7h sáng VN hôm sau (có swap)',net(hold(t,2))); line('giữ tới ~13h VN hôm sau (có swap)',net(hold(t,8)))
r=net(t); m=r.groupby(r.index.to_period('M')).sum(); print('tháng có lãi',(m>0).mean().round(2),'tệ nhất',m.min().round(1),'tốt nhất',m.max().round(1),'lệnh/tháng',round(len(r)/len(m),1)); 
roll=[r.iloc[i:i+60].sum() for i in range(0,len(r)-60,5)]; print('60 lệnh liên tiếp: 5%',np.percentile(roll,5).round(1),'50%',np.percentile(roll,50).round(1),'95%',np.percentile(roll,95).round(1)); s=(r<0).astype(int); print('chuỗi thua dài nhất',max(len(list(g)) for k,g in __import__('itertools').groupby(s) if k))
print('sd R',r.std().round(3),'TB',r.mean().round(3))
