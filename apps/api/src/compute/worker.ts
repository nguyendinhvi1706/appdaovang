import { parentPort, workerData } from 'worker_threads';
import { JOBS, Kind } from './jobs';

const { kind, input } = workerData as { kind: Kind; input: any };
let last = 0;
const tick = (done: number, total: number) => {
  const now = Date.now();
  if (now - last < 400) return;
  last = now;
  parentPort!.postMessage({ progress: done / total });
};
Promise.resolve((JOBS[kind] as (i: any, t: typeof tick) => unknown)(input, tick)).then((result) => parentPort!.postMessage({ result }), (e) => { throw e; });
