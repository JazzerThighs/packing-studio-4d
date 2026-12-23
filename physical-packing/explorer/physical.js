// A view is a proper frame R followed by a settled slot layout B.
// Keep the underlying groups in their original coordinates during regrips.
function physicalEngine(e,table){
 const order=e.boards[0].order;
 const maps=Object.fromEntries(Object.entries(table.maps).map(([k,p])=>[k,order.map((_,i)=>order[p[order.indexOf(i)]])]));
 const frames=new Map(e.rotations.map((r,i)=>[String(r),i]));
 function step(state,action){
   const {groups,board,rotation}=state;
   const next=table.states[board][action];
   if(next===undefined)throw Error('Unavailable move '+action);
   const r=e.rotations[rotation],m=maps[action],after=r.map(j=>m[j]);
   const newFrame=frames.get(String(after));
   if(newFrame!==undefined)return {...state,board:next,rotation:newFrame};
   return {...state,groups:e.remap(groups,after.map(i=>r.indexOf(i))),board:next}
 }
 // Breadth-first over regrips only. Never move a group relative to another.
 const grips=Object.keys(maps).filter(k=>frames.has(String(maps[k])));
 const frameMoves=e.rotations.map(r=>Object.fromEntries(grips.map(k=>[k,frames.get(String(r.map(j=>maps[k][j])))])));
 function route(start,piece){
   const group=start.groups[piece];
   if(!e.connected(group,e.edges))return null;
   const seen=new Set(),queue=[];
   function push(board,rotation,path){
     const id=board*192+rotation;
     if(!seen.has(id)){seen.add(id);queue.push({board,rotation,path})}
   }
   push(start.board,start.rotation,[]);
   for(const {board,rotation,path} of queue){
     const r=e.rotations[rotation],b=e.boards[board];
     if(b.valid.has(e.key(group.map(j=>r[j]))))return path;
     for(const k of grips)if(k in table.states[board])push(table.states[board][k],frameMoves[rotation][k],[...path,k])
   }
   return null
 }
 return {maps,step,states:table.states,route,grips}
}
if(typeof module!=='undefined')module.exports=physicalEngine;
