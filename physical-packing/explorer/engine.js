'use strict';
function engine(manifest){
 const axes=[0,1,2,3], range=n=>Array.from({length:n},(_,i)=>i);
 const pts=range(81).map(i=>axes.map(a=>Math.floor(i/3**a)%3-1)).filter(p=>p.some(Boolean));
 const ids=new Map(pts.map((p,i)=>[String(p),i])), id=p=>ids.get(String(p));
 const count=pts.map(p=>p.filter(Boolean).length), kinds=[4,3,2,1];
 const key=g=>g.slice().sort((a,b)=>a-b).join(',');
 const score=g=>kinds.map(k=>g.filter(i=>count[i]===k).length);
 const centers=g=>key(g.filter(i=>count[i]===1));
 const sig=g=>score(g).join('')+'/'+centers(g);
 const parity=a=>a.reduce((n,v,i)=>n^a.slice(i+1).filter(w=>w<v).length%2,0);
 function perms(a){return a.length?a.flatMap(v=>perms(a.filter(w=>w!==v)).map(p=>[v,...p])):[[]]}
 const rotations=perms(axes).flatMap(p=>range(16).filter(m=>countBits(m)%2===parity(p)).map(m=>
    pts.map(q=>id(p.map((a,i)=>q[a]*(m>>i&1?-1:1))))));
 function countBits(m){return m?1+countBits(m&(m-1)):0}
 const remap=(P,r)=>P.map(g=>g.map(i=>r[i]));
 const moves={};
 for(const a of axes)for(const s of [-1,1])for(const b of axes)for(const c of axes){
   if(b>=c||a===b||a===c)continue;
   const x='XYZW';
   moves[(s>0?'+':'−')+x[a]+' · '+x[b]+x[c]]=pts.map((p,i)=>{
     if(p[a]!==s)return i;
     const q=p.slice();q[b]=-p[c];q[c]=p[b];return id(q)
   })
 }
 // X is the left/right normal. W points toward the outer slice.
 function slot(name){
   const [a,b,c]=(name.match(/\d/g)||[]).map(Number).map(i=>i-1);
   switch(name.split('[')[0]){
    case 'left':return id([-1,b,c,-a]);
    case 'right':return id([1,b,c,a]);
    case 'inner':return id([0,a,b,-1]);
    case 'outer':return id([0,a,b,1]);
    case 'top':return id([0,1,0,0]);
    case 'bottom':return id([0,-1,0,0]);
    case 'front':return id([0,a,1,0]);
    case 'back':return id([0,a,-1,0]);
    default:throw Error(name)
   }
 }
 const boards=manifest.raw_configurations.map(b=>{
   let order=b.slots.map(slot);
   return {name:b.id,order,xyz:pts.map((_,i)=>b.cells[order.indexOf(i)])}
 });
 function graph(coords){
   return coords.map(p=>coords.flatMap((q,j)=>p.reduce((n,v,a)=>n+Math.abs(v-q[a]),0)===1?[j]:[]))
 }
 function connected(g,edges){
   const seen=new Set([g[0]]);
   for(const i of seen)for(const j of edges[i])if(g.includes(j))seen.add(j);
   return seen.size===g.length
 }
 // Enumerate only single pieces by adding one neighbor at a time.
 function pieces(edges){
   let rows=pts.map((_,i)=>[i]);
   for(let size=1;size<4;size++){
     const next=new Map();
     for(const g of rows)for(const i of g)for(const j of edges[i])if(!g.includes(j)){
       const h=[...g,j].sort((a,b)=>a-b);next.set(String(h),h)
     }
     rows=[...next.values()]
   }
   return rows
 }
 const edges=graph(pts), all=pieces(edges);
 for(const b of boards){
   b.edges=graph(b.xyz);
   b.rows=pieces(b.edges);
   b.valid=new Set(b.rows.map(key))
 }
 const byCell=rows=>{let a=pts.map(()=>[]);for(const g of rows)for(const i of g)a[i].push(g);return a};
 const full=byCell(all);
 function validate(P){
   if(!Array.isArray(P)||P.length!==20||P.some(g=>!Array.isArray(g)||g.length!==4)||
     key(P.flat())!==key(range(80))||!P.flat().every(Number.isInteger))throw Error('Expected 20 groups covering indices 0–79 exactly once.');
   return P
 }
 function read(data){
   if(data.configuration){
     const b=boards.find(b=>b.name===data.configuration);
     if(!b)throw Error('Unknown layout');
     return validate(data.pieces.map(g=>b.order.filter((_,i)=>BigInt('0x'+g.mask)>>BigInt(i)&1n)))
   }
   return validate(data.groups||data)
 }
 // Parities from swapping two equal-score groups and from within-group exchanges.
 function compare(A,B,labels=false){
   let reason='score';
   if(String(A.map(g=>score(g).join('')).sort())!==String(B.map(g=>score(g).join('')).sort()))return {ok:false,reason};
   reason='centers';
   for(const [rotation,r] of rotations.entries()){
     const T=remap(B,r), used=new Set(), map=[];
     for(const [i,g] of A.entries()){
       const j=T.findIndex((h,j)=>(!labels||i===j)&&!used.has(j)&&sig(h)===sig(g));
       if(j<0)break;
       used.add(j);map.push(j)
     }
     if(map.length!==20)continue;
     reason='parity';
     const image=[], options=new Set([0]);
     function add(v){for(const w of [...options])options.add(w^v)}
     for(const [i,g] of A.entries()){
       const h=T[map[i]], [a,b,c]=score(g);
       if(a>=2)add(2);
       if(b>=2||c>=2)add(1);
       if(!labels&&A.slice(0,i).some(f=>sig(f)===sig(g)))add(2*(a%2)+((b+c)%2));
       for(const k of kinds){
         let u=g.filter(j=>count[j]===k).sort((x,y)=>x-y);
         let v=h.filter(j=>count[j]===k).sort((x,y)=>x-y);
         u.forEach((j,l)=>image[j]=v[l])
       }
     }
     const [a,b,c]=kinds.map(k=>parity(image.filter((_,i)=>count[i]===k)));
     if(options.has(2*a+(b^c)))return {ok:true,rotation,map}
   }
   return {ok:false,reason}
 }
 function display(P){
   let best=21,views=[],fits=0,always=new Set(range(20));
   for(const [rotation,r] of rotations.entries()){
     const keys=remap(P,r).map(key);
     for(const [board,b] of boards.entries()){
       const split=[];
       keys.forEach((k,i)=>{if(!b.valid.has(k))split.push(i);else always.delete(i)});
       if(!split.length)fits++;
       if(split.length<best){best=split.length;views=[]}
       if(split.length===best)views.push({rotation,board,split})
     }
   }
   return {best,views,fits,always:[...always]}
 }
 function sample({mode='4d',seed=1,base=null,limit=12000}={}){
   let x=seed>>>0;
   function rnd(n){
     x=(x+0x6D2B79F5)|0;let t=Math.imul(x^x>>>15,1|x);
     t^=t+Math.imul(t^t>>>7,61|t);return Math.floor(((t^t>>>14)>>>0)/4294967296*n)
   }
   let board=mode==='physical'?rnd(16):-1;
   // A physical target need not use the pin's display frame.
   let frameFound=true;
   if(base&&board>=0){
     // A placement with one or two centers must already fit by itself.
     frameFound=false;
     for(let attempt=0;attempt<128;attempt++){
       if(attempt)board=rnd(16);
       const candidate=remap(base,rotations[rnd(rotations.length)]);
       const b=boards[board];
       b.centerTags??=new Set(b.rows.filter(g=>centers(g)).map(sig));
       if(candidate.every(g=>!centers(g)||b.centerTags.has(sig(g)))){
         base=candidate;frameFound=true;break
       }
     }
     if(!frameFound)return {groups:null,nodes:0,board}
   }
   let lists=board<0?full:byCell(boards[board].rows);
   const need=new Map(), tags=new Map();
   if(base){
     for(const g of base)need.set(sig(g),(need.get(sig(g))||0)+1);
     const rows=(board<0?all:boards[board].rows).filter(g=>{tags.set(g,sig(g));return need.has(tags.get(g))});
     lists=byCell(rows)
   }
   const used=new Uint8Array(80), P=[];
   let nodes=0;
   function visit(){
     if(++nodes>limit)return false;
     if(P.length===20){
       if(!base)return true;
       const match=compare(base,P);
       if(!match.ok||P.every(g=>base.some(h=>key(h)===key(g))))return false;
       return match.map.map(i=>P[i])
     }
     let choices=null,ties=0;
     for(let i=0;i<80;i++)if(!used[i]){
       const valid=[];
       for(const g of lists[i]){
         if(!used[g[0]]&&!used[g[1]]&&!used[g[2]]&&!used[g[3]]&&(!base||need.get(tags.get(g))))valid.push(g);
         if(choices&&valid.length>choices.length)break
       }
       if(!valid.length)return false;
       if(!choices||valid.length<choices.length){choices=valid;ties=1}
       else if(valid.length===choices.length&&!rnd(++ties))choices=valid
     }
     while(choices.length&&nodes<limit){
       const j=rnd(choices.length),g=choices[j],tag=tags.get(g);
       choices[j]=choices.at(-1);choices.pop();
       for(const i of g)used[i]=1;
       P.push(g);if(base)need.set(tag,need.get(tag)-1);
       const result=visit();if(result)return result;
       P.pop();if(base)need.set(tag,need.get(tag)+1);
       for(const i of g)used[i]=0
     }
     return false
   }
   const result=visit();
   return {groups:result===true?P:result||null,nodes,board}
 }
 return {pts,id,count,score,rotations,remap,moves,boards,edges,connected,all,compare,display,sample,read,validate,key}
}
if(typeof module!=='undefined')module.exports=engine;
