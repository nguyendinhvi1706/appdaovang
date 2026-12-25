import pandas as pd, numpy as np, glob
P='/home/claude/soberctrader/xauusd/phase2/'
cols=['d','t','o','h','l','c','v']
def rd(f): 
    x=pd.read_csv(f,names=cols,compression='gzip'); x.index=pd.to_datetime(x.d+' '+x.t); return x[['o','h','l','c','v']]
t5=rd(glob.glob(P+'*t500 20201002*')[0]); t1=pd.concat([rd(f) for f in sorted(glob.glob(P+'*t100*'))])
t1=t1[~t1.index.duplicated()].sort_index(); t5=t5[t5.index<t1.index[0]]
tk=pd.concat([t5,t1])
def agg(x,r): 
    g=x.resample(r); y=pd.DataFrame({'o':g.o.first(),'h':g.h.max(),'l':g.l.min(),'c':g.c.last(),'v':g.v.sum()}); return y.dropna()
new=agg(tk,'1h'); m5=agg(tk,'5min')
e=pd.read_csv('/home/claude/ejtraderlabs/historical-data/XAUUSD/XAUUSDh1.csv',index_col=0,parse_dates=True)
e.columns=['o','h','l','c','v']; e[['o','h','l','c']]/=100
print('server hours gaps:', sorted(set(range(24))-set(e.index.hour)), e.index.hour.value_counts().sort_index().to_dict())
# thử 2 giả thuyết múi giờ: NY+7 (đổi giờ theo Mỹ), EET (đổi giờ theo EU)
ny=(e.index-pd.Timedelta(hours=7)).tz_localize('America/New_York',ambiguous='NaT',nonexistent='NaT').tz_convert('UTC').tz_localize(None)
eu=e.index.tz_localize('Europe/Athens',ambiguous='NaT',nonexistent='NaT').tz_convert('UTC').tz_localize(None)
for n,ix in(('NY+7',ny),('EET',eu)):
    y=e.copy(); y.index=ix; y=y[y.index.notna()]
    j=y.join(new,rsuffix='2',how='inner'); d=(j.c-j.c2).abs(); r=np.corrcoef(np.log(j.c).diff().fillna(0),np.log(j.c2).diff().fillna(0))[0,1]
    print(n,len(j),'corr ret',round(r,4),'med diff',round(d.median(),3),'p99',round(d.quantile(.99),2))
    w=j[(j.index.month==3)&(j.index.day.isin(range(14,28)))]; print('   nửa sau tháng 3: med',round((w.c-w.c2).abs().median(),3))
y=e.copy(); y.index=eu; y=y[y.index.notna()]
h1=pd.concat([y[y.index<new.index[0]],new]).sort_index(); h1=h1[~h1.index.duplicated()]
h1.to_pickle('h1.pkl'); m5.to_pickle('m5.pkl'); print(len(h1),h1.index[0],h1.index[-1],len(m5))
print(h1.groupby(h1.index.year).size().to_dict())
