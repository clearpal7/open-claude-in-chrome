import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fingerprint,install,save,commitVerified} from './sites/reader-validation.mjs';

test('accept only scoped changes for the current parser',()=>{
  const reader={selector:'.old',read:()=>[]};
  const rule={base:fingerprint(reader),selector:'div.card',waitForPriceMs:2000,settleMs:500};
  const pack={readListings:reader};
  for(const patch of [{selector:'body'},{waitForPriceMs:9000},{settleMs:2000},{read:'code'}])
    assert.equal(install(pack,{...rule,...patch}),false);
  assert.equal(install(pack,rule),true);
  assert.equal(pack.readListings.read,reader.read);
  assert.equal(install(pack,rule),false);
});

test('a rejected candidate never becomes visible to workers',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ocic-policy-'));
  const path=join(dir,'current.json');
  try{
    const prior={old:1},next={new:2};
    await save(path,prior);
    await assert.rejects(commitVerified(path,prior,next,()=>{throw Error('regression')}),/regression/);
    assert.deepEqual(JSON.parse(await readFile(path)),prior);
    await commitVerified(path,prior,next,async staged=>{
      assert.deepEqual(JSON.parse(await readFile(staged)),next);
      assert.deepEqual(JSON.parse(await readFile(path)),prior);
    });
    assert.deepEqual(JSON.parse(await readFile(path)),next);
  }finally{await rm(dir,{recursive:true,force:true})}
});
