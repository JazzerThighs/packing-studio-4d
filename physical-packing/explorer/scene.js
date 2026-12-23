// Orthographic solid renderer. Sort cubes along the view normal and cull shared faces.
const add3=(p,q)=>p.map((v,i)=>v+q[i]),sub3=(p,q)=>p.map((v,i)=>v-q[i]),mul3=(p,k)=>p.map(v=>v*k);
function spin(p,i,j,a){
 const q=p.slice(),s=Math.sin(a),c=Math.cos(a);
 q[i]=p[i]*c-p[j]*s;q[j]=p[i]*s+p[j]*c;return q
}
const basis=[[1,0,0],[0,1,0],[0,0,1]];
function camera(){return basis.map(p=>spin(spin(p,0,2,.43),1,2,.49))}
function project(p,mat){return mat.reduce((q,u,i)=>add3(q,mul3(u,p[i])),[0,0,0])}
function dragCamera(cam,x,y){return cam.map(p=>spin(spin(p,0,2,-x*.009),1,2,y*.009))}
function paint(canvas,cam,items,links,mini=false,moving=false,fraction=0,tray=false){
 const rect=canvas.getBoundingClientRect(),w=rect.width,h=rect.height;
 if(!w||!h)return [];
 const ratio=Math.min(2,window.devicePixelRatio||1);
 if(canvas.width!==Math.round(w*ratio)||canvas.height!==Math.round(h*ratio)){
   canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
 }
 const c=canvas.getContext('2d');
 c.setTransform(ratio,0,0,ratio,0,0);c.clearRect(0,0,w,h);
 const spacing=mini?1:1+Number($('gap').value)/150;
 const physicalScale=mini?Math.min(w,h)*.85/Math.max(...[0,1].map(i=>Math.max(...items.map(t=>Math.abs(project(t.pos,cam)[i])))*2+cam.reduce((s,n)=>s+Math.abs(n[i]),0))):
   Math.min(w/9.8,(h-66)/7.2)*Number($('zoom').value)/(100*(1+.72*(spacing-1)));
 const projectedScale=Math.min(w*.97,Math.max(1,h-68)) / (11.25+.039*Number($('gap').value))*Number($('zoom').value)/100;
 const scale=tray?Math.min(w,h)/(5.3*spacing):mix(physicalScale,projectedScale,smooth(fraction));
 const screen=p=>[w/2+p[0]*scale,h/2-p[1]*scale,p[2]];
 const coords=p=>screen(project(p,cam));
 const points=new Map(),copies=new Map(),hits=[];
 const focus=mini?'solid':$('focus').value,merge=$('merge').checked&&spacing===1&&!moving;
 const grid=new Map(items.map(t=>[String(t.pos),t]));
 for(const t of items){
   t.center=t.vertex?t.pos:mul3(t.pos,spacing);t.screen=coords(t.center);
   if(!points.has(t.j))points.set(t.j,t);
   if(t.cell)copies.set(t.j+'|'+t.cell,t);
   t.adj=t.vertex?(t.joins||[[false,false],[false,false],[false,false]]):basis.map(v=>[-1,1].map(s=>merge&&grid.get(String(add3(t.pos,mul3(v,s))))?.owner===t.owner));
 }
 const sorted=items.slice().sort((a,b)=>a.screen[2]-b.screen[2]);
 if(!mini){
   const shadow=c.createRadialGradient(w/2,h*.76,0,w/2,h*.76,Math.max(1,w*.43));
   shadow.addColorStop(0,'#040a13aa');shadow.addColorStop(1,'#040a1300');
   c.save();c.translate(0,h*.76);c.scale(1,.13);c.translate(0,-h*.76);c.fillStyle=shadow;c.fillRect(0,-h*4,w,h*9);c.restore()
 }
 c.lineJoin='round';c.lineCap='round';
 function path(poly){
   c.beginPath();c.moveTo(...poly[0].slice(0,2));for(const q of poly.slice(1))c.lineTo(q[0],q[1]);c.closePath()
 }
 function cube(t){
   const active=t.owner===selected;
   if(!active&&focus==='solo')return;
   const opacity=!active&&focus==='ghost'?Number($('opacity').value)/100:1;
   if(!opacity)return;
   c.globalAlpha=opacity*(t.alpha??1);
   const half=(a,s)=>s*(t.adj[a][+(s>0)]?.5:(t.radius??(moving?.428:.473)));
   // Project each of the eight corners once, shared by its three faces.
   const cached=t.vertex?Array.from({length:8},(_,mask)=>screen(t.vertex([0,1,2].map(k=>half(k,mask&(1<<k)?1:-1))))):null;
   for(let a=0;a<3;a++)for(const side of (t.vertex?[-1,1]:[0])){
     const vectors=t.basis?t.basis.map(v=>project(v,cam)):cam;
     const sign=side||(vectors[a][2]>0?1:-1);let normal=mul3(vectors[a],sign);
     if((!t.vertex&&normal[2]<.00001)||t.adj[a][+(sign>0)])continue;
     const u=(a+1)%3,v=(a+2)%3;
     const corners=[[-1,-1],[1,-1],[1,1],[-1,1]];
     const poly=corners.map(([i,j])=>{
       if(cached)return cached[((sign>0)<<a)|((i>0)<<u)|((j>0)<<v)];
       const offset=[0,0,0];offset[a]=half(a,sign);offset[u]=half(u,i);offset[v]=half(v,j);
       return coords(add3(t.center,t.basis?project(offset,t.basis):offset))
     });
     if(t.vertex){
       const local=poly.map(q=>[(q[0]-w/2)/scale,(h/2-q[1])/scale,q[2]]);
       const x=sub3(local[1],local[0]),y=sub3(local[3],local[0]);
       const n=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]];
       const len=Math.hypot(...n);
       if(len<.000001)continue;
       const dot=sub3(local[0],t.center).reduce((s,v,k)=>s+v*n[k],0);
       normal=mul3(n,Math.sign(dot)/len);
       if(normal[2]<=.00001)continue
     }
     const light=normal[1]*.58-normal[0]*.32+normal[2]*.34;
     const hue=(t.owner*137.51+166)%360;
     const lum=(active?58:48)+(t.owner%2)*6+light*19;
     const tint=t.cell&&$('palette4').value==='cells'&&!active?cellColors[t.cell]:null;
     const k=tint?(tray?1:smooth(fraction)):0;
     path(poly);
     c.fillStyle='hsl('+mix(hue,tint?.[0]??hue,k)+' '+mix(active?86:64,tint?.[1]??64,k)+'% '+mix(lum,(tint?.[2]??50)+light*16,k)+'%)';c.fill();
     c.strokeStyle=c.fillStyle;c.lineWidth=.8;c.stroke();
     for(let k=0;k<4;k++){
       const axis=k%2?u:v,sgn=corners[k][k%2?0:1];
       if(t.adj[axis][+(sgn>0)])continue;
       const from=poly[k],to=poly[(k+1)%4];
       c.beginPath();c.moveTo(from[0],from[1]);c.lineTo(to[0],to[1]);
       c.strokeStyle=active?'#ecfff9':t.preview?'#ffdc82':'#07111edb';
       c.lineWidth=active?1.9:t.preview?2:1.2;c.stroke()
     }
     hits.push({poly,t,axis:a,sign})
   }
   c.globalAlpha=1
 }
 for(const t of sorted)if(focus!=='ghost'||t.owner!==selected)cube(t);
 if(focus==='ghost')for(const t of sorted)if(t.owner===selected)cube(t);
 if(!moving)for(const [index,[a,b,owner]] of links.entries()){
   if($('links').value==='none'||(owner!==selected&&($('links').value!=='all'||focus==='solo')))continue;
   if(!points.has(a)||!points.has(b))continue;
   let p=points.get(a).screen,q=points.get(b).screen;
   if(fraction>.5){
     let front=-Infinity;
     for(const name of cells){
       const u=copies.get(a+'|'+name),v=copies.get(b+'|'+name);
       if(u&&v&&u.screen[2]+v.screen[2]>front){
         p=u.screen;q=v.screen;front=p[2]+q[2]
       }
     }
     if(front===-Infinity&&fraction===1)continue
   }
   const vertical=Math.abs(p[0]-q[0])<Math.abs(p[1]-q[1]);
   const cross=vertical?0:1;
   const mid=(p[cross]+q[cross])/2;
   const group=items.filter(t=>t.owner===owner);const mean=group.reduce((s,t)=>s+t.screen[cross]/group.length,0);
   const bend=(mid<mean?-1:1)*Math.min(h*.3,scale*2.1)*mix(1,.24,smooth(fraction));
   const cy=Math.max(14,Math.min(h-14,(p[1]+q[1])/2+(vertical?0:bend)));
   const cx=(p[0]+q[0])/2+(vertical?bend:0);
   c.beginPath();c.moveTo(p[0],p[1]);c.quadraticCurveTo(cx,cy,q[0],q[1]);
   c.strokeStyle='#08111cec';c.lineWidth=5;c.stroke();
   c.setLineDash([5,5]);c.strokeStyle=owner===selected?'#ffe196':color(owner);c.lineWidth=2.6;c.stroke();c.setLineDash([])
 }
 if(!moving)for(const t of sorted)if(t.owner===selected){
   if(t.vertex&&!t.first&&fraction<.38)continue;
   c.globalAlpha=t.alpha??1;
   const [x,y]=t.screen,rad=Math.max(5,Math.min(fraction>.5?8:11,scale*.23));
   c.fillStyle='#0b1929';c.beginPath();c.arc(x,y,rad,0,Math.PI*2);c.fill();
   c.strokeStyle='#f1fff7';c.lineWidth=1;c.stroke();
   c.fillStyle='white';c.font='bold '+Math.round(rad*1.34)+'px system-ui';c.textAlign='center';c.textBaseline='middle';c.fillText('ABCD'[t.unit],x,y+.5)
 }
 c.globalAlpha=1;return hits
}
function hitAt(hits,x,y){
 for(let i=hits.length-1;i>=0;i--){
   const {poly}=hits[i];let inside=false;
   for(let j=0,k=3;j<4;k=j++){
     const a=poly[j],b=poly[k];
     if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside
   }
   if(inside)return hits[i]
 }
}
function reconstruction(group){
 const axes=[0,1,2,3].filter(k=>group.some(j=>e.pts[j][k]!==e.pts[group[0]][k]));
 if(!e.connected(group,e.edges)||axes.length>3)return null;
 const center=axes.map(k=>group.reduce((s,j)=>s+e.pts[j][k]/4,0));
 const items=group.map((j,unit)=>({j,unit,owner:selected,pos:[0,1,2].map(k=>k<axes.length?e.pts[j][axes[k]]-center[k]:0)}));
 return {items,axes:axes.map(i=>'XYZW'[i]).join('')}
}
