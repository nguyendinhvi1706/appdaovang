import 'reflect-metadata'; import * as fs from 'fs';
import { DailyService } from '../appdaovang/apps/api/src/daily/daily.service';
import { PrefsService } from '../appdaovang/apps/api/src/daily/prefs.service';
import { replayDay, ny, trendOf, utcOf, addDays, closedDay } from '../appdaovang/apps/api/src/daily/us-open';
const all=fs.readFileSync('m5.csv','utf8').trim().split('\n').map(l=>{const [time,open,high,low,close]=l.split(',').map(Number);return{time,open,high,low,close}});
const d1m=new Map<number,any>(); for(const b of all){const k=Math.floor(b.time/86400)*86400; const x=d1m.get(k); if(!x)d1m.set(k,{...b,time:k}); else{x.high=Math.max(x.high,b.high);x.low=Math.min(x.low,b.low);x.close=b.close;}} const d1=[...d1m.values()];
let T=0; const RealNow=Date.now; Date.now=()=>T*1000; let calls=0, fail=false, down=false;
const idx=(t:number)=>{let a=0,b=all.length;while(a<b){const m=(a+b)>>1;all[m].time<=t?a=m+1:b=m}return a};
const market:any={ spotCandles5m:async()=>{calls++; if(fail)return null; const i=idx(T); const w=all.slice(Math.max(0,i-500),i); const l=w[w.length-1]; if(l&&l.time+300>T){const f=(T-l.time)/300; if(f<.5)w[w.length-1]={...l,high:Math.max(l.open,l.open+(l.high-l.open)*f*2),low:l.open+(l.low-l.open)*f*2,close:l.open};} return w;},
 candles:async()=>d1.filter(x=>x.time<=T).slice(-500), quote:async()=>{const i=idx(T);return{price:all[i-1].open,bid:0,ask:0}} };
const db=new Map<string,string>(); let writes=0;
const prisma:any={appSetting:{findUnique:async({where}:any)=>db.has(where.key)?{value:db.get(where.key)}:null,upsert:async({where,create}:any)=>{writes++;db.set(where.key,create.value)}},user:{findMany:async()=>[{id:'u'}]}};
const msgs:string[]=[]; const tg:any={sendToUser:async(_:any,t:string)=>{msgs.push(new Date(T*1000).toISOString().slice(0,16)+' '+t.replace(/<[^>]+>/g,''))}};
const live:any={overview:async()=>({accounts:[{currency:'USD',ageSec:5,equity:10000}]})};
const mk=()=>new DailyService(prisma,market,tg,live,new PrefsService(prisma)) as any; let svc=mk();
(async()=>{
 const from='2026-10-05', to='2026-12-04'; T=utcOf(from,0);
 for(;ny(T).date<to;T+=60){ const m=ny(T); const wd=new Date(T*1000).getUTCDay();
  if(m.date==='2026-10-20'&&m.min===700) svc=mk();                 // server khởi động lại giữa phiên
  down=m.date==='2026-11-10'&&m.min>800||m.date==='2026-11-11'&&m.min<300; // server ngủ qua lúc đóng phiên
  fail=m.date==='2026-11-18'&&m.min>900;                             // nguồn giá lỗi lúc đóng phiên
  if(!down&&(m.min>=560&&m.min<=1000||m.min%30===0)) await svc.tick(); }
 const st=JSON.parse(db.get('daily:usopen')!); let bad=0,n=0; const tdiff:string[]=[]; const py=new Map(fs.readFileSync('trend.csv','utf8').trim().split('\n').map(l=>l.split(',')).map(([d,s])=>[d.slice(0,10),Number(s)]));
 for(let d=from;d<to;d=addDays(d,1)){ if(closedDay(d))continue; const s=trendOf(d1,d)!.side; if(py.has(d)&&py.get(d)!==s)tdiff.push(d); const x=replayDay(all.filter(b=>b.time>utcOf(d,0)&&b.time<utcOf(d,0)+86400),d,s,utcOf(d,1100)); const r=st.trades.find((t:any)=>t.d===d), k=st.skips.find((t:any)=>t.d===d); n++;
  if(x.phase==='XONG'?!(r&&Math.abs(r.r-x.r!)<.002):!k){bad++;console.log('LỆCH',d,x.phase,x.r,x.skip,'| sổ',r,k);} }
 console.log({ngày:n,lệch:bad,lệnh:st.trades.length,bỏ:st.skips.length,tổngR:st.trades.reduce((a:any,b:any)=>a+b.r,0).toFixed(2),gọiGiáMỗiNgày:(calls/n).toFixed(0),ghiDBMỗiNgày:(writes/n).toFixed(1),xuHướngKhácNghiênCứu:tdiff});
 const kinds:Record<string,number>={}; for(const m of msgs){const k=m.slice(17,22);kinds[k]=(kinds[k]??0)+1} console.log(kinds); const day=msgs.filter(m=>m.startsWith('2026-10-2')); console.log(day.slice(0,7).join('\n---\n'));
 for(const t of st.trades.slice(-12))console.log(t.d,t.side,t.r,t.why); T=utcOf(process.env.D??'2026-12-03',760); svc=mk(); const v=await svc.today('u'); console.log(JSON.stringify({...v,bars:v.bars.length,score:{...v.score,trades:v.score.trades.length}},null,0)); fs.writeFileSync('today_run.json',JSON.stringify(v));
 T=utcOf(process.env.D??'2026-12-03',634); svc=mk(); fs.writeFileSync('today_wait.json',JSON.stringify(await svc.today('u'))); T=utcOf('2026-12-02',200); svc=mk(); const w=await svc.today('u'); fs.writeFileSync('today_before.json',JSON.stringify(w)); console.log('trước giờ:',w.state.phase,w.next,w.prev?.state.phase,w.prev?.bars.length); T=utcOf('2026-12-25',640); svc=mk(); const z=await svc.today('u'); console.log('Giáng Sinh:',z.state.phase,z.state.skip,new Date(z.next!*1000).toISOString(),z.prev?.state?.phase);
})();
