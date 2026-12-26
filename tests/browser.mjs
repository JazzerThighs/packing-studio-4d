// Headless Chrome integration check. Use a disposable profile and the same
// remote-debugging pipe transport as the Stack It Up browser tests.
import { server as createStudioServer } from '../tools/serve.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';

import { writeFile, mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const executable =
  process.env.BROWSER_PATH ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find(existsSync);
assert(executable, 'Install Chrome/Edge or set BROWSER_PATH; this test must not silently skip.');
const profile = await mkdtemp(path.join(tmpdir(), 'studio-browser-'));

const prefix = '/packing-studio-4d/';
const server = createStudioServer(prefix);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = 'http://127.0.0.1:' + server.address().port + prefix;
const browserArgs = [
  '--headless=new',
  '--disable-gpu',
  '--disable-background-networking',
  '--disable-extensions',
  '--no-first-run',
  '--no-default-browser-check',
  '--remote-debugging-pipe',
  '--user-data-dir=' + profile,
  'about:blank',
];
const browser = spawn(executable, browserArgs, {
  windowsHide: true,
  stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
});
let browserLog = '';
browser.stderr.on('data', (d) => (browserLog += d));
const pending = new Map(),
  errors = [];
let id = 0,
  sessionId,
  connectionError;
const failConnection = (error) => {
  connectionError = error;
  for (const p of pending.values()) p.reject(error);
  pending.clear();
};
browser.on('error', (error) => failConnection(Error('Browser launch failed: ' + error.message)));
browser.on('exit', (code, signal) =>
  failConnection(Error('Browser exited (' + code + ', ' + signal + '): ' + browserLog)),
);
for (const pipe of [browser.stdio[3], browser.stdio[4]])
  pipe.on('error', (error) => failConnection(Error('CDP pipe error: ' + error.message + ' ' + browserLog)));
// Chrome's debugging pipe carries UTF-8 JSON messages terminated by NUL.
let incoming = '';
browser.stdio[4].setEncoding('utf8');
browser.stdio[4].on('data', (chunk) => {
  incoming += chunk;
  let boundary;
  while ((boundary = incoming.indexOf('\0')) >= 0) {
    const raw = incoming.slice(0, boundary);
    incoming = incoming.slice(boundary + 1);
    if (!raw) continue;
    let m;
    try {
      m = JSON.parse(raw);
    } catch (error) {
      failConnection(Error('Invalid CDP reply: ' + error.message));
      return;
    }
    if (m.method === 'Fetch.requestPaused') serveAsset(m).catch((e) => errors.push(e.message));
    if (m.id) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      m.error ? p?.reject(Error(m.error.message)) : p?.resolve(m.result);
    } else if (m.method === 'Runtime.exceptionThrown' && m.sessionId === sessionId)
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  }
});
browser.stdio[4].on('end', () => failConnection(Error('Browser debugging pipe closed: ' + browserLog)));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, label) {
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    if (browser.exitCode !== null) throw Error('Browser exited: ' + browserLog);
    if (await fn()) {
      console.log('PASS: ' + label);
      return;
    }
    await delay(100);
  }
  throw Error('Timed out: ' + label);
}
function call(method, params = {}, session = sessionId) {
  return new Promise((resolve, reject) => {
    if (connectionError) {
      reject(connectionError);
      return;
    }
    const n = ++id;
    const timer = setTimeout(() => {
      pending.delete(n);
      reject(Error('CDP timeout: ' + method + ' ' + browserLog));
    }, 30000);
    pending.set(n, {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
    });
    browser.stdio[3].write(
      JSON.stringify({ id: n, method, params, ...(session ? { sessionId: session } : {}) }) + '\0',
      (error) => {
        if (error) failConnection(Error('CDP write failed: ' + error.message));
      },
    );
  });
}
async function evaluate(expression) {
  const r = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}

async function serveAsset({ params, sessionId }) {
  const { requestId, request } = params;
  const url = new URL(request.url);
  if (!url.href.startsWith(base)) throw Error(url.href);
  const res = {
    writeHead(status, headers) {
      this.status = status;
      this.headers = headers;
    },
    end(data) {
      this.body = data;
    },
  };
  await server.listeners('request')[0]({ url: url.pathname }, res);
  await call(
    'Fetch.fulfillRequest',
    {
      requestId,
      responseCode: res.status,
      responseHeaders: Object.entries(res.headers || {}).map(([name, value]) => ({ name, value })),
      body: Buffer.from(res.body).toString('base64'),
    },
    sessionId,
  );
}
const resize = async (width, height) => {
  await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await delay(150);
};
const screenshot = async (name) => {
  if (!process.env.STUDIO_SHOTS) return;
  const shot = await call('Page.captureScreenshot', { format: 'png' });
  await writeFile(path.join(process.env.STUDIO_SHOTS, name + '.png'), Buffer.from(shot.data, 'base64'));
};
// Address actual rendered pixels, so this also exercises canvas hit testing
// and browser pointer capture. Try several positions to skip turn axes.
async function dragPiece(selector, label) {
  const bounds = await evaluate(
    'document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect().toJSON()',
  );
  for (const [u, v] of [
    [0.58, 0.48],
    [0.45, 0.56],
    [0.53, 0.49],
    [0.58, 0.62],
    [0.4, 0.4],
    [0.65, 0.55],
    [0.5, 0.5],
  ]) {
    const x = Math.round(bounds.x + bounds.width * u),
      y = Math.round(bounds.y + bounds.height * v);
    await call('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: x + 35,
      y: y + 14,
      button: 'left',
      buttons: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: x + 35,
      y: y + 14,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    });
    if (await evaluate("document.getElementById('moves').textContent==='1 move'")) {
      await click('undo');
      await click('home');
      console.log('PASS: ' + label);
      return;
    }
    await click('home');
  }
  throw Error('No unit turned during ' + label);
}
const click = (id) => evaluate('document.getElementById(' + JSON.stringify(id) + ').click()');
const set = async (id, value, event = 'input') =>
  evaluate(
    `(()=>{const el=document.getElementById('${id}');el.value=${JSON.stringify(value)};el.dispatchEvent(new Event('${event}',{bubbles:true}))})()`,
  );
