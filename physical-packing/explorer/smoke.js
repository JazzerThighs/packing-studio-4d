// Exercise the shipped script in a small DOM test double. No browser rendering.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/../PackingStudio4D.html','utf8');
class Element {
 constructor(){this.children=[];this.attributes={};this.style={setProperty(){}};this.dataset={};this.value='0';this.selectedOptions=[]}
 add(o){if(!this.selectedOptions.length){this.selectedOptions.push(o);this.value=o.value}}
 replaceChildren(){this.children=[]}
 setAttribute(k,v){this.attributes[k]=v}
 getBoundingClientRect(){return {width:800,height:460,top:0,left:0}}
 getContext(){return new Proxy({createRadialGradient(){return {addColorStop(){}}}},{get:(o,k)=>o[k]||(()=>{})})}
 append(child){this.children.push(child)}
 set innerHTML(v){this.children=[];this.html=v}
}
const dom=Object.fromEntries(Array.from(html.matchAll(/ id="([^"]+)"/g),m=>[m[1],new Element()]));
dom.mode.value='4d';dom.labels.checked=true;dom.view.value='net';dom.seed.value=2;
for(const k of ['merge','animate'])dom[k].checked=true;
dom.duration.value=2.4;dom.zoom.value=100;dom.opacity.value=40;dom.focus.value='ghost';dom.links.value='one';
const document={querySelectorAll:()=>[],getElementById:i=>dom[i],createElement:()=>new Element()};
const context=vm.createContext({document,window:{devicePixelRatio:1,addEventListener(){},matchMedia(){return {matches:true}}},cancelAnimationFrame(){},Option:class{constructor(text,value){this.text=text;this.value=value}}});
vm.runInContext(html.split('<script>')[1].split('</script>')[0],context);
assert.match(dom.summary.textContent,/best 4 split/);
assert.match(dom.compare.textContent,/Same family/);
dom.swap.onclick();assert.match(dom.summary.textContent,/best 0 split/);
dom.plus.onclick();assert.match(dom.compare.textContent,/Same family/);
dom.undo.onclick();dom.new.onclick();dom.pin.onclick();dom.family.onclick();
assert.match(dom.compare.textContent,/Same family/);
dom.view.value='fold';dom.view.onchange();assert.equal(dom.board.children.length,8);
assert.equal(dom.board.children.flatMap(p=>p.children).filter(c=>c.className).length,80);
console.log('Offline script smoke test passed')
const run=code=>vm.runInContext(code,context);
dom.demo.onclick();
assert.equal(dom.view.value,'model');
assert.equal(run('pose.items.length'),80);
assert.equal(run('pose.links.filter(l=>l[2]===selected).length'),2);
assert.equal(run('reconstruction(pose.T[selected]).axes'),'YW');
assert(run('e.all.every(g=>reconstruction(g).items.every((t,i,all)=>all.every(u=> (Math.hypot(...sub3(t.pos,u.pos))===1)===e.edges[t.j].includes(u.j))))'));
const snapshot=()=>run('JSON.stringify(state())');
const start=snapshot();
let frame;
context.performance={now:()=>0};
context.window.matchMedia=()=>({matches:false});
context.requestAnimationFrame=fn=>{frame=fn;return 1};
for(const control of ['turns','gyros','rolls','slides']){
 for(const btn of dom[control].children){
  if(!run('phys.states[state().board].hasOwnProperty("'+btn.dataset.move+'")'))continue;
  btn.onclick();frame(160);frame(330);
  const after=snapshot();
  dom.backstep.onclick();assert.equal(snapshot(),start);
  dom.redo.onclick();assert.equal(snapshot(),after);
  dom.restart.onclick();assert.equal(snapshot(),start)
 }
}
dom.scene.setPointerCapture=()=>{};
const point=run('hits.at(-1).poly.reduce((s,p)=>add3(s,mul3(p,.25)),[0,0,0])');
const ev={clientX:point[0],clientY:point[1],pointerId:1,button:0};
dom.scene.onpointerdown(ev);dom.scene.onpointerup(ev);
assert.equal(run('selected===hits.at(-1).t.owner'),true);
dom.twist.onclick();
dom.scene.onpointerdown(ev);dom.scene.onpointermove({...ev,clientX:ev.clientX+80});dom.scene.onpointerup(ev);
assert.equal(run('historyP.length'),1);
dom.restart.onclick();assert.equal(snapshot(),start);
console.log('3D controls, projection, animation, gestures, undo and reset passed');
assert.equal(dom.rejoin.disabled,false);
dom.rejoin.onclick();
assert.equal(dom.rejoin.disabled,true);
assert.match(dom.path.textContent,/intact/);
assert.equal(run('pose.links.filter(l=>l[2]===selected).length'),0);
dom.backstep.onclick();assert.equal(snapshot(),start);
console.log('Guided regrip passed');
dom.hyper.onclick();frame(1200);
assert.equal(run('blend'),.5);
dom.morph.onclick();assert.equal(run('morphFrame'),0);
dom.morph.onclick();frame(1500);
assert.equal(run('blend'),1);
assert.equal(snapshot(),start);
assert.equal(run('stickerScene(pose,1).items.length'),189);
assert.equal(run('stickerScene(pose,1).tray.length'),27);
assert(run('cells.every(c=>[...stickerScene(pose,1).items,...stickerScene(pose,1).tray].filter(t=>t.cell===c).length===27)'));
assert(run('pose.items.every(p=>[...stickerScene(pose,1).items,...stickerScene(pose,1).tray].filter(t=>t.j===p.j&&t.owner===p.owner&&p.unit===t.unit).length===e.count[p.j])'));
assert(run('hits.every(h=>h.poly.flat().every(Number.isFinite))'));
dom.showOuter.checked=true;dom.showOuter.onchange();
assert(run("trayHits.length>0&&trayHits.every(h=>h.t.cell==='Outer')"));
run(`for(const action in phys.maps){
 const board=phys.states.findIndex(o=>action in o);
 const s={...state(),board};
 const a=model(s),b=model(phys.step(s,action));
 const motion=inferMotion(a,b);
 if(motion){
   for(const time of [.15,.5,.85]){
     const frame=stickerScene(a,1,motion,time);
     if(!frame.items.every(t=>t.vertex([.3,.3,.3]).every(Number.isFinite)))throw Error(action);
   }
 }else if(a.items.some((t,i)=>t.j!==b.items[i].j))throw Error(action)
}`);
for(const cell of run('cells')){
 dom.axis4.value=cell;dom.axis4.onchange();
 assert.equal(dom.planes4.children.length,6);
 for(const button of dom.planes4.children){
   button.onclick();frame(180);frame(435);
   assert.notEqual(snapshot(),start);
   assert.match(dom.compare.textContent,/Same family/);
   dom.backstep.onclick();assert.equal(snapshot(),start)
 }
}
dom.palette4.value='cells';dom.palette4.onchange();
const target=run('hits.slice().reverse().find(h=>e.count[h.t.j]>1).poly.reduce((s,p)=>add3(s,mul3(p,.25)),[0,0,0])');
const event={...ev,clientX:target[0],clientY:target[1]};
dom.scene.onpointerdown(event);dom.scene.onpointerup(event);
assert.equal(run('selected===hitAt(hits,'+event.clientX+','+event.clientY+').t.owner'),true);
dom.twist.onclick();dom.scene.onpointerdown(event);dom.scene.onpointermove({...event,clientX:event.clientX+90});dom.scene.onpointerup(event);
assert.equal(run('historyP.length'),1);
frame(435);
const moved=snapshot();
dom.physical.onclick();frame(2500);
assert.equal(run('blend'),0);assert.equal(snapshot(),moved);
dom.backstep.onclick();assert.equal(run('JSON.stringify(P)===JSON.stringify(initial.groups)'),true);
console.log('216 stickers, 32 physical controls, 48 projected turns, swipe and reversible morph passed');
