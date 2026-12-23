// Sticker geometry in the moving puzzle frame. A slot has one sticker
// on each signed coordinate hyperplane through its nonzero components.
const dims=[0,1,2,3],signNames=[['Left','Right'],['Down','Up'],['Back','Front'],['Inner','Outer']];
const cellName=(a,s)=>signNames[a][+(s>0)];
const cellColors={Inner:[272,76,42],Outer:[322,80,56],Right:[355,82,44],Left:[32,93,52],Up:[204,92,51],Down:[96,64,49],Front:[0,0,83],Back:[55,92,51]};
const facing=()=>basis.map(p=>spin(spin(p,0,2,Math.PI/4),1,2,Math.asin(1/Math.sqrt(3))));
let hyperCam=facing(),blend=0,morphFrame=0,goal=0,trayHits=[];
const mix=(a,b,k)=>a+(b-a)*k;
const mixPoint=(a,b,k)=>a.map((v,i)=>mix(v,b[i],k));
const clamp01=t=>Math.min(1,Math.max(0,t));
function smooth(t){t=clamp01(t);return t*t*(3-2*t)}
const perspective=p=>mul3(p.slice(0,3),10/(10-p[3]));
const stretch=()=>4.45+Number($('gap').value)*.018;
function stickerPoint(p,a){
 const v=p.slice();v[a]=Math.sign(v[a])*stretch();return v
}
function rotationsFor(a){
 const free=dims.filter(k=>k!==a),out=[];
 for(const i of free)for(const j of free)if(i<j)for(const turns of [1,-1,2])out.push({i,j,angle:turns*Math.PI/2});
 return out
}
function planeMap({i,j,angle},axis,side){
 return e.pts.map((p,k)=>axis===-1||p[axis]===side?e.id(spin(p,i,j,angle).map(Math.round)):k)
}
function inferMotion(before,after){
 const perm=[];
 before.items.forEach((item,i)=>perm[item.j]=after.items[i].j);
 const n=perm.filter((j,i)=>j!==i).length;
 if(!n)return null;
 for(const axis of n===72?[-1]:dims)for(const side of axis<0?[1]:[-1,1]){
   if(axis>=0&&perm.some((j,i)=>j!==i&&e.pts[i][axis]!==side))continue;
   for(const op of rotationsFor(axis)){
     if(planeMap(op,axis,side).every((j,i)=>j===perm[i]))return {...op,axis,side}
   }
 }
 throw Error('Unknown position motion')
}
function turnInFrame(axis,side,op){
 const s=state(),r=e.rotations[s.rotation],m=planeMap(op,axis,side);
 const local=r.map(j=>r.indexOf(m[j]));
 const title=cellName(axis,side)+' '+('XYZW'[op.i])+('XYZW'[op.j])+(op.angle>0?'+':'−');
 perform(title,{...s,groups:e.remap(s.groups,local)})
}
function planeButtons(){
 const [axis,side]=cellAxis[$('axis4').value];
 $('planes4').replaceChildren();
 for(const op of rotationsFor(axis))if(Math.abs(op.angle)<2){
   const button=document.createElement('button');
   button.textContent='XYZW'[op.i]+'XYZW'[op.j]+(op.angle>0?'+':'−');
   button.onclick=()=>turnInFrame(axis,side,op);
   $('planes4').append(button)
 }
}
function swipeSticker(hit,dx,dy){
 const {j,facet}=hit.t,p=e.pts[j],center=stickerPoint(p,facet);
 let best=-Infinity,chosen;
 for(const op of rotationsFor(facet)){
   if(Math.abs(op.angle)>2||(!p[op.i]&&!p[op.j]))continue;
   const point=facet===3&&p[3]>0?v=>v.slice(0,3):perspective;
   const d=project(sub3(point(spin(center,op.i,op.j,op.angle*.05)),point(center)),hyperCam);
   const score=(d[0]*dx-d[1]*dy)/Math.max(.0001,Math.hypot(d[0],d[1]));
   if(score>best){best=score;chosen=op}
 }
 if(chosen){$('axis4').value=hit.t.cell;planeButtons();turnInFrame(facet,p[facet],chosen)}
 else note('Swipe an off-center sticker to turn this cell.')
}
// At rest the +W cell lies on the camera side. Its stickers remain in
// the model and are also available in a separate interactive tray.
function stickerScene(source,t,motion=null,progress=0){
 const items=[],tray=[],mapped=new Map();
 const spacing=1+Number($('gap').value)/150;
 const spread=smooth((t-.08)/.85),peel=smooth(t/.29);
 const zoomOut=1-.17*Math.sin(t*Math.PI);
 for(const item of source.items){
   const p=e.pts[item.j],active=motion&&(motion.axis<0||p[motion.axis]===motion.side);
   const rotate=v=>active?spin(v,motion.i,motion.j,motion.angle*progress):v;
   let rank=0;
   for(const a of dims)if(p[a]){
     const cell=cellName(a,p[a]),center=stickerPoint(p,a);
     const normal=rotate(dims.map(k=>+(k===a)*p[a]));
     const local=[0,1,2].map(k=>k===a?3:k);
     const visible=1-smooth((normal[3]-.32)/.14);
     if(a===3&&p[a]>0)tray.push({...item,facet:a,cell,pos:p.slice(0,3)});
     const first=rank++===0;
     const alpha=(first?1:smooth(t/.24))*(1-(1-visible)*smooth((t-.18)/.42));
     if(alpha<.001)continue;
     const base=project(mul3(item.pos,spacing),cam);
     const direction=project(normal.slice(0,3),hyperCam);
     const offset=mul3(direction,.66*Math.sin(Math.PI*t));
     const radius=mix(.473,.355,peel);
     function vertex(delta){
       const point=center.slice();
       for(let k=0;k<3;k++)point[local[k]]+=delta[k]*(k===a?p[a]:1);
       const end=project(perspective(rotate(point)),hyperCam);
       const begin=add3(base,project(delta,cam));
       return mul3(add3(mixPoint(begin,end,spread),offset),zoomOut)
     }
     const pos=vertex([0,0,0]);
     const tile={...item,facet:a,cell,pos,vertex,alpha,radius,first,local};
     items.push(tile);mapped.set(item.j+'|'+cell,tile)
   }
 }
 if(!motion&&t===1&&spacing===1&&$('merge').checked){
   for(const item of items){
     item.joins=item.local.map((axis,k)=>[-1,1].map(s=>{
       const p=e.pts[item.j].slice();
       p[axis]+=s*(k===item.facet?p[item.facet]:1);
       return mapped.get(e.id(p)+'|'+item.cell)?.owner===item.owner
     }))
   }
 }
 return {items,tray}
}
function drawHyper(source,motion=null,progress=0,moving=false){
 const frame=stickerScene(source,blend,motion,progress);
 const h=paint($('scene'),basis,frame.items,source.links,false,moving,blend);
 if(!$('outerPanel').hidden){
   trayHits=paint($('outerView'),hyperCam,frame.tray,[],false,moving,0,true);
 }else trayHits=[];
 return h
}
function hyperMotion(source,dest,start){
 const op=inferMotion(source,dest);
 if(!op){note('Scaffold changed. The projected 4D positions are unchanged.');redraw();return}
 function tick(now){
   const u=clamp01((now-start)/420);
   if(u>=1){anim=0;redraw();return}
   drawHyper(source,op,smooth(u),true);anim=requestAnimationFrame(tick)
 }
 anim=requestAnimationFrame(tick)
}
function stopMorph(){
 cancelAnimationFrame(morphFrame);morphFrame=0
}
function syncProjection(){
 $('scrub').value=Math.round(blend*1000);
 $('physical').setAttribute('aria-pressed',String(blend===0));
 $('hyper').setAttribute('aria-pressed',String(blend===1));
 $('morph').textContent=morphFrame?'Pause':blend===1?'Fold back':blend===0?'Unfold':'Resume';
 $('projected').hidden=blend===0;$('cell4').hidden=blend===0;
 $('palette4').disabled=blend===0;
 $('outerPanel').hidden=blend<1||!$('showOuter').checked;
 const hidden=pose?.T[selected].findIndex(j=>String(e.pts[j])==='0,0,0,1');
 $('info4').textContent=blend===1?'7 cells · 189 stickers. Repeated letters belong to one unit. '+(hidden>=0?'Unit '+('ABCD'[hidden])+' is in the outer cell. ':'')+'Show +W to inspect its 27 stickers.':'Each unit separates into one block per sticker. Drag the slider to inspect the transition.';
 $('projectionReadout').textContent=Math.round(100*blend)+'%';
}
function chooseProjection(dest,play=true){
 stopMorph();cancelAnimationFrame(anim);anim=0;
 goal=dest;$('view').value=dest?'hyper':'model';
 const from=blend;
 if(!play||!$('animate').checked||window.matchMedia('(prefers-reduced-motion: reduce)').matches||from===dest){
   blend=dest;syncProjection();render();return
 }
 const start=performance.now(),duration=Math.max(180,Math.abs(dest-from)*Number($('duration').value)*1000);
 function tick(now){
   const u=clamp01((now-start)/duration);
   blend=mix(from,dest,smooth(u));
   if(u===1){blend=dest;morphFrame=0}
   else morphFrame=requestAnimationFrame(tick);
   syncProjection();redraw()
 }
 render();morphFrame=requestAnimationFrame(tick);syncProjection()
}
function projectionControls(){
 for(const name of cells)$('axis4').add(new Option(name,name));
 $('axis4').onchange=planeButtons;planeButtons();
 $('palette4').onchange=redraw;
 $('physical').onclick=()=>chooseProjection(0);
 $('hyper').onclick=()=>chooseProjection(1);
 $('morph').onclick=()=>{
   if(morphFrame){stopMorph();syncProjection()}
   else chooseProjection(blend===1?0:blend===0?1:goal,true)
 };
 $('scrub').oninput=()=>{
   stopMorph();cancelAnimationFrame(anim);anim=0;
   blend=Number($('scrub').value)/1000;goal=blend===1?0:1;
   $('view').value=blend>=.5?'hyper':'model';syncProjection();redraw()
 };
 $('showOuter').onchange=()=>{syncProjection();redraw()};
 $('view').onchange=()=>{
   const wasLayer=$('stage').hidden;
   if(is3D())chooseProjection(Number($('view').value==='hyper'),!wasLayer);
   else {stopMorph();render()}
 };
 $('duration').oninput=()=>$('seconds').textContent=Number($('duration').value).toFixed(1)+' s';
 gestures($('outerView'),false,true)
}