const check = async (expr, msg) => {
  assert.deepEqual(errors, []);
  assert(await evaluate(expr), msg);
};
const close = (id) => evaluate("document.getElementById('" + id + "').close()");
const tap = (selector) => evaluate('document.querySelector(' + JSON.stringify(selector) + ').click()');
// Check canvas pixels as well as button state. A pin must survive pointer
// leave and another cell's preview without changing the board.
const label = (name) => '.cellLabels [data-cell=' + name + ']';
async function labelPoint(name) {
  return evaluate(`(() => {
    const r = document.querySelector('${label(name)}').getBoundingClientRect();
    return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)};
  })()`);
}
async function labelsFit(selector = '.cellLabels') {
  await check(
    `(() => {
    const group=document.querySelector('${selector}');
    const board=group.getBoundingClientRect();
    const tags=[...group.querySelectorAll('button:not([hidden])')];
    return tags.length===8 && tags.every(b=>{
      const r=b.getBoundingClientRect();
      return r.top>=board.top && r.left>=board.left && r.right<=board.right && r.bottom<=board.bottom &&
        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b &&
        tags.every(other=>{
          const q=other.getBoundingClientRect();
          return other===b || r.right<=q.left || r.left>=q.right || r.bottom<=q.top || r.top>=q.bottom;
        });
    });
  })()`,
    'Eight accessible, separate cell labels',
  );
}
const press = (code, down = true, modifiers = 0) =>
  call('Input.dispatchKeyEvent', {
    type: down ? 'keyDown' : 'keyUp',
    code,
    modifiers,
    key: code === 'Space' ? ' ' : code.replace('Key', '').replace('Digit', '').toLowerCase(),
  });
