import pandas as pd, numpy as np, ctypes as ct
f=pd.read_pickle('fine.pkl'); H=pd.read_pickle('h1.pkl')
rg=(H.h-H.l).rolling(24).mean().shift(1)                       # 24 nến giờ đã đóng
step_h=rg.reindex(f.index.floor('1h'),method='ffill').values
g=f.groupby('day'); C=g.c.last(); T=np.sign(C.shift(1)-C.shift(21)); tr=np.nan_to_num(T.reindex(f.day).values).astype(float).copy()
FF=dict(zip(range(2012,2027),[.14,.11,.09,.13,.40,1.0,1.83,2.16,.37,.08,1.68,5.02,5.14,4.2,3.8])); rf=np.array([FF[y] for y in f.index.year])/100
gap=(f.day.diff().dt.days.fillna(0)).clip(lower=1).values; swL=((rf+.025)/365*gap).copy(); swS=(-(rf-.025)/365*gap).copy(); swS=-swS  # bán: chi phí = 2,5%−rf
swS=-(((.025-rf)/365)*gap).copy()
n=len(f); A=lambda x,t=float:np.ascontiguousarray(x,dtype=t); lib=ct.CDLL('./dca.so'); P=lambda x:x.ctypes.data_as(ct.c_void_p)
dn=((f.day-f.day.iloc[0]).dt.days).values
o,h,l,c=(A(f[x].values) for x in 'ohlc'); hr=A(f.index.hour,np.int32); dy=A(dn,np.int32)
def run(stepx=4,mx=3,tpx=1,mode=0,cbp=1.1):
    b=[np.zeros(n,np.int32),np.zeros(n),np.zeros(n,np.int32),np.zeros(n,np.int32),np.zeros(n,np.int32)]
    m=lib.dca(n,P(o),P(h),P(l),P(c),P(hr),P(dy),P(A(step_h*stepx)),P(A(tr)),P(A(swL)),P(A(swS)),mx,ct.c_double(tpx),mode,ct.c_double(cbp),*[P(x) for x in b])
    return pd.DataFrame(dict(R=b[1][:m],cnt=b[2][:m],dir=b[3][:m]),index=f.index[b[0][:m]])
def ts(r): return r.mean()/r.std()*len(r)**.5
if __name__=='__main__':
    for nm,k in [('Mặc định app (4x, 3 lệnh, theo xu hướng)',{}),('… chỉ mua',dict(mode=1)),('… chỉ bán',dict(mode=2)),('không phí',dict(cbp=0)),('bước 2x',dict(stepx=2)),('bước 6x',dict(stepx=6)),('5 lệnh',dict(mx=5)),('1 lệnh (không DCA)',dict(mx=1)),('TP 0.5',dict(tpx=.5)),('TP 2',dict(tpx=2))]:
        t=run(**k); r=t.R; e=(1+.05*r).cumprod()
        print(nm.ljust(42),f"rổ={len(r)} thắng={(r>0).mean():.0%} tổng={r.sum():+.1f}R t={ts(r):+.2f} | 12-18 {r[:'2018'].sum():+.1f} 19-23 {r['2019':'2023'].sum():+.1f} 24-26 {r['2024':].sum():+.1f} | rủi ro 5%: vốn x{e.iloc[-1]:.2f}, sụt {100*(e/e.cummax()-1).min():.0f}%")
    t=run(); print((t.R.groupby(t.index.year).sum()).round(1).to_dict())
