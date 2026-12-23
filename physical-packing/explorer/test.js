'use strict';
const assert=require('node:assert/strict');
const e=require('./engine')(require('../examples/catalog/manifest.json'));
assert.equal(e.all.length,4336);
assert.equal(new Set(e.rotations.map(String)).size,192);
assert.equal(Object.keys(e.moves).length,24);
for(const b of e.boards){
 assert.equal(new Set(b.order).size,80);
 b.edges.forEach((row,i)=>row.forEach(j=>assert(e.edges[i].includes(j))))
}
const union=new Set(e.boards.flatMap(b=>b.rows.map(e.key)));
assert(e.all.every(g=>e.rotations.some(r=>union.has(e.key(g.map(i=>r[i]))))));
const legacy=e.read(require('../examples/first.json'));
assert(e.display(legacy).fits);
const a=e.sample({mode:'physical',seed:1}).groups,b=e.sample({base:a,seed:1}).groups;
assert.equal(e.display(b).best,4);
assert(e.compare(a,b,true).ok);
for(const r of [...Object.values(e.moves),...e.rotations])assert(e.compare(a,e.remap(a,r),true).ok);
for(let seed=1;seed<=50;seed++){
 const p=e.validate(e.sample({seed}).groups);
 assert(p.every(g=>e.connected(g,e.edges)));
 const q=e.sample({seed,base:p}).groups;
 if(q)assert(e.compare(p,q,true).ok)
}
function swap(p,i,j){return p.map(g=>g.map(k=>k===i?j:k===j?i:k))}
const centers=e.count.flatMap((v,i)=>v===1?[i]:[]);
const corners=e.count.flatMap((v,i)=>v===4?[i]:[]);
const rest=e.count.flatMap((v,i)=>v!==4?[i]:[]);
const P=Array.from({length:20},(_,i)=>i<16?[corners[i],...rest.slice(3*i,3*i+3)]:rest.slice(48+(i-16)*4,52+(i-16)*4));
assert.equal(e.compare(P,swap(P,...corners.slice(0,2)),true).reason,'parity');
assert.equal(e.compare(a,swap(a,centers[0],centers.at(-1)),true).ok,false);
assert.throws(()=>e.validate([a[0],...a.slice(0,19)]));
for(const seed of [1,2,3,4]){
 const q=e.sample({seed,mode:'physical',base:a}).groups;
 assert(e.compare(a,q,true).ok&&e.display(q).fits>0)
}
console.log('Passed');