async function chord(...codes) {
  for (const code of codes) await press(code);
  for (const code of codes.reverse()) await press(code, false);
}
async function keyboardTests() {
  await tap('[data-tab="turns"]');
  await set('keyboardLayout', 'auto', 'change');
  await set('blend', 0);
  const moves = () => evaluate("document.getElementById('moves').textContent");
  await press('KeyF');
  await check(
    "document.querySelector('.cellLabels .highlight')?.dataset.cell==='Right'",
    'Grip previews physical cell',
  );
  await chord('KeyI');
  await check("document.querySelector('#log').textContent.includes('Right-ZY')", '3to4++ Right x');
  await chord('KeyK');
  await press('KeyF', false);
  await wait("!document.querySelector('.cellLabels .highlight')", 'Release grip preview');
  assert.equal(await moves(), '2 moves');
  await chord('KeyE', 'KeyJ');
  await check("document.querySelector('#log').textContent.includes('Up-180')", '3to4++ physical half turn');
  await chord('KeyF', 'Space');
  await check("document.querySelector('#log').textContent.includes('Gyro-Right')", 'Space recenters the grip');
  await chord('Comma');
  assert.equal(await moves(), '5 moves');
  await click('reset');
  await set('blend', 1000);
  await chord('KeyE', 'KeyI');
  await check("document.querySelector('#log').textContent.includes('+Y')", '4D quarter turn');
  await chord('KeyD', 'ShiftLeft', 'KeyI');
  await check("document.querySelector('#log').textContent.includes('[1,2]')", 'Wide turn');
  await chord('Digit2', 'KeyC', 'KeyL');
  await check("document.querySelector('#log').textContent.includes('[2]')", 'Middle slice');
  await chord('KeyX', 'KeyO');
  assert.equal(await moves(), '4 moves');
  await press('KeyZ', true, 2);
  await press('KeyZ', false);
  assert.equal(await moves(), '3 moves');
  await press('KeyY', true, 2);
  await press('KeyY', false);
  assert.equal(await moves(), '4 moves');
  await press('KeyE');
  await evaluate("window.dispatchEvent(new Event('blur'))");
  await chord('KeyJ');
  await press('KeyE', false);
  assert.equal(await moves(), '4 moves');
  await set('keyboardLayout', 'rkt', 'change');
  await chord('KeyE');
  assert.equal(await moves(), '5 moves');
  await set('keyboardLayout', 'off', 'change');
  await chord('KeyF', 'KeyK');
  assert.equal(await moves(), '5 moves');
  await set('keyboardLayout', 'auto', 'change');
  await click('settings');
  await chord('KeyW', 'KeyI');
  await close('preferences');
  assert.equal(await moves(), '5 moves');
  await click('reset');
  await set('blend', 0);
  await tap('[data-tab="pieces"]');
  console.log('PASS: keyboard grips, physical turns, layers, RKT, shortcuts, focus and key release');
}
async function testLabels() {
  await labelsFit();
  await evaluate("window.beforeLabel = document.querySelector('.scene').toDataURL()");
  const same = "document.querySelector('.scene').toDataURL()===window.beforeLabel";
  const point = await labelPoint('Up');
  const leave = () => call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await check(
    `!(${same}) && document.querySelector('.cellLabels .highlight')?.dataset.cell==='Up'`,
    'Hover outlines the cell',
  );
  await leave();
  await check(same, 'Hover outline cleared');
  for (const type of ['mousePressed', 'mouseReleased'])
    await call('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point });
  await leave();
  await check(
    "document.querySelector('.cellLabels [aria-pressed=true]')?.dataset.cell==='Up'",
    'Click pins after leaving',
  );
  await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(await labelPoint('Inner')) });
  await check("document.querySelector('.cellLabels .highlight')?.dataset.cell==='Inner'", 'Preview over pin');
  await leave();
  await check(
    "document.querySelector('.cellLabels .highlight')?.dataset.cell==='Up'",
    'Restore pinned outline',
  );
  await tap(label('Up'));
  await check(same, 'Second click clears the cell outline');
  await tap(label('Outer'));
  await screenshot('split-cell');
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
  await check(
    same + " && document.getElementById('moves').textContent==='0 moves'",
    'Escape clears without a move',
  );
  await evaluate('delete window.beforeLabel');
  await check(
    `import('./view/outlines.mjs').then(({cellOutline})=>{
    const canvas=document.createElement('canvas'),c=canvas.getContext('2d');
    const box=x=>Array.from({length:8},(_,i)=>[x+(i&1?30:0),10+(i&2?30:0),i>>2]);
    cellOutline(c,[box(10),box(40),box(55),box(120)],'#ff8888',300,150);
    const border=x=>c.getImageData(x,25,1,1).data[3]>0;
    return [10,85,120,150].every(border) && ![40,55,70,100].some(border);
  })`,
    'Cell outline merges touching and overlapping boxes while preserving detached parts',
  );
  console.log('PASS: whole-cell outlines, hover, pin, preview and Escape');
}
// Pixel positions used by the drag and silhouette tests assume this camera.
// Exercise a known view even when the published defaults hide the +W tray.
async function referenceProjection(firstSetting = 1030) {
  await click('modelsButton');
  await tap('#appearanceTabs button:nth-child(4)');
  const reference = [10, 4.2, 79, true, 0, 0, 0, true, 40, 32];
  for (const [i, value] of reference.entries()) {
    const id = 'setting-' + (firstSetting + i);
    const toggle = typeof value === 'boolean';
    const current = await evaluate(`document.getElementById('${id}').${toggle ? 'checked' : 'valueAsNumber'}`);
    if (current === value) continue;
    if (toggle) await click(id);
    else await set(id, value);
  }
  await close('preferences');
}
async function testFrameRetention() {
  // Drive the viewport clock explicitly. The assertions must hold even if
  // the browser would normally finish a turn between two CDP requests.
  const result = await evaluate(`(async()=>{
    const {Viewport}=await import('./view/viewport.mjs');
    const {shapeExample}=await import('./core/workspace.mjs');
    const {apply}=await import('./core/moves.mjs');
    const {defaults}=await import('./ui/startup-defaults.mjs');
    const {cameras}=await import('./view/geometry.mjs');
    const root=document.getElementById('viewport').content.firstElementChild.cloneNode(true);
    root.style.cssText='position:fixed;top:0;left:0;width:620px;height:440px';
    document.body.append(root);
    const style={...defaults().explorer,modelShape:'angular',focus:'solid',intact:100,
      loose:0,outlineFragments:false,cellLabels:false,tray:true};
    const view={state:shapeExample(),style,cam:cameras(style),quality:1,blend:0,view:'model',selected:1};
    const v=new Viewport(root,()=>view,{});
    v.observer.disconnect();
    const count=()=>new Set(v.hits.map(h=>h.t.owner)).size;
    const turn=action=>{
      const old=view.state;
      view.state=apply(old,action);
      v.refresh(old,action,100);
    };
    try {
      v.refresh();
      const before=count();
      turn('Outer-ZY');
      turn('Outer-YZ');
      v.draw(0);
      v.draw(50);
      const mid=count(), image=v.main.toDataURL();
      v.draw();
      const held=image===v.main.toDataURL();
      v.draw(100);
      const landing=count();
      v.draw(116);
      const settled=count();
      for(const now of [130,180,230,246])v.draw(now);
      const back=count(), idle=!v.animation;
      view.blend=1;
      v.refresh();
      const last=v.main.toDataURL(), hits=v.hits, outer=v.outer;
      // The main canvas has a new size, but the tray has no usable layout yet.
      root.style.width='530px';
      v.tray.getBoundingClientRect=()=>({width:0,height:0});
      v.draw();
      const retained=last===v.main.toDataURL() && v.hits===hits && v.outer===outer;
      delete v.tray.getBoundingClientRect;
      v.draw();
      const replaced=last!==v.main.toDataURL() && v.hits!==hits && v.outer!==outer && !v.retry;
      return {before,mid,held,landing,settled,back,idle,retained,replaced};
    }finally{v.stop();v.observer.disconnect();root.remove()}
  })()`);
  assert.equal(result.before, 20);
  assert.equal(result.mid, result.before);
  assert(result.held && result.landing === result.before, 'A redraw must hold the moving source');
  assert(result.settled > 0 && result.settled < result.before, 'Loose opacity applies on landing');
  assert(result.idle && result.back === result.before, 'Rapid inverse turns play and settle in order');
  assert(result.retained && result.replaced, 'Main, tray and picking must advance together');
  console.log('PASS: retained puzzle frames, rapid turns and delayed tray layout');
}
async function testPiecePresentation() {
  // Sample the interior of each model with Demo off, on, and with highlighting disabled.
  await check(
    `(async()=>{
    const {paint,hitAt}=await import('./view/paint.mjs');
    const {camera}=await import('./view/geometry.mjs');
    const {defaults,copyPieceStyle}=await import('./ui/startup-defaults.mjs');
    const style={...defaults().explorer,intact:75,loose:35,separateLoose:true,markers:false,
      outline:0,modelShape:'blocks',shader:'flat',focus:'solid'};
    style.looseStyle={...copyPieceStyle(style),modelShape:'solids',solidMode:'uniform',solidColor:'#008080'};
    style.looseStyle.solids[1]='sphere';
    const canvas=document.createElement('canvas');
    canvas.getBoundingClientRect=()=>({width:500,height:300});
    const items=[{owner:0,kind:'T',j:0,pos:[-1,0,0]},{owner:1,kind:null,j:1,pos:[1,0,0]}];
    function draw(tour) {
      const hits=paint(canvas,camera(0,0),items,[],{style,selected:0,tray:true,quality:1,tour});
      const c=canvas.getContext('2d');
      if(!hits.some(hit=>hit.sphere && hit.t===items[1]) || hits.some(hit=>hit.sphere && hit.t===items[0]))return false;
      return items.every((t,i)=>{
        const [x,y]=t.screen;
        return hitAt(hits,x,y)?.t===t && Math.abs(c.getImageData(x,y,1,1).data[3]-[191,89][i])<=2;
      });
    }
    return draw(null)&&draw({phase:'playing',highlight:true})&&draw({phase:'playing',highlight:false});
  })()`,
    'Demo respects whole and loose models and opacity',
  );
  // A steep orbit with the fold slider partly open used to clip both ends of the puzzle.
  await check(
    `(async()=>{
      const {paint}=await import('./view/paint.mjs');
      const {camera,cameras,basis,spinCamera,stickerScene}=await import('./view/geometry.mjs');
      const {defaults}=await import('./ui/startup-defaults.mjs');
      const {puzzle}=await import('./core/geometry.mjs');
      const style={...defaults().explorer,modelShape:'blocks',gap:0,markers:false};
      const width=630,height=152,fraction=0.07;
      const canvas=document.createElement('canvas');
      canvas.getBoundingClientRect=()=>({width,height});
      const cam=cameras(style);
      cam.physical=spinCamera(camera(75,0),width,height,Math.PI/2);
      const pose={items:puzzle.boards[0].xyz.map(([x,y,z],j)=>({pos:[x-3.5,y,z],j,owner:j%20,kind:'T'}))};
      const {items}=stickerScene(pose,fraction,cam,style);
      const hits=paint(canvas,basis,items,[],{style,quality:1,fraction,tour:{spinning:true}});
      return hits.length>0 && hits.every(h=>h.poly.every(([x,y])=>x>=0&&y>=0&&x<=width&&y<=height));
    })()`,
    'Demo spin keeps a partly unfolded puzzle in frame',
  );
  await resize(320, 680);
  await click('modelsButton');
  await set('setting-1018', 'angular');
  if (!(await evaluate("document.getElementById('setting-1027').checked"))) await click('setting-1027');
  await set('setting-1318', 'solids');
  await set('setting-1012', 35);
  await check(
    "document.querySelector('#loose-solidChoice option') && document.querySelector('#setting-1018').value==='angular' && document.querySelector('#preferences .scroll').scrollWidth<=document.querySelector('#preferences .scroll').clientWidth+1",
    'Separate loose model controls at 320',
  );
  await click('setting-1027');
  await click('setting-1027');
  await check("document.querySelector('#setting-1318').value==='solids'", 'Reactivate saved loose style');
  await click('resetSettings');
  await close('preferences');
  const pinned = await evaluate("document.getElementById('keepView').ariaPressed==='true'");
  if (!pinned) await click('keepView');
  await tap('[data-tab="turns"]');
  await evaluate('window.scrollTo(0,document.documentElement.scrollHeight)');
  await delay(130);
  await check(
    `(()=>{
    const board=document.querySelector('.scene').getBoundingClientRect();
    const control=document.querySelector('#magnet button:enabled');
    const rect=control.getBoundingClientRect();
    return scrollY>0 && board.top>=0 && board.height>100 && board.bottom<rect.top && rect.bottom<=innerHeight
      && control.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  })()`,
    'Keep the Explorer canvas visible while scrolling to the magnets',
  );
  await tap('#magnet button:enabled');
  await check("document.getElementById('moves').textContent==='1 move'", 'Move while the Explorer is pinned');
  await click('undo');
  if (!pinned) await click('keepView');
  await tap('[data-tab="pieces"]');
  await evaluate('window.scrollTo(0,0)');
  await resize(1440, 900);
}
async function testShapeRules() {
  await set('mode', 'explorer', 'change');
  await click('graphics');
  await click('files');
  await click('shapeExample');
  await set('shapeRule', 'extrinsic', 'change');
  await click('modelsButton');
  const preserve = await evaluate(
    "import('./ui/startup-defaults.mjs').then(m=>m.defaults().explorer.preserveShape)",
  );
  assert.equal(await evaluate("document.getElementById('setting-1028').checked"), preserve);
  if (!preserve) await click('setting-1028');
  await close('preferences');
  await tap('[data-focus="solo"]');
  await check("document.getElementById('shape').textContent==='J / L'", 'Example starts at the grid elbow');
  const pixels = () => evaluate("document.querySelector('.scene').toDataURL()");
  const elbow = await pixels();
  await set('shapeRule', 'intrinsic', 'change');
  await check(
    "document.getElementById('shape').textContent==='I · Straight'",
    'Surface straightens the Inner to Outer path',
  );
  assert(elbow !== (await pixels()), 'Tengen must join all four units of the surface I');
  await click('shapeLock');
  await click('choose');
  await click('clearFilters');
  await check(
    "document.getElementById('locks').textContent.includes('I · Straight')",
    'Intrinsic lock in picker',
  );
  const iField = 'input[data-key=I][data-bound=minimum]';
  const minI = (n) =>
    evaluate(
      `{const input=document.querySelector('${iField}');input.value=${n};input.dispatchEvent(new Event('input'))}`,
    );
  await minI(5);
  await check(
    "document.getElementById('generate').disabled && document.getElementById('bagStatus').textContent.includes('centers')",
    'Intrinsic I center bound',
  );
  await minI(1);
  await set('pickerShapeRule', 'extrinsic', 'change');
  await check(
    "document.querySelector('input[data-key=I]').parentElement.hidden && !document.getElementById('locks').textContent",
    'Grid rule hides I and its lock',
  );
  await set('pickerShapeRule', 'intrinsic', 'change');
  await check(
    `document.querySelector('${iField}').value==='1' && !document.getElementById('generate').disabled`,
    'Surface range restored',
  );
  await click('apply');
  await click('pieceNext');
  await check(
    "document.getElementById('shape').textContent==='O · Square' && document.getElementById('shapeComparison').textContent.includes('J / L')",
    'Folded square at a fin',
  );
  const split = await pixels();
  await click('modelsButton');
  await check("document.getElementById('setting-1028').checked", 'Tengen fold preservation stays enabled');
  await click('setting-1028');
  await close('preferences');
  assert(split !== (await pixels()), 'Legacy physical joins remain available');
  await resize(320, 690);
  await click('choose');
  await check(
    "document.querySelector('#picker .scroll').scrollWidth<=document.querySelector('#picker .scroll').clientWidth+1",
    'Shape picker at 320',
  );
  await close('picker');
  await set('shapeRule', 'unfoldable', 'change');
  await check(
    "document.getElementById('readingChoice').hidden && document.getElementById('shape').textContent==='O · Square'",
    'The fin cannot turn an O into a J/L reading',
  );
  await tap('#owners button:nth-child(5)');
  const readings = () => evaluate("Array.from(document.getElementById('pieceForm').options, o=>o.value)");
  assert.deepEqual(await readings(), ['D', 'L', 'S']);
  const preview = () => evaluate("document.getElementById('mini').toDataURL()");
  const screw = await preview();
  await set('pieceForm', 'S', 'change');
  assert.notEqual(screw, await preview(), 'Changing the reading must rebuild the preview');
  await check(
    "document.getElementById('shape').textContent==='S / Z' && document.getElementById('axes').textContent.includes('Back + Inner')",
    'Selected zigzag displays its seam',
  );
  await click('pieceNext');
  assert.deepEqual(await readings(), ['I', 'L']);
  await set('pieceForm', 'L', 'change');
  await click('shapeLock');
  await click('choose');
  await check(
    "document.getElementById('locks').textContent.includes('J / L') && document.querySelector('input[data-key=I]').parentElement.children[1].textContent==='3'",
    'The chosen reading uses exactly one slot and can be locked',
  );
  await click('clearLocks');
  await set('space', 'physical', 'change');
  await set('preset', 'straight', 'change');
  await check(
    "document.getElementById('generate').disabled && document.getElementById('bagStatus').textContent.includes('centers')",
    'All straight pieces cannot fit one physical frame',
  );
  await set('space', '4d', 'change');
  await check(
    "!document.getElementById('generate').disabled && document.querySelector('input[data-key=I]').value==='20'",
    'Switching to 4D allows all twenty straight pieces',
  );
  await close('picker');
  await set('shapeRule', 'intrinsic', 'change');
  await tap('#owners button:nth-child(1)');
  await click('openPair');
  await check(
    "document.getElementById('shapeRule').value==='intrinsic' && document.getElementById('shape').textContent==='I · Straight'",
    'Solver receives the Explorer shape rule',
  );
  await set('shapeRule', 'unfoldable', 'change');
  await tap('#owners button:nth-child(6)');
  await check(
    "document.getElementById('pieceForm').value==='L' && document.querySelector('#pieces').scrollWidth<=document.querySelector('#pieces').clientWidth+1",
    'The solver receives the chosen reading at 320',
  );
  await resize(1440, 900);
}
const wait = (expression, label) =>
  waitFor(async () => {
    assert.deepEqual(errors, []);
    return evaluate(expression);
  }, label);
