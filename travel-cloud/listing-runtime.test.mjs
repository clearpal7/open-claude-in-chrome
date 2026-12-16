import test from 'node:test';
import assert from 'node:assert/strict';
import {readDynamicRows,createSnapshotTracker,adaptiveCapacity} from './listing-runtime.mjs';

test('replace earlier rows when the next snapshot changes',async()=>{
  const previews=[];
  const page={url:()=>'/list',locator:()=>({count:()=>2})};
  const result=await readDynamicRows(page,{selector:'article',waitForPriceMs:1500},
    ()=>previews.length?[2,3]:[1],rows=>previews.push(rows));
  assert.deepEqual(previews,[[1],[2,3]]);
  assert.deepEqual(result,[2,3]);
});

test('discard rows on navigation',async()=>{
  let url='/list';
  const page={url:()=>url,locator:()=>({count:()=>1})};
  assert.deepEqual(await readDynamicRows(page,{selector:'article',waitForPriceMs:100},
    ()=>{url='/next';return [1]}),[]);
});

test('price changes and removals reset stability',()=>{
  const track=createSnapshotTracker();
  assert.equal(track(2,[1],0).changed,true);
  assert.equal(track(2,[1],300).stableMs,300);
  assert.equal(track(2,[2],500).stableMs,0);
  assert.equal(track(0,[],600).changed,true);
});

test('preserve memory headroom without starving the first worker',()=>{
  const allow=adaptiveCapacity(file=>file.endsWith('max')?1024:512);
  assert.equal(allow(2),false);
  assert.equal(allow(0),true);
});
