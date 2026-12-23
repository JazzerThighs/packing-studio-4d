"""Compile reference once. Ship the resulting small permutation table."""
import tempfile,subprocess,json,os
from pathlib import Path
here=Path(__file__).resolve().parent
up=here.parent/'upstream'
boards=json.loads((here.parent/'examples/catalog/manifest.json').read_text())['raw_configurations']
names=[b['id'] for b in boards]
slots=boards[0]['slots']
with tempfile.TemporaryDirectory() as tmp:
 exe=Path(tmp)/'extract.exe'
 subprocess.run([os.getenv('CXX','g++'),'-std=c++17','-I',up,here/'reference.cpp',up/'puzzle.cpp','-o',exe],check=True)
 lines=subprocess.check_output([exe],text=True).splitlines()
refs={'maps':{},'states':[{} for _ in names]}
for line in lines:
 start,action,end,*pairs=line.split()
 mapping=dict(p.split('=') for p in pairs)
 perm=[slots.index(mapping[s]) for s in slots]
 assert sorted(perm)==list(range(80))
 assert refs['maps'].setdefault(action,perm)==perm
 refs['states'][names.index(start)][action]=names.index(end)
print(len(refs['maps']),len(lines))
(here/'reference.json').write_text(json.dumps(refs,separators=(',',':')))
