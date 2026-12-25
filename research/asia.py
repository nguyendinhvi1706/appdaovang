import pandas as pd, numpy as np
h=pd.read_pickle('h1.pkl'); H=pd.Timedelta(hours=1)
# phiên giao dịch: ngày = (giờ NY + 7h) → đóng 17:00 New York
ny=h.index.tz_localize('UTC').tz_convert('America/New_York').tz_localize(None)
h['sess']=(ny+pd.Timedelta(hours=7)).normalize()
h=h[h.sess.dt.dayofweek<5]
D=h.groupby('sess').agg(o=('o','first'),h=('h','max'),l=('l','min'),c=('c','last'),n=('c','size')); D=D[D.n>=12]
pc=D.c.shift(); D['tr']=np.maximum(D.h-D.l,np.maximum((D.h-pc).abs(),(D.l-pc).abs())); D['atr']=D.tr.rolling(14).mean()
# lọc RÒ RỈ như bản đã báo cáo: nến ngày UTC (gồm cả giờ 23–24, tức giờ đầu của chính lệnh)
U=h.c.groupby(h.index.normalize()).last()
U=U[U.index.dayofweek<5]
o=h.o.to_dict(); L=h.l; idx=h.index
def run(e0=23,x0=7,filt=True,leak=False,cost=.4,n=20,sl=.5,side=1,slip=.1):
    out=[]
    for i in range(21,len(D)):
        s=D.index[i]                       # phiên s: bắt đầu tối hôm trước (UTC)
        prev=D.iloc[i-1]
        base=s-pd.Timedelta(days=1)
        te=base+pd.Timedelta(hours=e0) if e0>=21 else s+pd.Timedelta(hours=e0)
        tx=s+pd.Timedelta(hours=x0)
        if filt:
            if leak:
                u=U[:base] if False else U.loc[:base]
                if len(u)<21 or not u.iloc[-1]>u.iloc[-21]: continue
            else:
                if i-1-n<0 or not D.c.iloc[i-1]>D.c.iloc[i-1-n]: continue
        if te not in o or tx not in o: continue
        en=o[te]; r=sl*prev.atr
        if not r>0: continue
        w=h.loc[te:tx-H]; 
        if side==1: hit=(w.l<=en-r).any(); ex=en-r-slip if hit else o[tx]
        else: hit=(w.h>=en+r).any(); ex=en+r+slip if hit else o[tx]
        out.append((s,side*(ex-en)-cost,r,en))
    t=pd.DataFrame(out,columns=['s','pnl','risk','en']).set_index('s'); t['R']=t.pnl/t.risk; t['pct']=t.pnl/t.en*100; return t
def st(x): 
    r=x.R; c=r.cumsum(); return f"n={len(r):4d} TB={r.mean():+.3f}R tổng={r.sum():+7.1f}R t={r.mean()/r.std()*len(r)**.5:+.2f} thắng={(r>0).mean():.0%} sụt={(c-c.cummax()).min():.1f}R"
if __name__=='__main__':
    P=[('2012-24 (chưa từng thấy)','2012','2024'),('2025-26 (đã dùng để chọn)','2025','2026'),('tất cả','2012','2026')]
    for nm,kw in [('LUẬT (bản báo cáo, lọc rò rỉ)',dict(leak=True)),('LUẬT (lọc sạch)',{}),('không lọc',dict(filt=False)),('sạch, vào 07h VN',dict(e0=0)),('sạch, spread 1$',dict(cost=1.)),('không lọc, spread 1$',dict(filt=False,cost=1.)),('không phí, không lọc',dict(filt=False,cost=0,slip=0)),('BÁN giờ Mỹ 13-20 UTC',dict(filt=False,e0=13,x0=20,side=-1))]:
        t=run(**kw); print('##',nm)
        for p,a,b in P: print('  ',p.ljust(28),st(t.loc[a:b]))
    t=run(); print('theo năm (lọc sạch):'); print(t.groupby(t.index.year).agg(n=('R','size'),R=('R','sum'),pct=('pct','sum')).round(1).T.to_string())
    t=run(filt=False,cost=0,slip=0); print('không lọc, KHÔNG phí, %/năm:'); print(t.groupby(t.index.year).pct.sum().round(1).to_dict())
