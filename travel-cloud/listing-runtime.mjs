import {readFileSync} from 'node:fs';

// readRows returns the validated rows for the current DOM. Each preview replaces the last.
// Pass a CSS selector, a positive waitForPriceMs budget and optional settleMs.
export async function readDynamicRows(page, reader, readRows, onPreview) {
    const cards = page.locator(reader.selector);
    let rows;
    const original = page.url();
    const deadline = Date.now()+reader.waitForPriceMs;
    // Observe before the first read so that changes during the round trip are not lost.
    const changes = page.evaluateHandle ? await page.evaluateHandle(selector => {
      let dirty=false, wake;
      const observer = new MutationObserver(records => {
        if (!records.some(r => r.target.parentElement?.closest(selector) ||
          r.target.closest?.(selector) || [...r.addedNodes,...r.removedNodes].some(n =>
            n.matches?.(selector) || n.querySelector?.(selector)))) return;
        dirty=true;
        wake?.();
      });
      observer.observe(document,{childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['href','class','style','hidden','aria-disabled','disabled','alt']});
      return {
        count:()=>document.querySelectorAll(selector).length,
        stop:()=>observer.disconnect(),
        wait:ms=>new Promise(resolve=>{
          const timer=setTimeout(finish,ms);
          function finish(){clearTimeout(timer);dirty=false;wake=null;resolve();}
          wake=finish;
          if(dirty) finish();
        })
      };
    },reader.selector) : null;
    try {
      let signature, lastChange;
      for (;;) {
        rows = await readRows();
        if(page.url()!==original) return [];
        const count=changes ? await changes.evaluate(c=>c.count()) : await cards.count();
        const now=Date.now(), next=JSON.stringify([count,rows]);
        if(signature!==next) {
          signature=next;
          lastChange=now;
          onPreview?.(rows);
        }
        const quiet=reader.settleMs ?? 650;
        if(now>=deadline || (rows.length && (rows.length>=20 || rows.length===count || now-lastChange>=quiet))) break;
        const ms=Math.min(deadline-now,300,rows.length?quiet-(now-lastChange):Infinity);
        if(changes) await changes.evaluate((c,ms)=>c.wait(ms),ms);
        else await new Promise(resolve=>setTimeout(resolve,ms));
        // Batch mutation bursts and allow a paint before the next innerText read.
        if(Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,Math.min(32,deadline-Date.now())));
      }
      if(page.url()!==original) return [];
    } finally {
      await changes?.evaluate(c=>c.stop()).catch(()=>{});
      await changes?.dispose().catch(()=>{});
    }
    return rows;
}

// Native readers deliver complete snapshots over IPC, including the current card count.
export function createSnapshotTracker() {
  let signature, stableSince;
  return (count,rows,now)=>{
    const next=JSON.stringify([count,rows]);
    const changed=signature!==next;
    if(changed){signature=next;stableSince=now;}
    return {changed,stableMs:now-stableSince};
  };
}

// Optional Linux cgroup headroom gate. Never evict a running browser or raise the hard cap.
export function adaptiveCapacity(read=readFileSync) {
  let paused=false;
  return running=>{
    if(!running) {paused=false;return true;}
    try {
      const memory=key=>Number(read('/sys/fs/cgroup/memory.'+key,'utf8'));
      const max=memory('max');
      if(!Number.isFinite(max))return true;
      const freeMiB=(max-memory('current'))/1048576;
      const reserve=running>=3?900:600;
      paused=freeMiB<reserve+(paused?128:0);
      return !paused;
    } catch { return true; }
  };
}
