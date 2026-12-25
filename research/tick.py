import pandas as pd, numpy as np, glob
import orblab as L
P='/home/claude/soberctrader/xauusd/phase2/'
x=pd.concat([pd.read_csv(f,names=list('dtohlcv'),compression='gzip') for f in sorted(glob.glob(P+'*t100*'))]); x.index=pd.to_datetime(x.d+' '+x.t); x=x[~x.index.duplicated()].sort_index()[list('ohlc')]
ny=x.index.tz_localize('UTC').tz_convert('America/New_York').tz_localize(None); s=ny+pd.Timedelta(hours=7); x['day']=s.normalize(); x['m']=s.hour*60+s.minute
x=x[(x.m>=990)&(x.m<1385)]; T=dict(zip(L.DAYS,L.trend(100))); rows=[]
for d,g in x.groupby('day'):
    tr=T.get(d,0); 
    if not tr: continue
    m=g.m.values; o,h,l,c=(g[k].values for k in 'ohlc'); a=m<1050
    if a.sum()<5 or (~a).sum()<5: continue
    hi,lo=h[a].max(),l[a].min(); i0=a.sum(); hh,ll=h[i0:],l[i0:]
    u=np.argmax(hh>hi) if (hh>hi).any() else 10**9; w=np.argmax(ll<lo) if (ll<lo).any() else 10**9
    if min(u,w)==10**9 or m[i0+min(u,w)]>=1380 or u==w: continue
    sd=1 if u<w else -1
    if sd!=tr: continue
    k=i0+min(u,w); lv=hi if sd>0 else lo; sl=lo if sd>0 else hi
    worst=h[k] if sd>0 else l[k]                         # khớp ở giá XẤU NHẤT của 100 tick phá vùng
    ex=None; q=k+1
    st=(l[q:]<=sl) if sd>0 else (h[q:]>=sl); e=np.argmax(m[q:]>=1380) if (m[q:]>=1380).any() else len(m)-q-1
    if st.any() and np.argmax(st)<e: j=q+np.argmax(st); ex=sl; exw=l[j] if sd>0 else h[j]
    else: ex=exw=o[q+e] if q+e<len(o) else c[-1]
    rk=hi-lo; rows.append((d,sd,lv,worst,ex,exw,rk))
t=pd.DataFrame(rows,columns=['d','sd','lv','w','ex','exw','rk']).set_index('d'); ts=lambda r:r.mean()/r.std()*len(r)**.5
g=t.sd*(t.ex-t.lv)/t.rk; b=t.sd*(t.exw-t.w)/t.rk; sp=lambda c:c/3650*t.lv/t.rk
print('n',len(t),'trượt TB khi vào ($):',round((t.sd*(t.w-t.lv)).mean(),2),'trung vị',round((t.sd*(t.w-t.lv)).median(),2),'SL $ trung vị 2026:',round(t.rk['2026'].median(),1))
for nm,r in(('khớp đúng mức',g),('khớp XẤU NHẤT trong 100 tick',b)):
    for c in(0,.2,.3,.5): z=r-sp(c); print(nm.ljust(30),f"spread {c}$: tổng {z.sum():+.1f}R TB {z.mean():+.3f} t {ts(z):.2f}")
z=L.R(L.orb(990,60,None,None,100),0,0)['2021':]; print('nến M5 gộp cùng kỳ:',len(z),round(z.sum(),1))
tt=pd.to_datetime(t.index); 
