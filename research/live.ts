import * as fs from 'fs';
import { runBacktest } from '../appdaovang/apps/api/src/backtest/backtest.engine';
const [,, strat, part] = process.argv; const c = fs.readFileSync('m15.csv','utf8').trim().split('\n').map(l=>{const [t,o,h,lo,cl]=l.split(',').map(Number);return{time:t,open:o,high:h,low:lo,close:cl}});
const P=[[0,.5],[.5,1]][+part]; const s=c.slice(Math.max(0,Math.floor(c.length*P[0])-2400),Math.floor(c.length*P[1]));
const cfg:any={symbol:'XAUUSD',strategy:strat,initialBalance:1e9,riskPercent:0.0001,atrPeriod:14,slAtrMult:1.5,rr:2};
if(process.env.N) s.splice(+process.env.N);
const t0=Date.now(); const r=runBacktest(s as any,cfg);
fs.writeFileSync(`live_${strat}_${part}.csv`,r.trades.map(t=>[t.entryTime,t.exitTime,t.direction,t.entryPrice,t.sl,t.tp,t.exitPrice,t.r,t.reason].join(',')).join('\n'));
console.log(strat,part,s.length,'bars',r.trades.length,'trades',(Date.now()-t0)/1000,'s');
