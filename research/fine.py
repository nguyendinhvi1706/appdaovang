# Nến mịn: M15 (2012–09/2020, giờ EET→UTC) + M5 từ tick (10/2020→12/2026). Mọi lệnh mô phỏng trên nến mịn.
import pandas as pd, numpy as np
e=pd.read_csv('/home/claude/ejtraderlabs/historical-data/XAUUSD/XAUUSDm15.csv',index_col=0,parse_dates=True).iloc[:,:4]/100
e.columns=list('ohlc'); e.index=e.index.tz_localize('Europe/Athens',ambiguous='NaT',nonexistent='NaT').tz_convert('UTC').tz_localize(None); e=e[e.index.notna()]
m=pd.read_pickle('m5.pkl')[list('ohlc')]
f=pd.concat([e[e.index<m.index[0]],m]).sort_index(); f=f[~f.index.duplicated()]
ny=f.index.tz_localize('UTC').tz_convert('America/New_York').tz_localize(None); s=ny+pd.Timedelta(hours=7)
f['day']=s.normalize(); f['min']=s.hour*60+s.minute   # phút trong phiên; 60 ↔ 18:00 NY, 1380 ↔ 16:00 NY
f=f[f.day.dt.dayofweek<5]; g=f.groupby('day').size(); good=g[g>=60].index; f=f[f.day.isin(good)]
f.to_pickle('fine.pkl'); print(len(f),f.index[0],f.index[-1],len(good))
