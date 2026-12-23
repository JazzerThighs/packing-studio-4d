const phys=physicalEngine(e,/*REFERENCE*/);
let cam=camera(),smallCam=camera(),hits=[],preview='',pose=null,redoStack=[],initial=null,anim=0;
const cells=['Right','Left','Inner','Outer','Up','Down','Front','Back'];
const cellAxis={Right:[0,1],Left:[0,-1],Inner:[3,-1],Outer:[3,1],Up:[1,1],Down:[1,-1],Front:[2,1],Back:[2,-1]};
const state=()=>({groups:P,rotation:+$('rot').value,board:+$('layout').value,selected,name:nameP});
const is3D=()=>['model','hyper'].includes($('view').value);
const shifted=(x)=>[x[0]-3.5,x[1],x[2]];
function model(s){
 const b=e.boards[s.board],T=e.remap(s.groups,e.rotations[s.rotation]),items=[],links=[];
 T.forEach((g,owner)=>g.forEach((j,unit)=>{
   items.push({j,unit,owner,pos:shifted(b.xyz[j])});
   for(const k of g.slice(unit+1))if(e.edges[j].includes(k)&&!b.edges[j].includes(k))links.push([j,k,owner])
 }));
 return {items,links,T}
}
function redraw(){
 if(!is3D()||!pose)return;
 for(const t of pose.items)t.preview=!!preview&&phys.maps[preview][t.j]!==t.j;
 hits=blend>0?drawHyper(pose):paint($('scene'),cam,pose.items,pose.links);
 const form=reconstruction(pose.T[selected]);
 $('mini').hidden=!form;$('mini').style.display=form?'block':'none';
 if(form)paint($('mini'),smallCam,form.items,[],true)
}
function updateStage(){
 cancelAnimationFrame(anim);anim=0;
 $('stage').hidden=!is3D();$('board').hidden=$('legend').hidden=is3D();
 const s=state();pose=model(s);syncProjection();
 $('backstep').disabled=$('undo').disabled=!historyP.length;
 $('redo').disabled=!redoStack.length;
 const g=pose.T[selected],n=pose.links.filter(l=>l[2]===selected).length;
 const form=reconstruction(g);
 $('mini').parentElement?.classList.toggle('loose',!form);
 const path=phys.route(s,selected);
 $('rejoin').disabled=!path?.length;
 $('rejoin').onclick=()=>{if(path?.length)move(path[0])};
 $('path').textContent=!form?'A turn separated this group in 4D. Regripping alone cannot join it.':!path?'No intact view reachable by regrips.':path.length?'Shortest physical route · '+path.join(' → '):'Piece intact on the physical scaffold.';
 $('current').textContent='Piece '+label(selected);
 $('shape').textContent=form?'Reconstructed · '+form.axes:'Disconnected in 4D';
 $('bondtext').textContent=n+' hidden physical '+(n===1?'bond':'bonds')+' · score ('+e.score(g).join(', ')+')';
 $('caption').textContent='P'+label(selected)+'  /  '+(form?(n?n+' hidden':'intact'):'loose')+'  /  R'+s.rotation;
 $('log').textContent=historyP.length+' moves · '+(historyP.slice(-5).map(a=>a.action).join('  ›  ')||'Ready');
 for(const button of document.querySelectorAll('[data-move]'))button.disabled=!(button.dataset.move in phys.states[s.board]);
 redraw()
}
function transition(old,action){
 if(!is3D()||!$('animate').checked||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 const from=model(old),to=pose,start=performance.now();
 if(blend===1)return hyperMotion(from,to,start);
 if(blend>0)return;
 // Rigid turns use the projected plane of the physical cell. Regrips interpolate slots.
 const [cell,dir]=action.split('-');
 const axes=dir==='180'?(cell==='Up'||cell==='Down'?[0,2]:[0,1]):
   dir&&/^[XYZ]{2}$/.test(dir)?dir.split('').map(a=>'XYZ'.indexOf(a)):null;
 const centerX=(cell==='Right'||cell==='Left')?(old.board<8?.5:-.5)+(cell==='Right'?2:-2):(old.board<8?.5:-.5);
 const pivot=[centerX,0,0];
 const orientations=[];
 const trajectories=to.items.map((t,i)=>{
   const a=from.items[i].pos,b=t.pos;
   if(String(a)===String(b))return ()=>b;
   if(axes){
     const local=sub3(a,pivot);
     for(const angle of dir==='180'?[Math.PI]:[Math.PI/2,-Math.PI/2]){
       const arc=u=>add3(pivot,spin(local,...axes,angle*u));
       if(Math.hypot(...sub3(arc(1),b))<.001){
         orientations[i]=u=>basis.map(v=>spin(v,...axes,angle*u));
         return arc
       }
     }
   }
   const distance=Math.hypot(...sub3(b,a));
   return u=>add3(add3(mul3(a,1-u),mul3(b,u)),[0,Math.sin(Math.PI*u)*Math.min(1.6,distance*.28)*(a[1]<0?-1:1),0])
 });
 function frame(now){
   const t=Math.min(1,(now-start)/320),u=t*t*(3-2*t);
   if(t>=1){anim=0;redraw();return}
   paint($('scene'),cam,to.items.map((item,i)=>({...item,pos:trajectories[i](u),basis:orientations[i]?.(u)})),[],false,true);
   anim=requestAnimationFrame(frame)
 }
 anim=requestAnimationFrame(frame)
}
function restore(s){
 const changed=s.groups!==P;P=s.groups;nameP=s.name;selected=s.selected;
 $('layout').value=s.board;$('rot').value=s.rotation;
 if(changed)d=e.display(P);
 render();match()
}
function perform(action,target){
 stopMorph();const old=state();
 historyP.push({...old,action});redoStack=[];
 preview='';restore(target);transition(old,action)
}
function move(action){
 if(!(action in phys.states[state().board]))return;
 perform(action,phys.step(state(),action))
}
function undoMove(){
 const last=historyP.pop();if(!last)return;
 redoStack.push({...state(),action:last.action});restore(last)
}
function redoMove(){
 const next=redoStack.pop();if(!next)return;
 historyP.push({...state(),action:next.action});restore(next)
}
function buttons(id,entries){
 $(id).replaceChildren();
 for(const [action,title] of entries){
   const b=document.createElement('button');b.dataset.move=action;b.textContent=title;b.title=action;
   b.onclick=()=>move(action);b.onpointerenter=()=>{if(!anim){preview=action;redraw()}};
   b.onpointerleave=()=>{preview='';if(!anim)redraw()};$(id).append(b)
 }
}
function turnButtons(){
 const name=$('cell').value;
 buttons('turns',Object.keys(phys.maps).filter(k=>k.startsWith(name+'-')).map(k=>[k,k.split('-')[1].replace('180','180°')]))
}
for(const cell of cells)$('cell').add(new Option(cell,cell));
$('cell').onchange=turnButtons;turnButtons();
buttons('gyros',cells.filter(c=>!['Inner','Outer'].includes(c)).map(c=>['Gyro-'+c,c]));
buttons('slides',[['SlideLeft','←'],['SlideRight','→'],['Flip','Flip fins'],['Transfer','Move outer']]);
buttons('rolls',[['Roll-ZY','ZY'],['Roll-YZ','YZ']]);
$('backstep').onclick=undoMove;$('redo').onclick=redoMove;
$('restart').onclick=()=>{if(initial){historyP=[];redoStack=[];restore(initial)}};
$('home').onclick=()=>{cam=camera();hyperCam=facing();smallCam=camera();$('zoom').value=100;redraw()};
for(const k of ['gap','zoom','opacity','focus','links','merge'])$(k).oninput=redraw;
$('prev').onclick=()=>{selected=(selected+19)%20;render()};
$('next').onclick=()=>{selected=(selected+1)%20;render()};
let twist=false;
function control(mode){
 twist=mode;$('orbit').setAttribute('aria-pressed',String(!mode));$('twist').setAttribute('aria-pressed',String(mode));
 $('guide').textContent=mode?'Swipe a cube to turn its cell. Drag empty space or right-drag to orbit. Tap to select.':'Drag to orbit · tap a piece · scroll or pinch to zoom · switch to Turn to swipe cells.'
}
$('orbit').onclick=()=>control(false);$('twist').onclick=()=>control(true);control(false);
function swipe(hit,dx,dy){
 const j=hit.t.j,b=e.boards[state().board];
 const possible=cells.filter(c=>e.pts[j][cellAxis[c][0]]===cellAxis[c][1]);
 const primary=b.order.indexOf(j),slot=manifest.raw_configurations[state().board].slots[primary].split('[')[0];
 const natural=({top:'Up',bottom:'Down',front:'Front',back:'Back',inner:'Inner',outer:'Outer',right:'Right',left:'Left'})[slot];
 const current=$('cell').value;
 let best=-Infinity,chosen;
 for(const cell of possible)for(const [action,r] of Object.entries(phys.maps)){
   if(!action.startsWith(cell+'-')||r[j]===j)continue;
   const q=project(sub3(b.xyz[r[j]],b.xyz[j]),cam);
   const dot=(dx*q[0]-dy*q[1])/(Math.hypot(dx,dy)*Math.max(.01,Math.hypot(q[0],q[1])));
   const score=(cell===current?2.5:cell===natural?1.1:0)+(action.endsWith('180')?.25:dot);
   if(score>best){chosen=action;best=score}
 }
 if(chosen){$('cell').value=chosen.split('-')[0];turnButtons();move(chosen)}
 else note('That unit is on a turn axis. Try an off-center unit or use the turn buttons.')
}
function gestures(canvas,mini=false,tray=false){
 const pointers=new Map();
 const dist=()=>{const [p,q]=[...pointers.values()];return Math.hypot(p.x-q.x,p.y-q.y)};
 canvas.oncontextmenu=ev=>ev.preventDefault();
 canvas.onpointerdown=ev=>{
   if(anim)return;
   canvas.setPointerCapture(ev.pointerId);
   const rect=canvas.getBoundingClientRect(),x=ev.clientX-rect.left,y=ev.clientY-rect.top;
   const hit=mini?null:hitAt(tray?trayHits:hits,x,y);
   pointers.set(ev.pointerId,{x,y,x0:x,y0:y,hit,turn:hit&&twist&&ev.button===0});
   if(pointers.size>1)for(const p of pointers.values())p.pinch=true
 };
 canvas.onpointermove=ev=>{
   const p=pointers.get(ev.pointerId);if(!p)return;
   const rect=canvas.getBoundingClientRect(),x=ev.clientX-rect.left,y=ev.clientY-rect.top;
   const dx=x-p.x,dy=y-p.y,was=pointers.size===2?dist():0;
   p.x=x;p.y=y;
   if(was&&!mini)$('zoom').value=Math.max(55,Math.min(230,+$('zoom').value*dist()/was));
   else if(!p.turn&&!p.pinch){
     if(mini)smallCam=dragCamera(smallCam,dx,dy);else {if(blend>0)hyperCam=dragCamera(hyperCam,dx,dy);if(blend<1)cam=dragCamera(cam,dx,dy)}
   }
   redraw()
 };
 canvas.onpointerup=ev=>{
   const p=pointers.get(ev.pointerId);pointers.delete(ev.pointerId);if(!p||p.pinch||!p.hit)return;
   const dx=p.x-p.x0,dy=p.y-p.y0;
   if(Math.hypot(dx,dy)<7){
     selected=p.hit.t.owner;
     const slot=manifest.raw_configurations[state().board].slots[e.boards[state().board].order.indexOf(p.hit.t.j)].split('[')[0];
     $('cell').value=p.hit.t.cell||({top:'Up',bottom:'Down'})[slot]||slot[0].toUpperCase()+slot.slice(1);
     if(p.hit.t.cell){$('axis4').value=p.hit.t.cell;planeButtons()}
     turnButtons();render()
   }
   else if(p.turn){if(p.hit.t.cell)swipeSticker(p.hit,dx,dy);else swipe(p.hit,dx,dy)}
 };
 canvas.onpointercancel=ev=>pointers.delete(ev.pointerId);
 if(!mini)canvas.onwheel=ev=>{ev.preventDefault();$('zoom').value=Math.max(55,Math.min(230,+$('zoom').value*Math.exp(-ev.deltaY*.001)));redraw()}
}
gestures($('scene'));gestures($('mini'),true);
window.addEventListener('resize',redraw);
window.addEventListener('keydown',ev=>{
 if(/INPUT|SELECT|BUTTON/.test(ev.target.tagName)||ev.altKey||ev.metaKey||ev.ctrlKey||!is3D())return;
 const key=ev.key.toLowerCase();
 if(key==='h')chooseProjection(blend>=.5?0:1);
 if(key==='z')undoMove();if(key==='y')redoMove();
 if(key==='t')control(!twist);
 if(key==='[')$('prev').click();if(key===']')$('next').click();
 if(key==='arrowleft'||key==='arrowright'){ev.preventDefault();move(key==='arrowleft'?'SlideLeft':'SlideRight')}
});
