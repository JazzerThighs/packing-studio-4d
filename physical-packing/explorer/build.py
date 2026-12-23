from pathlib import Path
import json
here=Path(__file__).resolve().parent
def read(f):
    return (here/f).read_text(encoding='utf-8')
manifest=json.loads(read('../examples/catalog/manifest.json'))
data={'raw_configurations':[{k:b[k] for k in ('id','cells','slots')} for b in manifest['raw_configurations']]}
import html
page=read('page.html').replace('</main>', '<details><summary>Credits and Apache 2.0 license · 3to4++ by Ray Chen</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+html.escape(read('../NOTICE')+'\n'+read('../LICENSE'))+'</pre></details></main>')
for name,f in [('ENGINE','engine.js'),('STYLE','style.css'),('STAGE','stage.html'),('PHYSICAL','physical.js'),('SCENE','scene.js'),('HYPER','hyper.js'),('CONTROLLER','controller.js'),('REFERENCE','reference.json')]:
    page=page.replace('/*'+name+'*/',read(f))
page=page.replace('/*MANIFEST*/',json.dumps(data))
(here.parent/'PackingStudio4D.html').write_text(page,encoding='utf-8')
