import pandas as pd, numpy as np, os
for s in('smc','sk','ict'):
    x=pd.concat([pd.read_csv(f'live_live_{s}_{p}.csv',names=['t','x','d','en','sl','tp','ex','r','why']) for p in(0,1) if os.path.getsize(f'live_live_{s}_{p}.csv')]); x=x[x.why!='END'].drop_duplicates('t')
    x.index=pd.to_datetime(x.t,unit='s'); x=x.sort_index(); sd=np.where(x.d=='BUY',1,-1); rk=(x.en-x.sl).abs()
    g=sd*(x.ex-x.en)/rk; r=(sd*(x.ex-x.en)-1.1e-4*x.en-.3e-4*x.en*(x.why=='SL'))/rk
    t=lambda z:z.mean()/z.std()*len(z)**.5 if len(z)>5 else 0
    c=r.cumsum(); print(s,'n',len(r),'thắng',round((r>0).mean(),2),'gộp',round(g.sum(),1),'t',round(t(g),2),'| ròng',round(r.sum(),1),'TB',round(r.mean(),3),'t',round(t(r),2),'|',[round(r[a:b].sum(),1) for a,b in(('2012','2018'),('2019','2023'),('2024','2026'))],'sụt',round((c-c.cummax()).min(),1),'risk TB $',round(rk.median(),2)); r.to_pickle(f'r_{s}.pkl')
