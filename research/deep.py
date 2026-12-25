import numpy as np, pandas as pd, itertools, glob
import orblab as L
ts=lambda r:r.mean()/r.std()*len(r)**.5 if len(r)>20 else 0
def net(t,c=.55,s=.3): return (t.side*(t.ex-t.en)-c*1e-4*t.en-s*1e-4*t.en*(1+t.stop))/t.risk
rows=[]
for a,m,sk,tp,tr in itertools.product((540,600,900,930,960,990,1020,1050),(30,60,90,120),(None,.5),(None,3),(50,100,200)):
    r=net(L.orb(a,m,sk,tp,tr)); rows.append((f"{(a//60-7)%24:02d}:{a%60:02d}",m,sk or 0,tp or 0,tr,ts(r[:'2018']),ts(r['2019':'2023']),ts(r['2024':]),ts(r)))
x=pd.DataFrame(rows,columns=['a','m','sl','tp','tr','A','B','C','all'])
print(x.groupby('a')[['A','B','C','all']].mean().round(2)); y=x[x.a.isin(['09:30'])]; print(y.groupby(['m'])[['A','B','C','all']].mean().round(2)); print(y.groupby(['tr'])[['A','B','C','all']].mean().round(2)); print(y.groupby(['sl','tp'])[['A','B','C','all']].mean().round(2))
# LUẬT TRUNG TÂM: 9:30 NY, vùng 60', xu hướng 100 ngày, SL cạnh đối diện, không TP, đóng 16:00 NY
def show(t,c,s=.3):
    r=net(t,c,s); e=r.cumsum(); return f"n={len(r)} thắng={(r>0).mean():.0%} TB={r.mean():+.3f}R tổng={r.sum():+.0f}R t={ts(r):.2f} [{ts(r[:'2018']):.2f} {ts(r['2019':'2023']):.2f} {ts(r['2024':]):.2f}] sụt={(e-e.cummax()).min():.0f}R"
t=L.orb(990,60,None,None,100)
for nm,u in (('SL đối diện, không TP',t),('SL đối diện, TP 3R',L.orb(990,60,None,3,100)),('SL 0.5ATR',L.orb(990,60,.5,None,100)),('KHÔNG lọc xu hướng',L.orb(990,60,None,None,None))):
    print('\n##',nm); 
    for c in(0,.44,.55,.82,1.37,2.74): print(f"  spread {c*.365:.2f}$ (vàng 3650)",show(u,c))
r=net(t,.82); print('theo năm (spread 0,30$):',r.groupby(r.index.year).sum().round(1).to_dict()); print('mua/bán:',{k:(len(v),round(v.sum(),1),round(ts(v),2)) for k,v in r.groupby(t.side)})
print('SL theo % giá, trung vị theo năm:',(t.risk/t.en*100).groupby(t.index.year).median().round(2).to_dict()); t.to_pickle('rule.pkl')
