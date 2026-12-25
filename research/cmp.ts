import * as fs from 'fs';
import { replayDay, ny, utcOf } from '../appdaovang/apps/api/src/daily/us-open';
const bars=fs.readFileSync('m5.csv','utf8').trim().split('\n').map(l=>{const [time,open,high,low,close]=l.split(',').map(Number);return{time,open,high,low,close}});
const by=new Map<string,any[]>(); for(const b of bars){const d=ny(b.time).date; (by.get(d)??by.set(d,[]).get(d)!).push(b);}
const tr=new Map(fs.readFileSync('trend.csv','utf8').trim().split('\n').map(l=>l.split(',')).map(([d,s])=>[d.slice(0,10),Number(s)]));
const py=new Map(fs.readFileSync('py.csv','utf8').trim().split('\n').map(l=>l.split(',')).map(([d,s,en,ex,r])=>[d.slice(0,10),{s:+s,en:+en,ex:+ex,r:+r}]));
let n=0,same=0,sum=0,miss:string[]=[],extra:string[]=[],diff:string[]=[]; const skip:Record<string,number>={};
for(const [d,s] of tr){const b=by.get(d)??[]; const x=replayDay(b,d,s as any,utcOf(d,1000)+3600); const p=py.get(d);
 if(x.phase==='XONG'){n++;sum+=x.r!; if(!p)extra.push(d); else if(Math.abs(p.r-x.r!)<1e-6)same++; else diff.push(`${d} py ${p.r.toFixed(3)} ts ${x.r!.toFixed(3)}`);} else {skip[x.skip??x.phase]=(skip[x.skip??x.phase]??0)+1; if(p)miss.push(d+' '+x.skip);} }
console.log({ts:n,py:py.size,same,sumTS:+sum.toFixed(2),sumPY:+[...py.values()].reduce((a,b)=>a+b.r,0).toFixed(2),miss,extra,diff:diff.slice(0,8)},skip);
console.log('DST',new Date(utcOf('2026-07-10',570)*1000).toISOString(),new Date(utcOf('2026-12-28',570)*1000).toISOString());
