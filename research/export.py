import numpy as np, pandas as pd, json
import orblab as L, asia
import dcabt as dca
ts=lambda r:float(r.mean()/r.std()*len(r)**.5)
SP,SL=.82e-4,.55e-4
def pack(id,name,kind,desc,r,verdict,why,avgsl=None):
    r=r.sort_index(); m=r.groupby(r.index.to_period('M')).sum().reindex(pd.period_range('2012-06','2026-12',freq='M'),fill_value=0).cumsum(); e=r.cumsum()
    y=r.groupby(r.index.year).sum()
    return dict(id=id,name=name,kind=kind,desc=desc,n=int(len(r)),win=round(float((r>0).mean()),3),avg=round(float(r.mean()),3),sum=round(float(r.sum()),1),t=round(ts(r),2),dd=round(float((e.cummax()-e).max()),1),
      parts=[round(float(r[a:b].sum()),1) for a,b in(('2012','2018'),('2019','2023'),('2024','2026'))],years={int(k):round(float(v),1) for k,v in y.items()},curve=[round(float(v),1) for v in m.values],verdict=verdict,why=why)
t=L.orb(990,60,None,None,100); r=(t.side*(t.ex-t.en)-SP*t.en-SL*t.en*(1+t.stop))/t.risk
out=[pack('usopen','Phá vùng phiên Mỹ','Một lệnh/ngày','Chờ giá ra khỏi vùng của giờ đầu phiên Mỹ, chỉ đi cùng xu hướng 100 phiên. Cắt lỗ ở cạnh đối diện, đóng cuối phiên.',r,'theo-doi','Có lãi ở cả ba giai đoạn, 12 trên 15 năm. Lợi thế mỏng nên phải chạy demo đủ lâu.')]
print('năm dương',sum(v>0 for v in out[0]['years'].values()),'/',len(out[0]['years']),out[0])
# phá ngay 5 phút đầu
f=L.f; mn=[]
hi={};
for d,x in t.iterrows():
    i=L.DAYS.get_loc(d); a,b=L.st[i],L.en[i]; q=L.mn[a:b]; o=(q>=1050)&(q<1380); h=L.h[a:b][o]; l=L.l[a:b][o]; m=q[o]; k=np.argmax(h>x.en-1e-9) if x.side>0 else np.argmax(l<x.en+1e-9); mn.append(m[k])
mn=np.array(mn)
for c in(1055,1060,1065): print('khớp trước 10:',c-1050+30,'tỉ lệ',(mn<c).mean().round(3),'R các lệnh đó',r[mn<c].sum().round(1),'| còn lại',r[mn>=c].sum().round(1),'t',round(ts(r[mn>=c]),2),'n',(mn>=c).sum())
for sp in(.2,.3,.5,.8,1.0,1.3): z=(t.side*(t.ex-t.en)-sp/3650*t.en-SL*t.en*(1+t.stop))/t.risk; print('spread',sp,round(z.sum(),1),round(ts(z),2))
a=asia.run(filt=True,cost=0,slip=0); hit=0
import asia as A
z=A.run(filt=True,cost=0,slip=.0); rr=(z.pnl-SP*z.en-SL*z.en*0)/z.risk
out.append(pack('asia','Mua giờ châu Á','Một lệnh/ngày','Mua 6h sáng, đóng 14h, khi giá cao hơn 20 phiên trước.',rr,'loai','Chỉ đẹp ở 2025 và 2026, đúng giai đoạn dùng để chọn ra nó. Mười hai năm trước đó quanh hoà vốn, spread giãn lúc 6h sáng là lỗ.'))
def live(s):
    x=pd.concat([pd.read_csv(f'live_live_{s}_{p}.csv',names=['t','x','d','en','sl','tp','ex','r','why']) for p in(0,1)]); x=x[x.why!='END'].drop_duplicates('t'); x.index=pd.to_datetime(x.t,unit='s'); x=x.sort_index(); sd=np.where(x.d=='BUY',1,-1); rk=(x.en-x.sl).abs()
    return (sd*(x.ex-x.en)-SP*x.en-SL*x.en*(x.why=='SL'))/rk
print('Á 2012-2024',round(rr[:'2024'].sum(),1),round(ts(rr[:'2024']),2),'2025-26',round(rr['2025':].sum(),1))
out+= [pack('smc','SMC Setup A+','Tín hiệu','Quét thanh khoản, CHoCH, Order Block chồng FVG, theo cấu trúc H4.',live('smc'),'loai','Trước phí gần hoà. Cắt lỗ quá sát nên spread ăn hết phần còn lại.'),
 pack('sk','SK Golden Pocket','Tín hiệu','Hồi về vùng Fibonacci 0,705 đến 0,786 rồi có nến xác nhận.',live('sk'),'loai','Không có lợi thế ngay cả khi chưa trừ phí.'),
 pack('ict','ICT Killzone','Tín hiệu','Như SMC, thêm bốn bộ lọc: giờ, vùng giá, xu hướng ngày, lực đẩy.',live('ict'),'loai','Lọc chặt tới mức mỗi năm chỉ còn vài lệnh, mà vẫn lỗ.')]
x=dca.run(cbp=.82); out.append(pack('dca','Bot DCA (mặc định)','Bot MT5','Rổ 3 lệnh theo xu hướng 20 ngày, cách nhau 4 lần biên độ giờ, cắt lỗ chung.',x.R,'loai','Thắng 4 trên 5 rổ nhưng một rổ thua xoá lãi của bốn rổ thắng. Rốt cuộc hoà vốn, và với rủi ro 5% mỗi rổ thì có lúc mất 75% vốn.'))
e=(1+.05*x.R).cumprod(); print('DCA 5%: vốn x',round(e.iloc[-1],2),'sụt',round(100*(e/e.cummax()-1).min())); w=x.R; print('rổ thắng TB',w[w>0].mean().round(2),'thua TB',w[w<0].mean().round(2))
for q in out: print(q['id'],q['n'],q['win'],q['sum'],'t',q['t'],'dd',q['dd'],q['parts'])
import swing as S
g=S.c['1999':]; bh=(g/g.iloc[0]).resample('ME').last(); dd=((g/g.cummax())-1).min(); print('vàng 1999→',round(g.iloc[-1]/g.iloc[0],2),'x, năm',round(((g.iloc[-1]/g.iloc[0])**(1/27.93)-1)*100,1),'% sụt',round(dd*100))
r1,_=S.bt(pd.Series(1.,S.x.index)); q=(1+r1['1999':]).cumprod(); print('CFD x',round(q.iloc[-1],2),'sụt',round(((q/q.cummax()-1).min())*100))
json.dump(dict(from_='2012-05',to='2026-12-03',months='2012-06',tried=1100,null=dict(runs=300,p='0/300'),methods=out),open('evidence.json','w'),ensure_ascii=False,separators=(',',':')); 
