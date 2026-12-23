// node explorer/generate.js 42 4d [pin.json] > result.json
const fs=require('node:fs');
const e=require('./engine')(require('../examples/catalog/manifest.json'));
const [raw='1',mode='4d',pin]=process.argv.slice(2);
if(!['4d','physical'].includes(mode)||!/^\d+$/.test(raw))throw Error('Use an unsigned seed, 4d or physical, and optionally a saved JSON file.');
const seed=Number(raw)>>>0,base=pin?e.read(JSON.parse(fs.readFileSync(pin,'utf8').replace(/^\uFEFF/,''))):null;
const {groups,nodes,board}=e.sample({seed,mode,base});
if(!groups){console.error('Attempt ended after '+nodes+' nodes. Try a different seed.');process.exit(1)}
const d=e.display(groups);
console.log(JSON.stringify({format:'fold-1',seed,mode,nodes,scaffold:e.boards[board]?.name,groups,pin:base,coordinates:e.pts,scores:groups.map(e.score),minimumSplit:d.best,intactViews:d.fits,bestView:d.views[0]},null,2))