try {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await call('Target.attachToTarget', { targetId, flatten: true }));
  await call('Runtime.enable');
  await call('Page.enable');
  if (process.env.STUDIO_PIPE) await call('Fetch.enable', { patterns: [{ urlPattern: base + '*' }] });
  await resize(1440, 900);
  const page = await call('Page.navigate', { url: base });
  assert(!page.errorText, page.errorText);
  await wait(
    "document.querySelectorAll('#owners button').length===20&&document.getElementById('connected').textContent.includes('20/20')",
    'initial packing',
  );
  await delay(200);
  await screenshot('home');
  await testFrameRetention();
  await evaluate(`(()=>{
    document.getElementById('demo').click();
    document.getElementById('demoPause').click();
  })()`);
  await check(
    "document.getElementById('demoPause').textContent==='Resume'&&!document.getElementById('demoBar').hidden",
    'Pause Demo during generation',
  );
  const wasHighlighted = await evaluate("document.getElementById('demoHighlight').ariaPressed");
  await click('demoHighlight');
  assert.notEqual(await evaluate("document.getElementById('demoHighlight').ariaPressed"), wasHighlighted);
  await check(
    "document.getElementById('demoPause').textContent==='Resume'",
    'Toggle highlighting without interrupting Demo',
  );
  await click('demoHighlight');
  await evaluate(`(()=>{
    document.getElementById('demoPause').click();
    document.getElementById('demoStop').click();
  })()`);
  await delay(200);
  await check(
    "document.getElementById('demoBar').hidden && document.getElementById('undo').disabled",
    'Cancelled Demo cannot start a late turn',
  );
  const startup = await evaluate("import('./ui/startup-defaults.mjs').then(m => m.defaults())");
  assert.equal(
    await evaluate("document.querySelector('#projection').ariaPressed==='true'"),
    startup.startView === 'projection',
  );
  // Pause synchronously so these checks do not depend on the random search succeeding.
  for (const space of ['4d', 'physical']) {
    await click('choose');
    await set('space', space, 'change');
    await click('apply');
    for (const [blend, expected] of [
      [0, 'Physical moves'],
      [1000, '4D moves'],
    ]) {
      await set('blend', blend);
      const action = await evaluate(`(()=>{
        document.getElementById('demo').click();
        document.getElementById('demoPause').click();
        const text=document.getElementById('demoAction').textContent;
        document.getElementById('demoStop').click();
        return text;
      })()`);
      assert.equal(action, expected, 'Demo playback for ' + space + ' search at ' + blend);
    }
    await click('choose');
    assert.equal(
      await evaluate("document.getElementById('space').value"),
      space,
      'Demo preserved search space',
    );
    await close('picker');
  }
  await set('blend', 0);
  await testPiecePresentation();
  await referenceProjection();
  if (!startup.explorer.cellLabels) await click('cellLabels');
  await testLabels();
  await keyboardTests();
  await dragPiece('.viewport:first-child .scene', 'physical drag');
  await check(
    "document.querySelector('.scene').width>300&&document.querySelector('.scene').getContext('2d').getImageData(0,0,800,450).data.some(n=>n>0)",
    'Empty canvas',
  );
  await resize(1280, 720);
  await screenshot('compact');
  await click('projection');
  await wait("document.querySelector('#projection').ariaPressed==='true'", '4D projection');
  await screenshot('projected');
  await labelsFit();
  await evaluate("window.beforeTray=document.querySelector('.tray canvas').toDataURL()");
  await tap(label('Outer'));
  await check(
    "document.querySelector('.tray canvas').toDataURL()!==window.beforeTray",
    'Outer label outlines +W tray',
  );
  await tap(label('Outer'));
  await evaluate('delete window.beforeTray');
  await click('cellLabels');
  await check(
    "!document.querySelector('.cellLabels') && document.getElementById('cellLabels').ariaPressed==='false'",
    'Disable Explorer labels',
  );
  await dragPiece('.viewport:first-child .scene', 'projected drag');
  await dragPiece('.viewport:first-child .tray canvas', 'outer tray drag');
  await check("!document.querySelector('.tray').hidden", 'missing +W cell');
  await tap('[data-tab="view"]');
  const changedDistance = startup.target.distance === 12 ? 13 : 12;
  await check("!document.getElementById('quick-1023').checked", 'View mirrors toolbar toggle');
  await click('quick-1023');
  await set('quick-1030', changedDistance);
  await set('quick-1034', 15);
  await screenshot('view');
  await click('layers');
  await check(
    "!document.querySelector('.cellLabels') && document.getElementById('labelControls').hidden",
    'No labels in layers',
  );
  await check(
    "document.querySelectorAll('.viewport:first-child .layers button').length===80",
    '4D layers must show 80 units',
  );
  await click('fold');
  await check(
    "document.querySelectorAll('.viewport:first-child .layers button').length===80",
    'physical layers must show 80 units',
  );
  await click('settings');
  await click('setting-104');
  await set('setting-107', 25);
  await close('preferences');
  await click('projection');
  await tap('[data-tab="turns"]');
  await tap('#projectedTurns button');
  await screenshot('turn');
  await check("document.getElementById('moves').textContent==='1 move'", 'projected turn');
  await click('undo');
  await click('redo');
  await click('physical');
  await tap('#physicalTurns button');
  await wait(
    "document.getElementById('moves').textContent==='2 moves'",
    'physical + projected turns, undo and redo',
  );
  await tap('[data-tab="pieces"]');
  await click('explode');
  await delay(100);
  await screenshot('explode');
  await check(
    "document.querySelectorAll('.viewport:first-child .gallery canvas').length===20",
    'all pieces in Explode',
  );
  await click('shapeLock');
  await click('shapeLock');
  await click('explode');
  await click('pieceNext');
  await tap('[data-focus="ghost"]');
  await click('cellLabels');
  await delay(260);
  const priorName = await evaluate("document.getElementById('name').textContent");
  await call('Page.reload', { ignoreCache: true });
  await wait(
    "document.getElementById('busy')?.hidden && document.querySelector('#prev')?.title==='Resume previous session' && document.querySelector('#moves')?.textContent==='0 moves'",
    'fresh generation on reopening',
  );
  await check("document.querySelector('#name').textContent.startsWith('Physical #')", 'boot seed is displayed');
  await click('prev');
  assert.equal(await evaluate("document.getElementById('name').textContent"), priorName);
  await wait(
    "document.querySelector('#selected')?.textContent==='Piece 03'&&document.getElementById('moves').textContent==='2 moves'",
    'reload position and selection',
  );
  await click('undo');
  await check("document.getElementById('moves').textContent==='1 move'", 'undo after reload');
  await click('reset');
  await click('settings');
  await set('profile', 'explorer', 'change');
  await screenshot('settings');
  await check("document.getElementById('setting-1003').value==='ghost'", 'reload selection preference');
  await check(
    "!document.getElementById('setting-1023').checked && !document.querySelector('.cellLabels')",
    'Reload saved cell label preference',
  );
  await tap('#appearanceTabs button:nth-child(4)');
  await check(
    `document.getElementById('setting-1030').valueAsNumber===${changedDistance}`,
    'reload projection preference',
  );
  await set('profile', 'target', 'change');
  await check(
    `document.getElementById('setting-2030')===null&&document.getElementById('setting-3030').valueAsNumber===${startup.target.distance}`,
    'independent profiles',
  );
  await close('preferences');
  await click('pin');
  await click('choose');
  await set('space', '4d');
  for (const [min, blocked] of [
    [20, true],
    [16, false],
  ]) {
    await evaluate(
      `{const input=document.querySelector('input[data-key=O][data-bound=minimum]');input.value=${min};input.dispatchEvent(new Event('input'));}`,
    );
    await check(
      `document.getElementById('generate').disabled===${blocked} && document.getElementById('busy').hidden && document.getElementById('bagStatus').dataset.status==='${blocked ? 'provably_impossible' : 'not_proven_impossible'}'`,
      'Shape range preflight at ' + min + ' O',
    );
  }
  await set('preset', 'planar', 'change');
  await screenshot('picker');
  await click('generate');
  await wait(
    "document.getElementById('busy').hidden&&document.getElementById('name').textContent.startsWith('4D #')",
    'worker generated a filtered packing',
  );
  await click('choose');
  await check(
    "document.querySelector('input[data-key=planar]').parentElement.children[1].textContent==='20'",
    'all 20 pieces should be planar',
  );
  await click('clearFilters');
  await click('apply');
  await click('prev');
  await click('next');
  await click('prev');
  // Returning to the previous session includes its two turns. Restore the
  // intact packing before swapping, which creates a new reset position.
  await click('reset');
  await click('swap');
  await click('swap');
  await set('mode', 'solver', 'change');
  await delay(150);
  if (!startup.target.cellLabels) await click('targetLabels');
  if (!startup.start.cellLabels) await click('cellLabels');
  await set('blend', 0);
  await labelsFit('.viewport:first-child .cellLabels');
  await labelsFit('.viewport:last-child .cellLabels');
  await tap('.viewport:first-child ' + label('Up'));
  await evaluate("window.beforeStart = document.querySelector('.scene').toDataURL()");
  await tap('.viewport:last-child ' + label('Right'));
  await check(
    "document.querySelector('.scene').toDataURL()===window.beforeStart && document.querySelector('.viewport:last-child .highlight')?.dataset.cell==='Right' && document.getElementById('aTab').ariaPressed==='true'",
    'Pin on Target B leaves Start A active and untouched',
  );
  await evaluate('delete window.beforeStart');
  await click('targetLabels');
  await check(
    "!document.querySelector('.viewport:last-child .cellLabels') && document.querySelector('.viewport:first-child .highlight')?.dataset.cell==='Up'",
    'Disable only Target B labels',
  );
  await click('targetLabels');
  await check(
    "!document.querySelector('.viewport:last-child .cellLabels .highlight')",
    'Hiding B labels clears its pin',
  );
  await click('cellLabels');
  await check(
    "!document.querySelector('.viewport:first-child .cellLabels') && document.querySelector('.viewport:last-child .cellLabels')",
    'Disable only Start A labels',
  );
  await click('cellLabels');
  await click('bTab');
  await referenceProjection(3030);
  await set('blend', 1000);
  await resize(320, 820);
  await labelsFit();
  await check(
    "document.querySelector('.viewport:last-child .cellLabels button')?.offsetWidth>0",
    'Mobile target labels',
  );
  const touchPoint = await labelPoint('Inner');
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint] });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await wait(
    "document.querySelector('.cellLabels [aria-pressed=true]')?.dataset.cell==='Inner'",
    'tap pins Target B cell',
  );
  await tap(label('Inner'));
  await click('aTab');
  await check(
    "document.getElementById('cellLabels').offsetWidth>0 && !document.getElementById('targetLabels').offsetWidth",
    'Only A toggle on mobile Start A',
  );
  await labelsFit();
  await click('cellLabels');
  await check("!document.querySelector('.viewport:first-child .cellLabels')", 'Disable mobile A labels');
  await click('cellLabels');
  await resize(1280, 720);
  await set('blend', 0);
  await screenshot('solver');
  await click('solve');
  await wait(
    "document.getElementById('seek').max>0&&+document.getElementById('seek').value>0",
    'solver started',
  );
  await click('solve');
  await click('stepNext');
  await click('stepBack');
  const length = await evaluate("Number(document.getElementById('seek').max)");
  await set('seek', length);
  await wait("document.getElementById('match').textContent==='Solved'", 'verified demonstration to B');
  await click('scramble');
  await click('solve');
  await wait("document.getElementById('match').textContent==='Solved'", '20-turn scramble replay');
  await click('pair');
  await wait(
    "document.getElementById('busy').hidden&&document.getElementById('name').textContent.startsWith('Physical #')&&document.getElementById('match').textContent==='Same family'",
    'compatible random pair',
  );
  await click('solve');
  await delay(160);
  await click('solve');
  await set('blend', 1000);
  await resize(945, 670);
  await labelsFit('.viewport:last-child .cellLabels');
  await set('blend', 0);
  for (const width of [900, 680, 600, 480, 375, 320]) {
    await resize(width, 820);
    if (width === 375) await screenshot('mobile-solver');
    const layout = await evaluate(
      `(()=>{const root=document.documentElement,main=document.querySelector('.work'),board=document.querySelector('.viewport:not(.inactive) .scene');return [root.scrollWidth-root.clientWidth,main.scrollWidth-main.clientWidth,board.clientHeight]})()`,
    );
    assert(layout[0] <= 1 && layout[1] <= 1 && layout[2] >= 95, 'Solver layout at ' + width + ' ' + layout);
  }
  await set('mode', 'explorer', 'change');
  await click('projection');
  await delay(200);
  await screenshot('phone320');
  await click('settings');
  await screenshot('settings320');
  await close('preferences');
  await resize(375, 820);
  await delay(100);
  await screenshot('mobile');
  await click('choose');
  await delay(100);
  await screenshot('mobile-picker');
  await close('picker');
  await click('physical');
  await click('openPair');
  await wait(
    "document.querySelector('#mode').value==='solver'&&document.getElementById('match').textContent==='Solved'",
    'current packing plus pin opens in solver',
  );
  await set('mode', 'explorer', 'change');
  await tap('[data-tab="pieces"]');
  await click('graphics');
  await referenceProjection();
  await click('reset');
  await click('physical');
  await click('paletteButton');
  await resize(320, 820);
  await screenshot('palette320');
  const noOverflow =
    "Array.from(document.querySelectorAll('#preferences,#preferences .scroll,#controls')).every(x=>x.scrollWidth<=x.clientWidth+1)";
  await check(noOverflow, 'Palette horizontal scroll at 320');
  await tap('#appearanceTabs button:nth-child(3)');
  await check(noOverflow, 'Outlines horizontal scroll at 320');
  await tap('#appearanceTabs button:nth-child(1)');
  await set('setting-1018', 'angular');
  await check(noOverflow, 'Models horizontal scroll at 320');
  await screenshot('models320');
  await set('setting-1018', 'solids');
  await check(noOverflow, 'Balls & Solids horizontal scroll at 320');
  await set('setting-1018', 'blocks');
  await tap('#appearanceTabs button:nth-child(2)');
  await resize(1440, 900);
  await screenshot('palette');
  await check("document.querySelectorAll('.paletteGrid button').length===20", 'twenty editable swatches');
  await set('colorWell', '#4499dd', 'change');
  await click('keepColor');
  await click('contrastPalette');
  await check(
    "document.querySelector('#colorWell').value==='#4499dd'&&document.querySelector('#setting-1001').value==='custom'",
    'kept piece color',
  );
  await screenshot('contrast');
  await set('setting-1060', 35);
  await click('evenPalette');
  await check("document.querySelector('#colorWell').value==='#4499dd'", 'kept color through hue change');
  await click('undoPalette');
  await set('setting-1060', 158);
  await click('undoPalette');
  await click('undoPalette');
  await click('keepColor');
  await click('contrastPalette');
  await close('preferences');
  await click('modelsButton');
  await set('setting-1018', 'solids');
  await check(
    "document.querySelectorAll('.solidGrid button').length===20 && document.querySelectorAll('#solidChoice option').length===32",
    'All solid choices',
  );
  await set('solidChoice', 'sphere', 'change');
  await click('solidAll');
  await click('setting-1089');
  await check("document.getElementById('solidChoice').value==='sphere'", 'Repeated model assignment');
  await click('solidReset');
  await check("document.getElementById('solidChoice').value==='rhombic-triacontahedron'", 'Solid defaults');
  await set('setting-1018', 'angular');
  await click('setting-1021');
  await check("document.querySelector('#setting-1022').disabled", 'ring opening dependency');
  await click('setting-1021');
  await set('setting-1022', 23);
  await screenshot('angular-settings');
  await close('preferences');
  await screenshot('angular');
  // Render a detached preview with no outlines, markers or shadows that
  // might hide missing faces. Picking and drawn coverage must agree.
  const coverage = await evaluate(`(async()=>{
    const {paint,hitAt}=await import('./view/paint.mjs');
    const {camera}=await import('./view/geometry.mjs');
    const {defaults}=await import('./ui/startup-defaults.mjs');
    const style={...defaults().explorer, modelShape:'angular', markers:false,outline:0};
    const canvas=document.createElement('canvas');
    canvas.getBoundingClientRect=()=>({width:640,height:480});
    function draw(points,yaw) {
      const items=points.map((pos,j)=>({owner:0,kind:'O',j,pos}));
      const hits=paint(canvas,camera(yaw,0),items,[],{style,selected:-1,mini:true,quality:1});
      const alpha=(x,y)=>canvas.getContext('2d').getImageData(x,y,1,1).data[3];
      const covered=items.every(t=>{
        const [x,y]=t.screen;
        return alpha(x,y)===255 && hitAt(hits,x,y)?.t===t;
      });
      return {covered,center:alpha(320,240)};
    }
    const ring=draw([[-.5,-.5,0],[-.5,.5,0],[.5,-.5,0],[.5,.5,0]],180);
    const split=draw([[-3.5,0,.5],[-2.5,0,.5],[-1.5,0,.5],[3.5,0,-.5]],0);
    return {ring,split};
  })()`);
  assert(coverage.ring.covered && coverage.ring.center === 0, 'Tengen ring must be solid around its opening');
  assert(coverage.split.covered, 'Tengen cubie at the far end of a split piece must be visible and selectable');
  console.log('PASS: Tengen surface coverage and picking on split and intact pieces');
  await check(
    `(async()=>{
    const {paint,hitAt}=await import('./view/paint.mjs');
    const {camera}=await import('./view/geometry.mjs');
    const {defaults}=await import('./ui/startup-defaults.mjs');
    const canvas=document.createElement('canvas');
    canvas.getBoundingClientRect=()=>({width:500,height:300});
    for(const modelShape of ['angular','blocks'])for(const shader of ['flat','glass']){
      const style={...defaults().explorer, modelShape,shader,intact:50,markers:false,outline:0};
      const items=[-.5,.5].map((x,j)=>({owner:0,kind:'L',j,pos:[x,0,0]}));
      const hits=paint(canvas,camera(0,0),items,[],{style,selected:-1,tray:true,quality:1});
      const alpha=x=>canvas.getContext('2d').getImageData(x,150,1,1).data[3];
      if(alpha(240)<95||alpha(240)>130||!items.every(t=>hitAt(hits,...t.screen)?.t===t))return false;
      for(let x=247;x<=253;x++)if(Math.abs(alpha(x)-alpha(240))>2)return false;
    }
    return true;
  })()`,
    'Each transparent join has one alpha layer and two pickable units',
  );
  await dragPiece('.viewport:first-child .scene', 'Tengen physical drag');
  await click('projection');
  await screenshot('angular4');
  await dragPiece('.viewport:first-child .scene', 'Tengen projected drag');
  await click('physical');
  await click('outlinesButton');
  await click('setting-1040');
  await click('setting-1041');
  await set('setting-1042', 2.5);
  await set('setting-1043', '#ff0099');
  await set('setting-1044', 100);
  const inkPixels = () =>
    evaluate(`(()=>{
    const c=document.querySelector('.scene');
    const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);
    let count=0;
    for(let i=0;i<data.length;i+=4){
      if(data[i]>=250&&data[i+1]<=5&&Math.abs(data[i+2]-153)<6&&data[i+3]>245)count++;
    }
    return count;
  })()`);
  await check("document.getElementById('setting-1049').disabled", 'merge across requires merge within');
  await screenshot('outlines');
  await close('preferences');
  await screenshot('angularEdges');
  await check(
    "document.getElementById('connected').textContent==='20/20 connected'",
    'All pieces intact for outline comparison',
  );
  const separate = await inkPixels();
  await click('outlinesButton');
  await click('setting-1047');
  const whole = await inkPixels();
  assert(whole > 0 && whole < separate, 'whole pieces must lose their interior unit outlines');
  await click('setting-1047');
  await click('setting-1048');
  assert.equal(await inkPixels(), whole, 'all intact pieces should merge in the same way');
  await click('setting-1049');
  await close('preferences');
  await screenshot('angularMerged');
  const merged = await inkPixels();
  assert(merged > 0 && merged < whole, 'across-set merging must preserve the perimeter');
  await click('modelsButton');
  await set('setting-1011', 0);
  await close('preferences');
  await screenshot('outlineOnly');
  assert((await inkPixels()) > 100, 'zero model opacity still shows outlines');
  await click('projection');
  await click('outlinesButton');
  await tap('#appearanceTabs button:nth-child(4)');
  await set('setting-1031', 2.5);
  await set('setting-1032', 100);
  const cellPerimeters = await inkPixels();
  await tap('#appearanceTabs button:nth-child(3)');
  await click('setting-1050');
  const acrossCells = await inkPixels();
  assert(acrossCells > 0 && acrossCells < cellPerimeters, 'overlapping projected cell outlines must merge');
  await click('setting-1048');
  await check(
    "!document.getElementById('setting-1049').checked&&document.getElementById('setting-1049').disabled",
    'across-set reset',
  );
  await close('preferences');
  await delay(250);
  await call('Page.reload', { ignoreCache: true });
  await wait(
    "document.querySelectorAll('#owners button').length===20 && document.getElementById('busy').hidden && document.querySelector('#prev')?.title==='Resume previous session'",
    'reload new appearance profiles',
  );
  await click('modelsButton');
  await check(
    "document.getElementById('setting-1018').value==='angular'&&document.getElementById('setting-1022').value==='23'",
    'Tengen settings saved',
  );
  await tap('#appearanceTabs button:nth-child(2)');
  await check("document.getElementById('setting-1001').value==='custom'", 'custom palette saved');
  const paletteValues =
    "Array.from(document.querySelectorAll('.paletteGrid button'),el=>el.style.getPropertyValue('--swatch'))";
  const explorerPalette = await evaluate(paletteValues);
  await tap('#appearanceTabs button:nth-child(3)');
  await check(
    "document.getElementById('setting-1040').checked&&document.getElementById('setting-1043').value==='#ff0099'",
    'outline settings saved',
  );
  await set('profile', 'target', 'change');
  await check("!document.getElementById('setting-3040').checked", 'B unaffected by Explorer settings');
  await tap('#appearanceTabs button:nth-child(2)');
  await tap('.paletteSources button[data-source=explorer]');
  await check("document.getElementById('setting-3001').value==='custom'", 'B received a custom palette');
  assert.deepEqual(await evaluate(paletteValues), explorerPalette, 'copy all twenty Explorer swatches to B');
  await click('undoPalette');
  await check("document.getElementById('setting-3001').value==='studio'", 'restore B palette after copy');
  await close('preferences');
  await click('graphics');
  await referenceProjection();
  await click('physical');
  await click('modelsButton');
  await set('setting-1018', 'gameboy');
  await close('preferences');
  // Require at least two screws in a genuinely random packing.
  await click('choose');
  await click('clearFilters');
  await evaluate("document.querySelector('input[data-key=D][data-bound=minimum]').value='2'");
  await click('generate');
  await wait(
    "document.getElementById('busy').hidden && document.getElementById('connected').textContent.includes('20/20')",
    'physical packing for screw motifs',
  );
  await set('blend', 0);
  await screenshot('gameboy');
  await dragPiece('.viewport:first-child .scene', 'Gameboy physical drag');
  await click('explode');
  await delay(100);
  await screenshot('gameboyExplode');
  const screws = await evaluate(
    "Array.from(document.querySelectorAll('.viewport:first-child .gallery button span'),node=>node.textContent).filter(name=>name.includes('screw'))",
  );
  assert(
    screws.length >= 2 && screws.every((s, i) => s.endsWith(i % 2 ? 'Right screw' : 'Left screw')),
    'alternating screw motifs in Explode',
  );
  await click('explode');
  await click('projection');
  await screenshot('gameboy4');
  await dragPiece('.viewport:first-child .scene', 'Gameboy projected drag');
  await set('mode', 'solver', 'change');
  await click('modelsButton');
  await set('profile', 'start', 'change');
  await set('setting-2018', 'angular');
  await tap('#appearanceTabs button:nth-child(3)');
  await click('setting-2040');
  await click('setting-2046');
  await click('setting-2047');
  await set('profile', 'target', 'change');
  await tap('#appearanceTabs button:nth-child(1)');
  await set('setting-3018', 'gameboy');
  await close('preferences');
  await click('physical');
  await screenshot('mixedSolver');
  await set('blend', 500);
  await click('projection');
  await screenshot('mixedProjection');
  await check(
    "Array.from(document.querySelectorAll('.scene')).every(c=>c.width>100&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x>0))",
    'mixed solver models',
  );
  console.log('PASS: OKLab editor, outlines and merging, Tengen and Gameboy in both solver profiles');
  // Keyboard turns always affect A, including when inspecting Target B.
  await set('blend', 1000);
  if (await evaluate("document.getElementById('cellLabels').ariaPressed==='true'")) await click('cellLabels');
  if (await evaluate("document.getElementById('targetLabels').ariaPressed==='false'"))
    await click('targetLabels');
  await click('bTab');
  const savedBoards = () => evaluate("JSON.parse(localStorage.getItem('packing-studio-4d.v1')).solver.boards");
  await delay(250);
  const beforeKeys = await savedBoards();
  await chord('KeyW', 'KeyJ');
  await delay(250);
  const afterKeys = await savedBoards();
  assert.equal(afterKeys[0].moves, beforeKeys[0].moves + 1);
  assert.notDeepEqual(afterKeys[0].current.groups, beforeKeys[0].current.groups);
  assert.deepEqual(afterKeys[1], beforeKeys[1]);
  await call('Page.reload', { ignoreCache: true });
  const newPairReady =
    "document.getElementById('busy')?.hidden && document.querySelector('#prev')?.title==='Resume previous session' && document.querySelector('#moves')?.textContent==='0 moves' && document.querySelector('#match')?.textContent==='Same family'";
  await wait(newPairReady, 'fresh compatible solver pair on launch');
  await check(
    "!document.querySelector('.viewport:first-child .cellLabels') && document.querySelector('.viewport:last-child .cellLabels')",
    'Solver label preferences saved independently',
  );
  await click('files');
  await tap('#recent button:nth-child(2)');
  await delay(250);
  assert.deepEqual(await savedBoards(), afterKeys, 'Recovery of both previous endpoints and their histories');
  await click('undo');
  await delay(250);
  assert.deepEqual((await savedBoards())[0].current, beforeKeys[0].current);
  // No piece is simultaneously a square and spatial. Save a valid range
  // combination with no possible solutions to exercise startup recovery.
  await click('choose');
  await click('clearFilters');
  await evaluate(
    "for (const k of ['O','spatial']) document.querySelector('input[data-key='+k+'][data-bound=minimum]').value='20'",
  );
  await click('apply');
  await delay(250);
  await call('Page.reload', { ignoreCache: true });
  await wait(
    newPairReady + " && document.querySelector('#toast').textContent.includes('kept your filters')",
    'fresh fallback for impossible saved filters',
  );
  await click('choose');
  await check(
    "document.querySelector('input[data-key=spatial][data-bound=minimum]').value==='20'",
    'Filter retained after fallback',
  );
  await close('picker');
  await testShapeRules();
  assert.deepEqual(errors, []);
  console.log('PASS: controls, persistent settings, worker, history and responsive boards');
} finally {
  try {
    await call('Browser.close');
  } catch {}
  if (browser.exitCode === null) await Promise.race([new Promise((r) => browser.once('exit', r)), delay(1200)]);
  if (browser.exitCode === null) browser.kill();
  server.close();
  assert.equal(path.dirname(profile), path.resolve(tmpdir()));
  assert(path.basename(profile).startsWith('studio-browser-'));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
