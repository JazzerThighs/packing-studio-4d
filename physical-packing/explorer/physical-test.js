'use strict';
const assert=require('node:assert/strict');
const manifest=require('../examples/catalog/manifest.json');
const e=require('./engine')(manifest),ref=require('./reference.json');
const phys=require('./physical')(e,ref),groups=require('../examples/split.json').groups;
const identity=e.rotations[0];
assert.deepEqual(identity,Array.from({length:80},(_,i)=>i));
assert.equal(Object.keys(phys.maps).length,32);
const scores=groups.map(e.score);
let transitions=0;
for(const [board,actions] of ref.states.entries()){
 for(const [action,target] of Object.entries(actions)){
   const perm=phys.maps[action];
   assert.deepEqual(perm.slice().sort((a,b)=>a-b),identity);
   const initial={board,groups,rotation:(transitions*73)%192};
   const next=phys.step(initial,action);
   assert.equal(next.board,target);
   assert.deepEqual(next.groups.map(e.score),scores);
   const positions=s=>e.remap(s.groups,e.rotations[s.rotation]);
   assert.deepEqual(positions(next),e.remap(positions(initial),perm));
   const back=Object.keys(ref.states[target]).find(k=>ref.states[target][k]===board&&perm.every((j,i)=>phys.maps[k][j]===i));
   if(back)assert.deepEqual(phys.step(next,back),initial);
   else throw Error('No inverse '+action+' in '+board);
   transitions++;
 }
}
assert.equal(transitions,504);
let s={groups,board:10,rotation:0};
for(let i=0;i<1000;i++){
 const opts=Object.keys(phys.states[s.board]);
 s=phys.step(s,opts[(i*7919+i*i)%opts.length]);
 if(i%25===0)assert(e.compare(groups,s.groups,true).ok)
}
assert.deepEqual(s.groups.map(e.score),scores);
console.log('32 controls, 504 permitted transitions with inverses, 1000 mixed moves passed.');
const start={groups,board:10,rotation:0};
const queue=[start],seen=new Set(['10/0']);
for(const x of queue)for(const k of phys.grips)if(k in phys.states[x.board]){
 const y=phys.step(x,k),id=y.board+'/'+y.rotation;
 assert.equal(y.groups,groups);
 if(!seen.has(id)){seen.add(id);queue.push(y)}
}
assert.equal(queue.length,3072);
assert.deepEqual(phys.route(start,1),['Gyro-Down']);
for(const g of e.all){
 const s={...start,groups:[g]},path=phys.route(s,0);
 assert(path);
 const y=path.reduce((p,k)=>phys.step(p,k),s);
 assert(e.boards[y.board].valid.has(e.key(g.map(i=>e.rotations[y.rotation][i]))));
}
console.log('All 3072 views reachable. Intact routes checked for 4336 placements.');
