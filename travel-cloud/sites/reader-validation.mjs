import {createHash} from 'node:crypto';
import {readFile,writeFile,rename,unlink} from 'node:fs/promises';

// Keep the bundled parser intact. Only matching, bounded selector and timing changes are eligible.
export const fingerprint=r=>createHash('sha256').update([r.selector,r.kind,r.waitForPriceMs,r.settleMs,String(r.read)].join('\n')).digest('hex');
export function accepts(r,rule){
  return !!r && !!rule && rule.base===fingerprint(r) &&
    Object.keys(rule).every(k=>['base','selector','waitForPriceMs','settleMs'].includes(k)) &&
    typeof rule.selector==='string' && (rule.selector===r.selector ||
      /^(?:div|li|a|article|section|tr|table)\.[A-Za-z_][\w-]{1,64}$/.test(rule.selector)) &&
    Number.isInteger(rule.waitForPriceMs)&&rule.waitForPriceMs>=1000&&rule.waitForPriceMs<=8000 &&
    Number.isInteger(rule.settleMs)&&rule.settleMs>=350&&rule.settleMs<=1800&&rule.settleMs<rule.waitForPriceMs;
}
export function install(pack,rule){
  const r=pack.readListings;
  if(!accepts(r,rule))return false;
  pack.readListings={...r,selector:rule.selector,waitForPriceMs:rule.waitForPriceMs,settleMs:rule.settleMs};
  return true;
}

// Caller holds the per-file lock. Publish only after checking a separate candidate.
export async function save(file,data){
  const tmp=file+'.'+process.pid+'.tmp';
  await writeFile(tmp,JSON.stringify(data,null,2)+'\n',{mode:0o600});
  await rename(tmp,file);
}
export async function commitVerified(path,prior,changed,check){
  const staged=path+'.candidate.'+process.pid;
  await save(staged,changed);
  try{
    await check(staged);
    if(JSON.stringify(JSON.parse(await readFile(path,'utf8')))!==JSON.stringify(prior))throw Error('rules changed during validation');
    await save(path,changed);
  }finally{await unlink(staged).catch(()=>{})}
}
