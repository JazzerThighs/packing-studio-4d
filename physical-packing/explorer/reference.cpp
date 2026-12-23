// Extract position permutations from the original simulator. No OpenGL needed.
#include "puzzle.h"
#include <iostream>
#include <algorithm>
#include <sstream>
class PuzzleController {
public:
 static std::string state(const Puzzle& p){
   std::ostringstream os;
   os<<(p.outerSlicePos==1?"op":"on")<<"_m"<<p.middleSlicePos
     <<(p.middleSliceDir==UP?"_up":"_front");
   return os.str();
 }
 static std::map<std::string,int> slots(const Puzzle& p) {
   std::map<std::string,int> out;
   auto add=[&](std::string name,Piece t){
     int mask=0;
     for(auto c:{t.a,t.b,t.c,t.d})if(c!=UNUSED)mask|=1<<c;
     out[name]=mask;
   };
   auto idx=[](int i){return "["+std::to_string(i)+"]";};
   for(int i=0;i<3;i++){
     add("front"+idx(i),p.frontCell[i]);add("back"+idx(i),p.backCell[i]);
     for(int j=0;j<3;j++){
       add("inner"+idx(i)+idx(j),p.innerSlice[i][j]);add("outer"+idx(i)+idx(j),p.outerSlice[i][j]);
       for(int k=0;k<3;k++){
         add("left"+idx(i)+idx(j)+idx(k),p.leftCell[i][j][k]);
         add("right"+idx(i)+idx(j)+idx(k),p.rightCell[i][j][k]);
       }
     }
   }
   add("top",p.topCell);add("bottom",p.bottomCell);
   return out;
 }
 static void run(){
   std::map<int,std::string> original;
   for(auto [s,m]:slots(Puzzle()))original.emplace(m,s);
   if(original.size()!=80)throw std::runtime_error("invalid reset");
   for(int side:{1,-1})for(int pos=-2;pos<=2;pos++)for(auto dir:{FRONT,UP}){
     if(side*pos < -1)continue;
     Puzzle p;p.outerSlicePos=side;p.middleSlicePos=pos;p.middleSliceDir=dir;
     auto emit=[&](std::string name,const Puzzle& q){
       std::cout<<state(p)<<" "<<name<<" "<<state(q);
       for(auto [s,m]:slots(q))std::cout<<" "<<original.at(m)<<"="<<s;
       std::cout<<"\n";
     };
     std::string cells[]={"Inner","Outer","Right","Left","Up","Down","Front","Back"};
     std::string planes[]={"ZY","YZ","XZ","ZX","YX","XY"};
     for(int i=0;i<8;i++){
       auto c=CellLocation(i);
       if(i>=2){auto q=p;q.gyroCell(c);emit("Gyro-"+cells[i],q);}
       for(int j=0;j<6;j++){
         auto d=RotateDirection(j);
         if(!p.canRotateCell(c,d))continue;
         auto q=p;q.rotateCell(c,d);
         emit(cells[i]+"-"+(i>=4?"180":planes[j]),q);
         if(i>=4)break;
       }
     }
     for(int j=0;j<6;j++)if(p.canRotatePuzzle(RotateDirection(j))){
       auto q=p;q.rotatePuzzle(RotateDirection(j));emit("Roll-"+planes[j],q);
     }
     for(int i=-1;i<=1;i++)if(p.canGyroMiddle(i)){
       auto q=p;q.gyroMiddleSlice(i);emit(i==0?"Flip":i<0?"SlideLeft":"SlideRight",q);
     }
     auto q=p;q.gyroOuterSlice();emit("Transfer",q);
   }
 }
};
int main(){PuzzleController::run();}
