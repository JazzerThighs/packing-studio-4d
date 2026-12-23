const e=require('./engine')(require('../examples/catalog/manifest.json'));
const union=new Set(e.boards.flatMap(b=>b.rows.map(e.key)));
console.log('Single placements',e.all.length,'individually displayable',e.all.filter(g=>e.rotations.some(r=>union.has(e.key(g.map(i=>r[i]))))).length);
const freq={}, splits={}, examples={};
for(const g of e.all){let k=e.score(g).join('');freq[k]=(freq[k]||0)+1}
console.log('Scores',freq);
for(let seed=1;seed<=Number(process.argv[2]||200);seed++){
 const p=e.sample({seed}).groups;
 if(!p){splits.timeout=(splits.timeout||0)+1;continue}
 const k=e.display(p).best;
 splits[k]=(splits[k]||0)+1;
 examples[k]??=seed
}
console.log('Minimum split histogram',splits,'First seeds',examples)
