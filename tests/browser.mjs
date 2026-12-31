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
    const travel = Math.round(Math.min(bounds.width, bounds.height) * (selector.includes('tray') ? 0.33 : 0.22));
    for (const dx of [10, travel]) await call('Input.dispatchMouseEvent', {
      type: 'mouseMoved', x: x + dx, y: y + Math.round(dx * 0.4), button: 'left', buttons: 1,
    });
    await call('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: x + travel,
      y: y + Math.round(travel * 0.4),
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
async function showSetting(id) {
  if (!(await evaluate("document.getElementById('preferences').open"))) await click('settings');
  await set('find', '#' + id);
  await tap('#controls [data-hit="' + id + '"]');
}
async function editSetting(id, value) {
  await showSetting(id);
  if (value === undefined) await click('setting-' + id);
  else await set('setting-' + id, value);
  await tap('#preferences [data-close]');
}
async function settingsPage(route) {
  if (!(await evaluate("document.getElementById('preferences').open"))) await click('settings');
  await evaluate("document.querySelector('#settingsPath [data-route=\"\"]')?.click()");
  let path = '';
  for (const part of route.split('/')) {
    path = path ? path + '/' + part : part;
    await tap('#controls button[data-route="' + path + '"]');
  }
}
async function resetAppearance(profile = '') {
  await settingsPage('appearance/packing' + (profile ? '/' + profile : ''));
  const selector = profile ? '#resetSettings' : '#resetAll';
  await evaluate(`(() => {
    const ask = window.confirm;
    let prompt;
    window.confirm = (text) => { prompt = text; return true; };
    try { document.querySelector('${selector}').click(); } finally { window.confirm = ask; }
    if (!prompt?.includes('${profile ? 'Explorer appearance' : 'Explorer & Solver graphics'}')) throw Error(prompt);
  })()`);
  await tap('#preferences [data-close]');
}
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
  // Switching mobile tabs can resize the board again after its first
  // paint. Wait for ResizeObserver to publish all eight hit targets.
  await wait(
    `(() => {
    const group=document.querySelector('${selector}');
    const board=group.getBoundingClientRect();
    const tags=[...group.querySelectorAll('button:not([hidden])')];
    const badge=group.parentElement.querySelector('#cubeSelection:not([hidden])');
    const targets=badge ? [...tags,badge] : tags;
    return tags.length===8 && targets.every(b=>{
      const r=b.getBoundingClientRect();
      return r.top>=board.top && r.left>=board.left && r.right<=board.right && r.bottom<=board.bottom &&
        document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===b &&
        targets.every(other=>{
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
    key: code === 'Space' ? ' ' : code === 'Escape' ? code : code.replace('Key', '').replace('Digit', '').toLowerCase(),
  });
async function chord(...codes) {
  for (const code of codes) await press(code);
  for (const code of codes.reverse()) await press(code, false);
}
async function keyboardTests() {
  await tap('[data-tab="turns"]');
  await editSetting(115, 'auto');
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
  await editSetting(115, 'rkt');
  await chord('KeyE');
  assert.equal(await moves(), '5 moves');
  await editSetting(115, 'off');
  await chord('KeyF', 'KeyK');
  assert.equal(await moves(), '5 moves');
  await editSetting(115, 'auto');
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
  await showSetting(firstSetting);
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
async function testDemoModes() {
  // Pause synchronously so random search results cannot affect these checks.
  async function playback(blend, moves, targets) {
    await set('blend', blend);
    const actual = await evaluate(`(()=>{
      document.getElementById('demo').click();
      document.getElementById('demoPause').click();
      const labels=[document.getElementById('demoAction').textContent,document.getElementById('demoProgress').title];
      document.getElementById('demoStop').click();
      return labels;
    })()`);
    assert.deepEqual(actual, [moves, targets === 'physical' ? 'Physical fit required' : 'All 4D connections allowed']);
  }
  for (const space of ['4d', 'physical']) {
    await click('choose');
    await set('space', space, 'change');
    await click('apply');
    await playback(0, 'Unrestricted cell turns', space);
    await playback(1000, '4D moves', space);
    const override = space === 'physical' ? '4d' : 'physical';
    await editSetting(125, override);
    await playback(0, 'Unrestricted cell turns', override);
    await editSetting(124, 'canonical');
    await playback(0, 'Canonical 3to4++', override);
    await playback(1000, '4D moves', override);
    await editSetting(124, 'unrestricted');
    await editSetting(125, 'search');
    await click('choose');
    assert.equal(await evaluate("document.getElementById('space').value"), space, 'Demo preserved search space');
    await close('picker');
  }
  console.log('PASS: Demo move sets and target packings are independent of each other and the picker');
}
async function testFrameRetention() {
  // Drive the viewport clock explicitly. The assertions must hold even if
  // the browser would normally finish a turn between two CDP requests.
  const result = await evaluate(`(async()=>{
    const {Viewport}=await import('./view/viewport.mjs');
    const {shapeExample}=await import('./core/workspace.mjs');
    const {apply}=await import('./core/moves.mjs');
    const {defaults}=await import('./ui/startup-defaults.mjs');
    const {cameras,camera,rad}=await import('./view/geometry.mjs');
    const {turnFrame}=await import('./view/turn-guides.mjs');
    const {dragTurn}=await import('./view/turn-drag.mjs');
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
      // A folded drag can cross the gather in one frame. A final pointer
      // event before the next draw also determines where release starts.
      const controls={...defaults(),unrestrictedTurns:true};
      Object.assign(view,{blend:0,controls,canTurn:true});
      view.cam.physical=camera(0,0);
      Object.assign(style,{hoverRings:false,hoverOutline:false});
      v.handlers.turn=choice=>turn(choice.action);
      const resume=degrees=>{
        v.refresh();
        const grab=v.grab={pose:v.pose,blend:0,frame:turnFrame(view,3,'physical'),controls,scale:100,local:[1.5,0,0]};
        const scrub=d=>v.follow(dragTurn(grab,150*(Math.cos(d*rad)-1),-150*Math.sin(d*rad)));
        const direct=[[90,90],[15,0],[-60,-45]].every(([grip,angle],i)=>{
          scrub(grip);
          v.draw(i);
          return v.pending==null && v.hits.some(({t})=>t.basis && Math.abs(t.basis[0][1]-Math.sin(angle*rad))<1e-7);
        });
        scrub(degrees);
        const target=v.drag.choice.u;
        v.release(grab,false,true);
        const {start,end}=v.turns[0];
        return direct && start===target && end===Number(degrees>=28);
      };
      const rewind=resume(27), finish=resume(28);
      return {before,mid,held,landing,settled,back,idle,retained,replaced,rewind,finish};
    }finally{v.stop();v.observer.disconnect();root.remove()}
  })()`);
  assert.equal(result.before, 20);
  assert.equal(result.mid, result.before);
  assert(result.held && result.landing === result.before, 'A redraw must hold the moving source');
  assert(result.settled > 0 && result.settled < result.before, 'Loose opacity applies on landing');
  assert(result.idle && result.back === result.before, 'Rapid inverse turns play and settle in order');
  assert(result.retained && result.replaced, 'Main, tray and picking must advance together');
  assert(result.rewind && result.finish, 'Folded drags draw, finish and cancel at the latest pointer angle');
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
  await settingsPage('appearance/packing/explorer/models');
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
  await resetAppearance('explorer');
  await close('preferences');
  const pinned = await evaluate("document.querySelector('#workspace').classList.contains('keepView')");
  if (!pinned) await editSetting(119);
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
  if (!pinned) await editSetting(119);
  await tap('[data-tab="pieces"]');
  await evaluate('window.scrollTo(0,0)');
  await resize(1440, 900);
}
async function testShapeRules() {
  await set('mode', 'explorer', 'change');
  await resetAppearance();
  await click('files');
  await click('shapeExample');
  await set('shapeRule', 'extrinsic', 'change');
  await settingsPage('appearance/packing/explorer/models');
  const preserve = await evaluate(
    "import('./ui/startup-defaults.mjs').then(m=>m.defaults().explorer.preserveShape)",
  );
  assert.equal(await evaluate("document.getElementById('setting-1028').checked"), preserve);
  if (!preserve) await click('setting-1028');
  await close('preferences');
  await editSetting(1003, 'solo');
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
  await settingsPage('appearance/packing/explorer/models');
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
// An element can have dimensions but still be clipped, covered by the
// stage or below the fold. Check what actually receives a hit at its center.
const onScreen = `(el) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 &&
    r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1 &&
    el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}`;
async function testSettingsBrowser() {
  const saved = () => evaluate('JSON.stringify({...localStorage})');
  const before = await saved();
  const rect = () => evaluate("document.querySelector('#preferences').getBoundingClientRect().toJSON()");
  await click('settings');
  await check(`(() => {
    const win = document.querySelector('#preferences');
    const backdrop = getComputedStyle(win, '::backdrop');
    return win.open && backdrop.backgroundColor === 'rgba(0, 0, 0, 0)' && backdrop.backdropFilter === 'none' &&
      document.querySelector('#settingsNav').offsetWidth && document.querySelectorAll('#controls .settingsChild').length === 6;
  })()`, 'Unobscured puzzle and desktop navigation');
  await screenshot('settings-home');
  const start = await rect();
  await check("document.querySelectorAll('.settingsShortcuts button').length===3", 'Visible game profiles on Home');
  await tap('.settingsShortcuts [data-route="appearance/game/active"]');
  await check("!!document.querySelector('#controls [data-route=\"appearance/game/active/models\"]')", 'Active shortcut');
  await chord('Escape');
  await evaluate("document.querySelector('#settingsTitle').focus()");
  for (const type of ['keyDown', 'keyUp'])
    await call('Input.dispatchKeyEvent', { type, key: 'ArrowLeft', code: 'ArrowLeft', modifiers: 8 });
  assert.equal((await rect()).x, start.x - 48);
  const resetPosition = () => evaluate("document.querySelector('#settingsTitle').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await resetPosition();
  assert.equal((await rect()).x, start.x);
  async function moveTitle(dx, dy) {
    const title = await evaluate("document.querySelector('#settingsTitle').getBoundingClientRect().toJSON()");
    for (const type of ['mousePressed', 'mouseMoved', 'mouseReleased']) {
      const move = type !== 'mousePressed';
      await call('Input.dispatchMouseEvent', {
        type, x: title.x + 60 + (move ? dx : 0), y: title.y + 10 + (move ? dy : 0),
        button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: move ? 0 : 1,
      });
    }
  }
  await moveTitle(-470, 65);
  const moved = await rect();
  assert(Math.abs(moved.x - start.x + 470) < 2 && Math.abs(moved.y - start.y - 65) < 2);
  await tap('#preferences [data-close]');
  await click('settings');
  assert.equal((await rect()).x, moved.x);
  assert.equal((await rect()).y, moved.y);
  await set('find', 'bulk');
  await check(`[1054,2054,3054,7054,12054].every(id=>document.querySelector('[data-hit="'+id+'"]')) &&
    !document.querySelector('#controls input')`, 'Search all owners without mounting editors');
  await evaluate("document.querySelector('[data-hit=\"12054\"]').focus()");
  await tap('[data-hit="12054"]');
  await check("document.activeElement.id==='setting-12054' && !document.querySelector('#painter .viewport')",
    'An unopened owner has editable preferences without a draft');
  assert.equal((await rect()).left, moved.left);
  await chord('Escape');
  await check("document.querySelector('#find').value==='bulk' && document.activeElement.dataset.hit==='12054'",
    'Back restores the search hit');
  await chord('Escape');
  await check("!document.querySelector('#find').value && document.querySelector('#preferences').open", 'Escape clears the search');
  await showSetting(1318);
  await check("!!document.querySelector('.settingDependency button') && !document.querySelector('#setting-1318')",
    'A search never enables a separate loose style');
  await tap('.settingDependency button');
  await check("document.activeElement.id==='setting-1027' && !document.activeElement.checked", 'Reveal the prerequisite');
  await showSetting(6102);
  await check("document.querySelectorAll('.paletteEditor').length===1 && location.hash==='#game'", 'Open one editor in place');
  await click('settingsNavToggle');
  assert((await rect()).width < moved.width);
  await screenshot('settings-drag');
  await click('settingsNavToggle');
  await moveTitle(1000, 800);
  await resize(970, 590);
  const clamped = await rect();
  assert(clamped.x >= 0 && clamped.right <= 971 && clamped.y >= 0 && clamped.bottom <= 591);
  for (const [w, h] of [[320,568],[568,320]]) {
    await resize(w, h);
    await check(`!document.querySelector('#settingsNav').offsetWidth &&
      ['#settingsBack','#settingsHandle [data-close]','#find'].every(s => (${onScreen})(document.querySelector(s))) &&
      ['#preferences','#controls','#preferences .scroll'].every(s=>{
        const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1;
      })`, 'Phone navigation and palette at ' + w);
    await screenshot('settings-' + w);
  }
  await resize(1440, 900);
  await resetPosition();
  await tap('#preferences [data-close]');
  await wait("document.activeElement.id==='settings'", 'Closing restores focus to the shared gear');
  assert.equal(await saved(), before, 'No writes while visiting settings from a direct game launch');
  await click('settings');
  await check("document.getElementById('setting-6102') && !document.querySelector('#boards .viewport')",
    'Reopen the last page without initializing packings');
  await showSetting(7120);
  await set('setting-7120', 54);
  await call('Input.dispatchKeyEvent', { type:'keyDown', key:'Backspace', code:'Backspace', modifiers:1 });
  await call('Input.dispatchKeyEvent', { type:'keyUp', key:'Backspace', code:'Backspace' });
  await check("document.querySelector('#setting-7120').value==='28'", 'Alt + Backspace resets the focused setting');
  await tap('#preferences [data-close]');
  await editSetting(12055, 2.5);
  await check("!localStorage.getItem('packing-studio-4d.paint.v1') && !localStorage.getItem('packing-studio-4d.v1')",
    'No partial draft or packing save after an inactive edit');
  console.log('PASS: draggable settings, constrained resize, responsive pages, search, default reset and focus');
}
async function testSmartcube() {
  const route = 'controls/smartcube';
  const stored = () => evaluate('JSON.stringify({...localStorage})');
  await resize(1440, 900);
  const before = await stored();
  await check("!performance.getEntriesByType('resource').some(r => r.name.endsWith('/vendor/smartcube/smartcube.mjs'))",
    'No Bluetooth decoder on initial load or ordinary settings visits');
  await evaluate("Object.defineProperty(navigator, 'bluetooth', {configurable: true, value: undefined}); true");
  await settingsPage(route);
  await wait("document.getElementById('cubeStatus').textContent.includes('Web Bluetooth') && document.getElementById('cubeConnect').disabled",
    'Unsupported browsers retain manual control');

  // Exercise the shipped decoder with a simulated notification-only MHC
  // peripheral. Neither the browser chooser nor a physical radio is opened.
  await evaluate(`(() => {
    const uuid = n => '0000100' + n + '-0000-1000-8000-00805f9b34fb';
    const characteristic = n => Object.assign(new EventTarget(), {
      uuid: uuid(n), async startNotifications() {}, async stopNotifications() {},
      send(value) { this.value = value; this.dispatchEvent(new Event('characteristicvaluechanged')); },
    });
    const turn = characteristic(3), gyro = characteristic(4);
    const service = { uuid: uuid(0), getCharacteristics: async () => [turn, gyro] };
    const device = Object.assign(new EventTarget(), { name: 'MHC_TEST', id: 'test', gatt: {
      async connect() { this.connected = true; return this; },
      getPrimaryServices: async () => [service], getPrimaryService: async () => service,
      disconnect() { this.connected = false; },
    }});
    const radio = {
      requests: 0,
      getAvailability: async () => true,
      async requestDevice(options) { this.requests++; this.request = options; return device; },
      turn(face, direction = 1) {
        const delta = new DataView(new Uint8Array([1, 0, 0, 0, 0, 'DLBRFU'.indexOf(face), direction * 108]).buffer);
        for (let i = 0; i < 3; i++) turn.send(delta);
      },
      pose(w, x = 0) { gyro.send(new DataView(new Float32Array([0, w, x, 0, 0]).buffer)); },
      connected() { return !!device.gatt.connected; },
    };
    Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: radio });
  })()`);
  await showSetting(13001);
  await wait("!document.getElementById('cubeConnect').disabled && !navigator.bluetooth.request",
    'Bluetooth settings prepare the local decoder without requesting a device');
  await click('setting-13001');
  await tap('#cubeAddress summary');
  await set('cubeMac', 'aa11bb');
  await click('cubeConnect');
  await check("!navigator.bluetooth.request && document.getElementById('cubeMac').value==='AA:11:BB'",
    'An incomplete address is formatted and rejected before pairing');
  await set('cubeMac', '');
  await screenshot('bluetooth-connect');
  await click('cubeConnect');
  await wait("navigator.bluetooth.request?.acceptAllDevices && document.getElementById('cubeStatus').textContent.includes('quarter turn')",
    'Show all devices still requires decoded data');
  await evaluate("navigator.bluetooth.turn('L'); navigator.bluetooth.turn('L', -1)");
  await wait("document.getElementById('settings').dataset.cube === 'faces'", 'Live turn and undo verify the link');
  await evaluate(`(() => {
    const cube = navigator.bluetooth;
    cube.pose(1);
    for (const face of 'UFR') { cube.turn(face); cube.turn(face, -1); }
  })()`);
  await check("document.getElementById('settings').dataset.cube === 'neutral'", 'Gyro models prompt for neutral grip');
  const faceNormals = (selector) => `(() => {
    const model = document.querySelector('${selector}');
    return model.offsetWidth && getComputedStyle(model.parentElement).transform === 'none' &&
    [...model.children].every(face => {
      const m = new DOMMatrix(getComputedStyle(face).transform);
      const normal = [m.m31, -m.m32, m.m33];
      const i = normal.findIndex(v => Math.abs(v) > .99);
      return face.dataset.axis === (normal[i] > 0 ? '+' : '−') + 'XYZ'[i] &&
        face.textContent === 'LRDUBF'[i * 2 + Number(normal[i] > 0)];
    });
  })()`;
  await check(faceNormals('#cubeAim .cubeModel'), 'Neutral preview shows all six signed face normals');
  await evaluate("document.getElementById('cubeAim').focus()");
  for (const type of ['keyDown', 'keyUp'])
    await call('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', modifiers: 8 });
  await check("Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('#cubeAim .cubeModel')).transform).m12 - Math.sin(.08)) < .0001",
    'Tilt and roll adjust the neutral preview independently');
  // A large resting roll used to tilt X and Y out of the recognition zone.
  for (let n = 1; n < 8; n++) for (const type of ['keyDown', 'keyUp'])
    await call('Input.dispatchKeyEvent', { type, key: 'ArrowRight', code: 'ArrowRight', modifiers: 8 });
  await check("Math.abs(new DOMMatrix(getComputedStyle(document.querySelector('#cubeAim .cubeModel')).transform).m12 - Math.sin(.64)) < .0001",
    'Calibrate at a 37 degree roll');
  await screenshot('gesture-grip');
  await evaluate("navigator.bluetooth.pose(1)");
  await click('cubeConfirm');
  await check(faceNormals('#cubeModel'), 'Live input shows the same six signed face normals');
  await check("document.getElementById('cubeCount').textContent === '0 turns'", 'No setup turns in the monitor');
  await tap('#preferences [data-close]');
  await wait("!document.getElementById('cubeStatus')", 'Settings listener detached');
  await evaluate("navigator.bluetooth.turn('R'); navigator.bluetooth.turn('U', -1)");
  await click('settings');
  await evaluate("navigator.bluetooth.pose(1, 1)");
  await wait(`document.getElementById('cubeMoves').textContent === 'R  U′' &&
    document.getElementById('cubeAngle').textContent.includes('90°') && navigator.bluetooth.connected()`,
    'The live stream survives closing and reopening Settings');
  await screenshot('bluetooth');
  await resize(320, 640);
  await check(`['#preferences', '#preferences .scroll', '#controls'].every(s => {
    const el = document.querySelector(s); return el.scrollWidth <= el.clientWidth + 1;
  })`, 'Smartcube monitor fits at 320 px');
  await screenshot('bluetooth320');
  await tap('#controls [data-route="controls/smartcube/monitor"]');
  await wait("document.querySelector('.gyroPlot canvas').width > 100 && document.querySelector('.gyroSummary strong').textContent.includes('→')",
    'Gesture monitor classifies the live stream');
  const plot = "document.querySelector('.gyroPlot canvas')";
  await tap('.gyroMonitor summary');
  await wait("document.querySelector('.gyroMonitor dl').textContent.includes('250 ms')", 'Pairing thresholds in live readings');
  await check("document.querySelector('#preferences .scroll').scrollWidth <= document.querySelector('#preferences .scroll').clientWidth + 1",
    'Detailed smartcube readings fit at 320 px');
  await evaluate("document.querySelector('#preferences .scroll').scrollTop=0");
  await screenshot('gesture320');
  await resize(1440, 900);
  await screenshot('gestures');
  await check(`(() => {
    const axes = document.querySelector('.gyroAxes select');
    const g = document.querySelector('.gyroPlot canvas').getContext('2d');
    const draw = g.fillText;
    const names = [];
    if (axes.value !== 'displayed') return false;
    try {
      g.fillText = function (text, ...args) { names.push(text); draw.call(this, text, ...args); };
      for (const option of axes.options) {
        names.length = 0;
        axes.value = option.value;
        axes.dispatchEvent(new Event('change'));
        if (names.sort().join(' ') !== '+X +Y +Z −X −Y −Z') return false;
      }
      return true;
    } finally { g.fillText = draw; }
  })()`, 'Each gyro layer can show six signed, non-duplicated labels');
  await evaluate("document.querySelectorAll('.gyroLayers input').forEach(box=>{if(box.value!=='raw')box.click()})");
  await check("document.querySelector('.gyroAxes select').value==='raw'", 'Hidden axis labels follow the remaining layer');
  const single = await evaluate(plot + '.toDataURL()');
  await evaluate(plot + '.focus()');
  for (const type of ['keyDown', 'keyUp'])
    await call('Input.dispatchKeyEvent', { type, key: 'ArrowLeft', code: 'ArrowLeft' });
  await check(plot + ".toDataURL() !== " + JSON.stringify(single), 'Arrow keys orbit an isolated sensor layer');
  await tap('.gyroTools button');
  assert(await evaluate(plot + '.toDataURL()') === single, 'Reset restores the inspection angle');
  assert(await stored() === before, 'Smartcube setup and reports leave puzzle saves and preferences untouched');
  await showSetting(13002);
  await check("document.activeElement.id==='setting-13002' && document.activeElement.value==='125'", 'Search smartcube tuning');
  await set('setting-13002', 55);
  await check("JSON.parse(localStorage.getItem('packing-studio-4d.bluetooth.controls.v1')).sliceWindow===55", 'Tuning saved separately');
  await screenshot('gesture-tuning');
  await tap('#settingDefault button');
  await check("document.getElementById('setting-13002').value==='125'", 'Reset just the slice window');
  await tap('#preferences [data-close]');
  await resize(1440, 900);
  let turns = 2;
  for (const workspace of ['game', 'explorer', 'solver', 'paint']) {
    await set('mode', workspace, 'change');
    await evaluate("navigator.bluetooth.turn('F')");
    await settingsPage(route);
    await check("document.getElementById('mode').value === '" + workspace + "' && navigator.bluetooth.requests === 1 && " +
      "document.getElementById('cubeCount').textContent === '" + (++turns) + " turns'", 'One connection in ' + workspace);
    if (workspace !== 'paint') await tap('#preferences [data-close]');
  }
  console.log('PASS: one smartcube session across all four workspaces');
  await testSmartcubePlay();
  await settingsPage(route);
  await click('cubeDisconnect');
  await wait("!navigator.bluetooth.connected() && !document.getElementById('cubeConnect').hidden", 'Disconnect releases GATT');
  await showSetting(13001);
  await tap('#settingDefault button');
  await check("!document.getElementById('setting-13001').checked", 'Reset restores filtered selection');
  await tap('#preferences [data-close]');
  await evaluate("delete navigator.bluetooth");
}
async function testSmartcubePlay() {
  const selected = (cell) =>
    "document.querySelector('#cubeSelection:not([hidden]) span')?.textContent === '" + cell + " ×'";
  const idle = "document.getElementById('cubeSelection').hidden";
  const radio = (code) => evaluate('(() => { const c = navigator.bluetooth; ' + code + ' })()');
  const face = async (letter, cell) => {
    await radio("c.turn('" + letter[0] + "'," + (letter.length > 1 ? -1 : 1) + ')');
    await wait(selected(cell), 'Smartcube selects ' + cell);
  };
  const slice = () =>
    evaluate(`(async () => {
    navigator.bluetooth.turn('R');
    await new Promise(resolve => setTimeout(resolve, 18));
    navigator.bluetooth.turn('L', -1);
  })()`);
  await showSetting(13018);
  await set('setting-13018', 160);
  await radio('c.pose(1, 1); c.pose(1)');
  await wait("document.querySelector('.cubeSpeed')?.textContent.includes('Peak')", 'Live gyro tuning');
  await check(
    "JSON.parse(localStorage.getItem('packing-studio-4d.bluetooth.controls.v1')).moveSpeed===160",
    'Smartcube speed is shared across workspaces',
  );
  await tap('#settingDefault button');
  await tap('#preferences [data-close]');
  await set('mode', 'explorer', 'change');
  await wait(
    "document.getElementById('busy').hidden && document.querySelector('#boards .scene')",
    'Smartcube Explorer ready',
  );
  await set('blend', 1000);
  await click('projection');
  await click('home');
  const saved = "JSON.parse(localStorage.getItem('packing-studio-4d.v1'))";
  const explorer = saved + '.explorer';
  await delay(300);
  const original = await evaluate(explorer);
  const count = "parseInt(document.getElementById('moves').textContent)";
  const before = await evaluate(count);
  // The live counter updates synchronously. History is saved on a
  // debounced timer and may land several render frames later.
  const savedMoves = (n) => explorer + '.boards[0].moves===' + (before + n);
  // White is U and yellow is D. Inspect upside down. The yellow face
  // on top must now control the board's −Y cell, which is above Inner.
  await radio('c.pose(0, -1)');
  await wait(explorer + '.cameras[0].hyper[1][1] < -.65', 'Inspection brings Down to the top');
  await face('D', 'Up');
  await wait("document.querySelector('#boards .cellLabels .highlight')?.dataset.cell === 'Down'",
    'Yellow selects the top of the upside-down puzzle');
  await screenshot('smartcube-inverted');
  await radio('c.pose(0,-1); c.pose(-1,-1)');
  await wait(idle + ' && ' + savedMoves(1), 'A single-axis turn at a tilted neutral grip registers');
  assert.match((await evaluate(explorer)).boards[0].undo.at(-1).action, /−Y /);
  await click('undo');
  await wait(savedMoves(0), 'Inverted move undone');
  await click('settings');
  await radio('c.pose(1)');
  await tap('#preferences [data-close]');
  await click('home');
  await wait('JSON.stringify(' + explorer + '.cameras[0].hyper)===' +
    JSON.stringify(JSON.stringify(original.cameras[0].hyper)), 'Home camera restored after inversion');
  await radio('c.pose(1, -.25)');
  await wait(
    'JSON.stringify(' +
      explorer +
      '.cameras[0].hyper)!==' +
      JSON.stringify(JSON.stringify(original.cameras[0].hyper)),
    'Unselected gyro orbits the camera',
  );
  await click('home');
  await face('R', 'Right');
  await face("F'", 'Front');
  await face('F', 'Inner');
  await face("F'", 'Outer');
  await wait("document.querySelector('#boards .cellLabels .highlight')?.dataset.cell === 'Outer'",
    'Third turn highlights the Outer cell');
  await radio("c.turn('F')");
  await wait(idle + " && !document.querySelector('#boards .cellLabels .highlight')",
    'Fourth turn clears the selection without moving');
  await face('F', 'Front');
  await face("F'", 'Inner');
  await check(count + '===' + before, 'Selectors and inspection leave history untouched');
  await screenshot('smartcube-inner');
  await radio('c.pose(1, -.25); c.pose(.75, -1.25)');
  await wait(idle + ' && ' + count + '===' + (before + 1), 'One gyro turn commits, then releases Inner');
  await radio('c.pose(.75, -1.25)');
  await wait(savedMoves(1), 'Inner turn saved');
  const after = await evaluate(explorer);
  assert.match(after.boards[0].undo.at(-1).action, /−W/);
  assert.deepEqual(after.cameras[0].hyper, original.cameras[0].hyper);
  await click('undo');
  await wait(savedMoves(0), 'Inner undo saved');
  assert.deepEqual((await evaluate(explorer)).boards[0].current, original.boards[0].current);
  // After x, the calibrated U detector is on the back. Undo restores
  // the packing without changing the orientation of the controller.
  await face('U', 'Back');
  await resize(320, 640);
  await wait(`(${onScreen})(document.getElementById('cubeSelection'))`, 'Mobile selection can be cancelled');
  await labelsFit('#boards .cellLabels');
  await screenshot('smartcube-back320');
  // Check the bottom row on tall screens and the wider Outer label
  // above the narrow tray on a medium screen.
  for (const [width, height] of [[320, 910], [550, 810]]) {
    await resize(width, height);
    await labelsFit('#boards .cellLabels');
  }
  await click('cubeSelection');
  await resize(1440, 900);
  await check(idle, 'Click cancels a selection');
  await face('B', 'Down');
  await chord('Escape');
  await check(idle, 'Escape cancels a selection');
  await face('F', 'Up');
  await slice();
  await wait(idle + ' && ' + count + '===' + (before + 1), 'Paired reports make one middle turn');
  await wait(savedMoves(1), 'Middle turn saved');
  assert.match((await evaluate(explorer)).boards[0].undo.at(-1).action, /\+Y .*\[2\]/);
  await click('undo');
  await wait(savedMoves(0), 'Middle undo saved');
  await radio("c.turn('R'); document.getElementById('settings').click(); c.pose(1)");
  await delay(200);
  await check(idle, 'Opening Settings clears the pending selector');
  await editSetting(13017);
  await radio("c.turn('R'); c.pose(1, -1)");
  await delay(300);
  await check(idle + ' && ' + count + '===' + before, 'Diagnostic mode suppresses puzzle input');
  await editSetting(13017);
  await set('blend', 0);
  await click('physical');
  await click('home');
  await showSetting(123);
  const restricted = await evaluate("!document.getElementById('setting-123').checked");
  if (restricted) await click('setting-123');
  await showSetting(104);
  const animationOff = await evaluate("!document.getElementById('setting-104').checked");
  if (animationOff) await click('setting-104');
  await close('preferences');
  await delay(300);
  const snapshot = "document.querySelector('#boards .scene').toDataURL()";
  const resting = await evaluate(snapshot);
  await face('F', 'Up');
  await delay(420);
  const gathered = await evaluate(snapshot);
  assert(gathered !== resting, 'Selection gathers the physical cell before the gyro moves');
  await screenshot('smartcube-gather');
  await radio('c.pose(1,-1); c.pose(.4,-1)');
  await delay(150);
  assert((await evaluate(snapshot)) !== gathered, 'The selected physical cell follows a partial gyro turn');
  await check(selected('Up') + ' && ' + count + '===' + before, 'Gather and tilt do not commit a move');
  await screenshot('smartcube-tilt');
  await radio('c.pose(0,-1)');
  await wait(idle + ' && ' + count + '===' + (before + 1), 'Physical cell turns once and seats');
  await face('F', 'Back');
  await radio('c.pose(0,-1); c.pose(-1,-1)');
  await wait(idle + ' && ' + count + '===' + (before + 2), 'Next grip works without returning to neutral');
  await wait("!document.querySelector('#boards [aria-busy=true], #boards .retryFrame')", 'Physical turns finish');
  await wait(savedMoves(2), 'Both physical turns saved');
  await click('undo');
  await click('undo');
  await wait(savedMoves(0), 'Physical undo saved');
  assert.deepEqual((await evaluate(explorer)).boards[0].current, original.boards[0].current);
  if (restricted) await editSetting(123);
  if (animationOff) await editSetting(104);
  await radio('c.pose(1,-1)');
  await set('mode', 'solver', 'change');
  await set('blend', 1000);
  await click('projection');
  await delay(250);
  const boards = saved + '.solver.boards';
  const endpoints = await evaluate(boards);
  await radio("c.turn('L'); c.pose(1)");
  await wait(
    boards + '[0].moves===' + (endpoints[0].moves + 1),
    'Immediate gyro during the pairing window turns Start A',
  );
  assert.deepEqual((await evaluate(boards))[1], endpoints[1]);
  await click('undo');
  await set('mode', 'paint', 'change');
  await tap('#paintViews [data-view="projection"]');
  await wait("document.querySelector('#paintViews [data-view=projection]').ariaPressed==='true'", 'Painter fully unfolded');
  const draft = "JSON.parse(localStorage.getItem('packing-studio-4d.paint.v1'))";
  const rotation = await evaluate(draft + '.rotation');
  await face('R', 'Right');
  await slice();
  await wait(draft + '.rotation!==' + rotation, 'Painter applies a middle turn to the draft');
  await click('paintUndo');
  await check(draft + '.rotation===' + rotation, 'One Painter undo restores the grip');
  await set('mode', 'game', 'change');
  // An empty cell is a valid no-op in Game. Use a reproducible T deal
  // with moving units in the Right cell for the reducer and undo check.
  await showSetting(8101);
  await set('setting-8101', 'extrinsic');
  await click('gameNone');
  await tap('#gamePool input[value="2"]');
  await set('setting-8104', 307);
  await click('gameStart');
  await click('gameHome');
  await set('gameBlend', 1000);
  const gameCount = "Number(document.getElementById('gameMoves').textContent)";
  const started = await evaluate(gameCount);
  await face('R', 'Right');
  await radio('c.pose(1); c.pose(1, -1)');
  await wait(gameCount + '===' + (started + 1), 'Game handles a smartcube turn through its reducer');
  await click('gameUndo');
  await check(gameCount + '===' + started, 'Game undo restores a smartcube turn');
  await face('D', 'Front');
  await set('mode', 'paint', 'change');
  await check(idle, 'Changing workspace clears the old selection');
}
async function testPainterTargets() {
  await set('mode', 'paint', 'change');
  await showSetting(12055);
  await check("document.getElementById('setting-12055').valueAsNumber===2.5", 'Painter adopts staged settings');
  await checkBulkToggle('setting-12054', '#painter .scene');
  await check("!localStorage.getItem('packing-studio-4d.paint.v1.settings.v1')", 'Painter removes staged preferences after a full save');
  await settingsPage('current/paint');
  const initial = await evaluate("document.getElementById('paintHex').value");
  await set('paintHex', '#102030');
  await evaluate(`(() => {
    const ask = window.confirm;
    window.confirm = () => false;
    try { document.querySelector('#preferences [data-close]').click(); } finally { window.confirm = ask; }
  })()`);
  await check("document.getElementById('preferences').open && document.getElementById('paintHex').value==='#102030'",
    'Declining discard preserves unapplied document colors');
  await tap('#paintColorForm .primary');
  await tap('#preferences [data-close]');
  await check("JSON.parse(localStorage.getItem('packing-studio-4d.paint.v1')).pieceColors[0]==='#102030'",
    'Apply commits a painted color through Painter');
  await click('paintUndo');
  assert.equal(await evaluate("JSON.parse(localStorage.getItem('packing-studio-4d.paint.v1')).pieceColors[0]"), initial);
  await set('paintBlend', 400);
  await check("document.getElementById('paintPercent').textContent==='40%' && !document.querySelector('#paintViews [aria-pressed=true]')",
    'Painter scrubs between Physical and 4D');
  await click('paintFold');
  await wait("document.querySelector('#paintViews [data-view=projection]').ariaPressed==='true'", 'Painter plays to 4D');
  await click('paintFold');
  await wait("document.querySelector('#paintViews [data-view=physical]').ariaPressed==='true'", 'Painter returns to Physical');
  await tap('#paintViews [data-view="layers"]');
  await evaluate("Array.from(document.querySelectorAll('#paintMap button')).slice(0,4).forEach(b=>b.click())");
  const selected = "JSON.parse(localStorage.getItem('packing-studio-4d.paint.v1')).selected";
  assert.equal(await evaluate(selected), 1);
  await click('paintUndo');
  assert.equal(await evaluate(selected), 0);
  await click('paintRedo');
  assert.equal(await evaluate(selected), 1);
  for (let i = 0; i < 4; i++) await click('paintUndo');
  // A transparent sizing box can swallow every gesture even when the
  // renderer's own polygon hit tests work. Check the browser's target.
  for (const [width, height] of [[1280, 720], [390, 844]]) {
    await resize(width, height);
    for (const view of ['physical', 'projection', 'layers']) {
      await tap('#paintViews [data-view="' + view + '"]');
      await wait(`document.querySelector('#paintViews [data-view=${view}]').ariaPressed==='true'`, 'Painter view ready');
      const targets = view === 'layers' ? ['#paintMap button'] : ['#painter .scene'];
      if (view !== 'layers') targets.push('#paintBlend', '#paintFold');
      if (view === 'projection') targets.push('#painter .tray canvas');
      for (const selector of targets) {
        await check(`(() => {
          const el = document.querySelector('${selector}');
          return (${onScreen})(el) && (el.tagName !== 'CANVAS' || getComputedStyle(el).touchAction === 'none');
        })()`, `Painter pointer target ${selector} in ${view} at ${width}px`);
      }
    }
  }
}
async function checkGameHud(label) {
  await check(`(() => {
    const shown = ${onScreen};
    const page = document.documentElement;
    const board = document.querySelector('.gameStage').getBoundingClientRect();
    const next = [...document.querySelectorAll('#gameNext li')];
    return page.scrollWidth <= innerWidth && page.scrollHeight <= innerHeight &&
      board.left === 0 && board.height >= 175 && board.width >= 260 &&
      ['gameBuild','gameHold','gameScore','gameUndo','settings','gamePhysical','gameProjection','gameLayers']
        .every(id => shown(document.getElementById(id))) &&
      next.length === 5 && next.every(el => shown(el) && el.querySelector('canvas') &&
        [...el.querySelectorAll('canvas')].every(shown));
  })()`, label);
}
// Compare the actual canvases after the next paint, including the untouched
// board in split Game and Solver. A toggle must be reversible pixel for pixel.
async function checkBulkToggle(id, selector, other = '') {
  const scenes = [selector, other].filter(Boolean);
  const frames = () => evaluate(`new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(${JSON.stringify(scenes)}.map(s => document.querySelector(s).toDataURL())))))`);
  const before = await frames();
  await click(id);
  const after = await frames();
  assert(before[0] !== after[0], id + ' changes the physical bulk');
  if (other) assert(before[1] === after[1], id + ' leaves the other field alone');
  await click(id);
  const restored = await frames();
  assert(before.every((frame, i) => frame === restored[i]), id + ' restores the original view');
}
async function testGameBulkGrid() {
  const field = (name) => '#gameBoards [data-field=' + name + '] .scene';
  // Compare static pixels without sampling two different points of a pulse.
  await editSetting(7024);
  await showSetting(7009);
  await click('setting-7009');
  await showSetting(7058);
  await checkBulkToggle('setting-7058', field('combined'));
  await click('setting-7054');
  await check("document.querySelector('#setting-7055').disabled && document.querySelector('#setting-7059').disabled",
    'Game master switch disables just the bulk settings');
  await click('setting-7054');
  await showSetting(7009);
  await click('setting-7009');
  await close('preferences');
  await editSetting(7006);
  await showSetting(7059);
  await checkBulkToggle('setting-7059', field('active'), field('stack'));
  await checkBulkToggle('setting-7060', field('stack'), field('active'));
  await close('preferences');
  await editSetting(7006);
  await editSetting(7024);
  console.log('PASS: physical bulk with the slot grid off and independent split fields');
}
async function testSolverBulkGrid() {
  const start = '#boards .viewport:first-child .scene', target = '#boards .viewport:last-child .scene';
  await showSetting(2054);
  await checkBulkToggle('setting-2054', start, target);
  await showSetting(3054);
  await checkBulkToggle('setting-3054', target, start);
  await close('preferences');
  console.log('PASS: independent physical bulk on Start A and Target B');
}

async function testGameHud() {
  const queue = () => evaluate("document.querySelector('.gameQueue').textContent");
  const before = await queue();
  await checkGameHud('Desktop Build, Hold, five previews and Score');
  await check(`document.querySelector('#gameBoards').clientWidth >= innerWidth * .7 &&
    document.querySelector('#gameBoards').clientHeight >= innerHeight * .85`, 'Board fills the desktop workspace');
  await screenshot('hudDesktop');
  await editSetting(7025);
  await checkGameHud('Compact HUD keeps the queue in the title bar');
  await check(`document.querySelector('#gameBoards').clientWidth === innerWidth &&
    !document.querySelector('#gameTools').offsetHeight`, 'Compact HUD uses the whole width');
  await screenshot('hudCompact');
  await click('gameHold');
  await checkGameHud('Hold remains readable after use in compact mode');
  await check("document.querySelector('#gameHeld canvas') && document.querySelector('#gameHold').disabled",
    'Compact Hold keeps the original preview');
  await click('gameUndo');
  await editSetting(7025);
  await check("!document.querySelector('#game').classList.contains('expanded')", 'Full HUD restores tools');
  for (const [w,h] of [[1024,768], [568,320], [390,844], [320,568]]) {
    await resize(w,h);
    await checkGameHud('Full HUD at ' + w + ' × ' + h);
    await check(`[...document.querySelectorAll('#gameTurns button')].every(${onScreen})`, 'All turn buttons in reach');
  }
  await tap('#gamePanels [data-panel=camera]');
  await check(`(${onScreen})(document.querySelector('#gameBlend'))`, 'Camera tools on a small phone');
  await click('gameLayers');
  await check(`(${onScreen})(document.querySelector('#gameMap')) &&
    (${onScreen})(document.querySelector('#gameWide'))`, 'Map returns from camera tools to layer turns');
  await tap('#gamePanels [data-panel=fits]');
  await check(`(${onScreen})(document.querySelector('#gameAim'))`, 'Fit controls on a small phone');
  await checkGameHud('Layer map keeps all five previews');
  await tap('#gamePanels [data-panel=turns]');
  await click('gamePhysical');
  await editSetting(7025);
  await checkGameHud('Compact phone queue');
  await editSetting(7025);
  await resize(1440,900);
  assert.equal(await queue(), before, 'HUD changes preserve the current deal, Hold and score');
}

// Drag on the cell, inspect the actual mesh. A front-on gap has no
// underlying polygon, while oblique seams can expose side walls.
async function testCellSurfaces() {
  const result = await evaluate(`(async()=>{
    const {Viewport} = await import('./view/viewport.mjs');
    const {shapeExample} = await import('./core/workspace.mjs');
    const {defaults} = await import('./ui/startup-defaults.mjs');
    const {cameras,camera} = await import('./view/geometry.mjs');
    const {turnFrame} = await import('./view/turn-guides.mjs');
    const {hitAt} = await import('./view/paint.mjs');
    const root = document.getElementById('viewport').content.firstElementChild.cloneNode(true);
    root.style.cssText = 'position:fixed;top:0;left:0;width:960px;height:620px;z-index:9999';
    document.body.append(root);
    const controls = defaults();
    const style = {...controls.explorer, modelShape:'angular', focus:'solid', cellLabels:false};
    const view = {state:{...shapeExample(),board:0}, style, cam:cameras(style), controls,
      quality:1, blend:0, view:'model', selected:1, canTurn:true};
    const log = window.cellTest = {taps:[], turns:[], orbits:0};
    const v = log.viewport = new Viewport(root, () => view, {
      select:owner => log.taps.push(owner), turn:c => log.turns.push(c?.action), drag:() => log.orbits++,
    });
    v.observer.disconnect();
    v.refresh();
    const rect = v.main.getBoundingClientRect();
    const point = local => {
      const [x,y] = turnFrame(view,1,'physical').point(local), scale = v.hits[0].t.screenScale;
      return {x:rect.left + rect.width/2 + scale*x, y:rect.top + rect.height/2 - scale*y};
    };
    const hover = local => {
      const {x,y} = point(local);
      v.main.dispatchEvent(new PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'mouse'}));
      return [v.hover,v.hoverFace].join('/');
    };
    const faces = new Set();
    for (const gap of [0,20]) {
      style.gap = gap;
      v.draw();
      for (let k=-120; k<=120; k++) faces.add(hover([k/100,0.09,1.5]));
    }
    const side = hover([1.5,0,0]);
    view.cam.physical = camera(0,0);
    v.draw();
    const seam = point([0.5,0,1.5]), unit = point([0,0,1.5]);
    const raw = p => hitAt(v.hits,p.x-rect.left,p.y-rect.top);
    return {faces:[...faces], side, seam, unit, empty:!raw(seam), owner:raw(unit)?.t.owner};
  })()`);
  try {
    assert.deepEqual(result.faces, ['1/2']);
    assert.equal(result.side, '1/0');
    assert(result.empty && result.owner != null);
    const mouse = (type, point) => call('Input.dispatchMouseEvent', {
      type, ...point, button:'left', buttons:type==='mouseReleased'?0:1, clickCount:type==='mouseMoved'?0:1,
    });
    for (const point of [result.seam, result.unit]) {
      await mouse('mousePressed', point);
      await mouse('mouseReleased', point);
    }
    await mouse('mousePressed', result.seam);
    const end = {...result.seam, x:result.seam.x+105};
    await mouse('mouseMoved', end);
    await mouse('mouseReleased', end);
    assert.deepEqual(await evaluate('[cellTest.taps,cellTest.turns,cellTest.orbits,!!cellTest.viewport.grab]'),
      [[result.owner], ['Right-ZX'], 0, false]);
  } finally {
    await evaluate('cellTest.viewport.stop(); cellTest.viewport.root.remove(); delete window.cellTest');
  }
  console.log('PASS: Tengen face continuity, turning across an empty gap and separate piece taps');
}

// Hover three different faces of the same Right cell, then drag across
// another face. Count the visible guides on the published game canvas.
async function testFaceTurns() {
  const rect = await evaluate("document.querySelector('#gameBoards .scene').getBoundingClientRect().toJSON()");
  const hover = (u, v) => call('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: Math.round(rect.x + rect.width * u), y: Math.round(rect.y + rect.height * v),
  });
  const guides = () => evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const c = document.querySelector('#gameBoards .scene');
    const {data} = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const colors = [0xff9579, 0x64ebbd, 0x70c4ff, 0xffe083, 0x80f2ba];
    const counts = colors.map(() => 0);
    for (let i = 0; i < data.length; i += 4) {
      const index = colors.indexOf((data[i] << 16) | (data[i+1] << 8) | data[i+2]);
      if (index >= 0) counts[index]++;
    }
    resolve(['X','Y','Z','held','held'].filter((_, i) => counts[i] > 30).join(''));
  })))`);
  for (const [u, v, axes] of [[0.823, 0.622, 'YZ'], [0.705, 0.415, 'XZ'], [0.636, 0.65, 'XY']]) {
    await hover(u, v);
    assert.equal(await guides(), axes, 'Hover exposes both axes parallel to the face');
  }
  const mouse = (type, dx, dy) => call('Input.dispatchMouseEvent', {
    type, x: Math.round(rect.x + rect.width * 0.636) + dx, y: Math.round(rect.y + rect.height * 0.65) + dy,
    button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1,
  });
  await mouse('mousePressed', 0, 0);
  await mouse('mouseMoved', 20, 0);
  assert.equal(await guides(), 'held');
  await mouse('mouseMoved', 0, -82);
  assert.equal(await guides(), 'held');
  await mouse('mouseReleased', 0, 0);
  await showSetting(7122);
  await click('setting-7122');
  await close('preferences');
  await hover(0.645, 0.65);
  assert.equal(await guides(), 'XYZ', 'Disabling the face limit restores all three axes');
  await showSetting(7122);
  await click('setting-7122');
  await close('preferences');
  console.log('PASS: Right cell face selection, locked ring and three-axis override');
}

// With both guides off, a changed canvas while held must be the actual cell.
async function testLiveTurns(positions) {
  const scene = '#gameBoards .scene', tray = '#gameBoards .tray canvas';
  const rest = "!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')";
  const original = await positions('moving');
  const frames = (selector) => evaluate(`new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(document.querySelector('${selector}').toDataURL()))))`);
  async function pressAt(selector, u, v) {
    const r = await evaluate(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
    const x = Math.round(r.x + r.width * u), y = Math.round(r.y + r.height * v);
    const mouse = (type, dy = 0) => call('Input.dispatchMouseEvent', {
      type, x: x - Math.round(dy * 0.21), y: y + dy,
      button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1,
    });
    await mouse('mousePressed');
    return { move: (dy) => mouse('mouseMoved', dy), release: (dy) => mouse('mouseReleased', dy) };
  }
  await editSetting(7024);
  await showSetting(7051);
  for (const id of [7051, 7052]) await click('setting-' + id);
  await showSetting(7120);
  await check("document.querySelector('#setting-7120').value==='28' && document.querySelector('#setting-7121').value==='28'",
    'Both snap angles default to 28 degrees');
  await close('preferences');
  const physical = await frames(scene);
  // Start inside the Outer slice. The visible Active marker extends
  // across its projected boundary with Left at the default camera angle.
  const grab = () => pressAt(scene, 0.19, 0.27);
  let pointer = await grab();
  await pointer.move(38);
  const small = await frames(scene);
  assert(small !== physical, 'A short drag moves the actual physical cell');
  await pointer.move(95);
  const large = await frames(scene);
  assert(large !== small && large !== physical, 'Held angle follows the cursor');
  await pointer.move(38);
  assert(await frames(scene) === small, 'Pulling back restores precisely the same partial turn');
  assert.deepEqual(await positions('moving'), original);
  await pointer.release(38);
  await wait(rest, 'Below-threshold drag settles back');
  assert(await frames(scene) === physical, 'Below-threshold release leaves the original mesh');
  await check("document.querySelector('#gameUndo').disabled", 'Rollback has no history');
  pointer = await grab();
  await pointer.move(95);
  await chord('Escape');
  await pointer.release(95);
  await wait(rest, 'Escape cancels the captured turn');
  assert.deepEqual(await positions('moving'), original);
  await showSetting(7120);
  await set('setting-7120', 85);
  await close('preferences');
  pointer = await grab();
  await pointer.move(95);
  await pointer.release(95);
  await wait(rest, 'Configured higher snap angle rejects the same drag');
  assert.deepEqual(await positions('moving'), original);
  await showSetting(7120);
  await set('setting-7120', 28);
  await close('preferences');
  pointer = await grab();
  await pointer.move(95);
  assert(await frames(scene) === large, 'Snap setting leaves drag sensitivity unchanged');
  // Sample the first published canvas after release. The partial pose must
  // be handed directly to the animation, with no frame of the start pose.
  await evaluate(`(() => {
    const c=document.querySelector('#gameBoards .scene'), ctx=c.getContext('2d'), draw=ctx.drawImage;
    ctx.drawImage=function(...args) {
      draw.apply(this,args);
      delete ctx.drawImage;
      window.firstSnap=c.toDataURL();
    };
  })()`);
  await pointer.release(95);
  assert.deepEqual(await positions('moving'), [13, 31, 45, 75]);
  await wait(rest, 'Above-threshold drag lands on the intended permutation');
  assert(await evaluate('window.firstSnap') === large, 'Snap continues from the last preview');
  await evaluate('delete window.firstSnap');
  await click('gameUndo');
  await set('gameBlend', 1000);
  for (const [selector, u, v] of [[scene, 0.5, 0.21], [tray, 0.25, 0.33]]) {
    const before = await frames(selector);
    pointer = await pressAt(selector, u, v);
    await pointer.move(24);
    assert(await frames(selector) !== before, 'Projected cell or +W inset follows a held pointer');
    await pointer.move(0);
    await pointer.release(0);
    assert(await frames(selector) === before, 'Returning to the starting point restores every sticker');
    assert.deepEqual(await positions('moving'), original);
  }
  await set('gameBlend', 0);
  await showSetting(7051);
  for (const id of [7051, 7052]) await click('setting-' + id);
  await close('preferences');
  await editSetting(7024);
  console.log('PASS: live physical, projection and +W drag, return, cancellation, threshold setting and snap');
}

// The I practice deal has one movable +W unit. The same physical drag,
// keyboard grip and inset touch can be checked against a known footprint.
async function testGameViews(positions) {
  await resize(1440, 900);
  const original = await positions('moving');
  const clean = "!document.querySelector('#gameBoards .retryFrame, #gameBoards [aria-busy]')";
  const scene = '#gameBoards .scene';
  const tray = '#gameBoards .tray canvas';
  const drawn = (selector) => `(() => {
    const c=document.querySelector('${selector}');
    return c && c.offsetWidth && c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x);
  })()`;
  await check(`${drawn(scene)} && ${drawn('#gameCurrent canvas')} &&
    document.querySelectorAll('#gameNext canvas').length===5`, 'Physical and queue meshes have pixels');
  await labelsFit('#gameBoards .cellLabels');
  await testCellSurfaces();
  await testFaceTurns();
  await testLiveTurns(positions);
  // Isolate mesh and pick ownership at an overlapping position. The live
  // release, clear and reconstruction sequence runs in testGameResolution.
  await check(`(async()=>{
    const {gameScene}=await import('./view/game-scene.mjs');
    const {newGame}=await import('./core/game/commands.mjs');
    const {cameras,stickerScene,basis}=await import('./view/geometry.mjs');
    const {gameDefaults}=await import('./ui/startup-defaults.mjs');
    const {paint}=await import('./view/paint.mjs');
    const {marksFor}=await import('./view/game-grid.mjs');
    const settings=gameDefaults();
    settings.released.modelShape='gameboy';
    const style={...settings.stack,...settings,profiles:settings,cull:false,markers:false};
    const cam=cameras(style),canvas=document.createElement('canvas');
    const state={...newGame({shapeRule:'intrinsic',pool:[12],seed:307}).state,
      stack:[{id:41,letter:'I',kind:'I',positions:[31,57,66,75]}],
      released:[{id:29,letter:'T',positions:[2,3]}]};
    const pose=gameScene(state);
    const game={settings,field:'combined',marks:marksFor({state,choices:[]}),axis:3,side:1};
    for(const fraction of [0,0.45,1]){
      const items=fraction ? stickerScene(pose,fraction,cam,style).items : pose.items.map(t=>({...t}));
      const draw=bulkGrid=>paint(canvas,fraction?basis:cam.physical,items.map(t=>({...t})),pose.links,{
        style:{...style,bulkGrid},game,fraction,selected:null,rect:{width:480,height:360}
      });
      const hits=draw(true), before=canvas.toDataURL();
      if (draw(false).length!==hits.length || (canvas.toDataURL()!==before)!==(fraction===0)) return false;
      const owners=new Set(hits.filter(h=>h.t.source===31).map(h=>h.t.layer));
      if(!owners.has('stack') || !owners.has('active') || !hits.some(h=>h.t.owner==='released/29'))return false;
    }
    return true;
  })()`, 'Stack, Released and overlapping Active units keep independent meshes and hit regions');

  await showSetting(4018);
  await check(`document.querySelector('#setting-4018').value==='solids' &&
    document.querySelector('label[for=setting-4018] .sid').title.includes('4018')`, 'Active model setting');
  await set('setting-4018', 'blocks');
  await showSetting(5018);
  await set('setting-5018', 'gameboy');
  await showSetting(6018);
  await check("document.querySelector('#setting-6018').value==='angular'", 'Independent Stack model');
  await showSetting(4018);
  await check("document.querySelector('#setting-4018').value==='blocks'", 'Independent Active model');
  await set('setting-4018', 'solids');
  await showSetting(5018);
  await check("document.querySelector('#setting-5018').value==='gameboy'", 'Independent Released model');
  await showSetting(4079);
  await check(`document.querySelectorAll('#controls .solidGrid button').length===8 &&
    document.querySelector('#setting-4079').getAttribute('aria-pressed')==='true' &&
    document.querySelector('#setting-4079').textContent==='I'`, 'Resolve I by its solid ID');
  await showSetting(6109);
  await check(`document.querySelectorAll('#controls .paletteGrid button').length===8 &&
    document.querySelector('#setting-6102').textContent==='J/L' &&
    document.querySelector('#setting-6104').textContent==='S/Z' &&
    document.querySelector('#setting-6109').textContent==='I'`, 'One palette entry per planar family');
  await click('evenPalette');
  await click('undoPalette');
  await showSetting(7012);
  for (const plane of ['XZ', 'XW', 'YZ', 'YW', 'ZW', 'XY']) {
    await set('setting-7012', plane);
    assert.deepEqual(await positions('moving'), original);
    await check(`document.querySelector('#gameMap .mapAxis').textContent==='${plane}' &&
      new Set([...document.querySelectorAll('#gameMap .slot')].map(el=>el.dataset.position)).size===80`,
      'Map plane ' + plane);
  }
  await showSetting(7104);
  await click('setting-7104');
  await evaluate("document.querySelector('#find').focus()");
  await chord('KeyV','KeyI');
  await chord('KeyH');
  await check("document.querySelector('#gameUndo').disabled", 'Keyboard focus belongs to settings');
  await showSetting(8102);
  await check("document.querySelector('#preferences').open && document.activeElement.id==='setting-8102'",
    'Game rule search focuses the actual priority selector');
  await tap('label[for=setting-8102] .sid');
  await check("document.querySelector('#controls .setting small').textContent.includes('8102')", 'Rule help ID');
  await tap('#preferences [data-close]');

  await set('gameGrip', 'Gyro-Right', 'change');
  assert.notDeepEqual(await positions('moving'), original);
  await check("document.querySelector('#gameMoves').textContent==='0'", 'Shared regrip is free');
  await click('gameUndo');
  await chord('KeyV', 'KeyI');
  assert.deepEqual(await positions('moving'), [13, 31, 45, 57]);
  await click('gameUndo');
  async function dragOn(selector, u, v, touch = false) {
    const r = await evaluate(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
    const x = Math.round(r.x + u * r.width), y = Math.round(r.y + v * r.height);
    if (touch) {
      await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 14, y: y + 66 }] });
      await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await call('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 20, y: y + 95, button: 'left', buttons: 1 });
      await call('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x - 20, y: y + 95, button: 'left', clickCount: 1 });
    }
  }
  await dragOn(scene, 0.19, 0.27);
  const twisted = await positions('moving');
  assert.deepEqual(twisted, [13, 31, 45, 75]);
  await click('gameUndo');
  await set('gameBlend', 475);
  await check(`${clean} && ${drawn(scene)}`, 'Intermediate fold is visible');
  await screenshot('gameFold');
  await click('gameProjection');
  await check(drawn(tray), 'Outer tray is drawn');
  await dragOn(tray, 0.25, 0.33, true);
  assert.deepEqual(await positions('moving'), twisted, 'Touch on +W matches Physical drag');
  await click('gameUndo');
  await dragOn(scene, 0.5, 0.21);
  assert.notDeepEqual(await positions('moving'), original, 'Projected sticker drag');
  await click('gameUndo');
  await chord('Digit2', 'KeyF', 'KeyI');
  assert.deepEqual(await positions('moving'), [13, 37, 51, 57], 'Middle grip turns once');
  await click('gameUndo');
  await chord('Digit1', 'Digit2', 'KeyD', 'KeyI');
  await check("document.querySelector('#gameMoves').textContent==='1'", 'Wide grip is one move');
  await click('gameUndo');
  await editSetting(7006);
  await check(`document.querySelectorAll('#gameBoards .scene').length===2 &&
    ${drawn('#gameBoards [data-field=active] .tray canvas')} &&
    ${drawn('#gameBoards [data-field=stack] .tray canvas')}`, 'Both split fields own a +W inset');
  await screenshot('gameSplit');
  await resize(320, 568);
  await checkGameHud('Split projection and full queue on a short phone');
  await labelsFit('#gameBoards [data-field=active] .cellLabels');
  await labelsFit('#gameBoards [data-field=stack] .cellLabels');
  await editSetting(7025);
  await resize(320, 740);
  await checkGameHud('Split projection with compact HUD');
  await check(`document.documentElement.scrollWidth<=innerWidth && ${clean} &&
    [...document.querySelectorAll('#gameBoards .scene')].every(c=>c.offsetWidth && c.offsetHeight)`,
    'Expanded split projection fits at 320 px');
  await showSetting(4018);
  await check("document.querySelector('#controls').scrollWidth<=document.querySelector('#controls').clientWidth+1",
    'Game settings fit at 320 px');
  await close('preferences');
  await resize(1440, 900);
  await editSetting(7025);
  await editSetting(7006);

  await showSetting(7023);
  // Inject a staging failure before presentation. Keep both visible images
  // and offer a retry, just as in a temporarily lost canvas context.
  await check(`(() => {
    const frames=()=>[...document.querySelectorAll('#gameBoards canvas')].map(c=>c.toDataURL()).join();
    const before=frames(), proto=CanvasRenderingContext2D.prototype;
    const clear=proto.clearRect;
    let failed=false;
    try {
      proto.clearRect=function(...args){
        if (!this.canvas.isConnected && !failed) {
          failed=true;
          throw Error('Simulated game frame loss');
        }
        return clear.apply(this,args);
      };
      document.querySelector('#setting-7023').click();
      return failed && before===frames() && !!document.querySelector('#gameBoards .retryFrame');
    } finally {proto.clearRect=clear}
  })()`, 'Failed frame retains the board and +W');
  await close('preferences');
  await tap('#gameBoards .retryFrame');
  await wait(clean, 'game frame retry');
  await editSetting(7023);
  await showSetting(7104);
  await click('setting-7104');
  await close('preferences');
  await check(`(() => {
    const buttons=document.querySelectorAll('#gamePlanes button');
    buttons[4].click();
    const pending=!!document.querySelector('#gameBoards [aria-busy]');
    document.querySelector('#gameUndo').click();
    return (pending || matchMedia('(prefers-reduced-motion: reduce)').matches) && ${clean};
  })()`, 'Undo cancels an in-flight turn');
  await click('gamePhysical');
  await click('gameLayers');
  await check(`!document.querySelector('#gameBoards .scene') && !document.querySelector('#gameMap').hidden`,
    'Map interrupts an animated fold');
  await click('gamePhysical');
  await wait(`document.querySelector('#gameBlend').value==='0' && ${clean}`, 'physical game restored');
  assert.deepEqual(await positions('moving'), original);
  console.log('PASS: game meshes, folds, grips, mouse, touch, +W, split fields, settings and interrupted frames');
}
async function testGameResolution(positions, turn) {
  await showSetting(8135);
  await check("document.activeElement.id==='setting-8135' && document.querySelector('#controls').dataset.route==='rules/release'",
    'Rule search opens the release page');
  await showSetting(8101);
  await click('gamePractice');
  await showSetting(8110);
  await click('setting-8110');
  await click('setting-8112');
  await check("document.querySelector('#gameStart').disabled && !document.querySelector('#gameRuleError').hidden",
    'At least one effective clear is required');
  await showSetting(8120);
  await check("document.querySelector('#setting-8122').disabled && document.querySelector('#gameStart').disabled",
    'Validation and middle slice dependencies persist across pages');
  await showSetting(8110);
  await click('setting-8110');
  await click('setting-8112');
  await showSetting(8120);
  await click('setting-8120');
  await check("document.querySelector('#setting-8123').disabled", 'Gravity dependencies');
  await click('setting-8120');
  await showSetting(8130);
  for (let i = 1; i <= 4; i++) await click('setting-813' + i);
  await check("document.querySelector('#gameStart').disabled", 'Cannot enable release without any sizes');
  await click('setting-8134');
  await click('setting-8140');
  await set('setting-8135', 'all');
  await check(`document.querySelector('#setting-8136').disabled && document.querySelector('#setting-8142').disabled &&
    document.querySelector('#setting-8141').disabled && document.querySelector('#setting-8141').checked`,
    'Release all and scattered settlement retain inactive preferences');
  await click('setting-8140');
  await set('setting-8135', 'piece');
  await resize(320, 740);
  await check(`document.querySelector('#preferences .scroll').scrollWidth <= document.querySelector('#preferences .scroll').clientWidth &&
    !document.querySelector('#gameStart').disabled`, 'Open rule sections fit at 320 px');
  await screenshot('releaseSetup');
  await click('gameStart');
  await turn(2, 1, 5);
  await turn(2, 2, 6);
  await turn(4, 3, 5);
  await checkGameHud('A released I leaves the queue accessible at 320 px');
  const piece = [31, 57, 66, 75];
  assert.deepEqual(await positions('fixed'), []);
  assert.deepEqual(await positions('released'), piece);
  await check(`document.querySelector('#gameReleaseCount').textContent === '1' &&
    document.querySelector('#gameReleased').title.includes('R1') &&
    document.querySelector('#gameScore').textContent === '100'`, 'One release after placement');
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'released I in Physical');
  await screenshot('releasedCompact');
  await resize(1440, 900);
  await click('gameHold');
  assert.deepEqual(await positions('released'), piece);
  await click('gameUndo');
  await turn(3, 1, 3);
  await check(`document.querySelector('#gameMessage.blocked')?.textContent.includes('R1') &&
    document.querySelectorAll('#gameMap .slot.blocked').length === 4`, 'Split I identifies the blocking group');
  await editSetting(7006);
  await set('gameBlend', 1000);
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'split released group in projection');
  await screenshot('releasedSplit');
  await click('gameUndo');
  assert.deepEqual(await positions('released'), piece);
  await check("!document.querySelector('#gameMessage.blocked')", 'Undo restores a valid released shape');
  await editSetting(7006);
  await set('gameBlend', 0);

  // Seven hooks fill +W. The fifth leaves one unit at 33, which slides to 59,
  // releases, then rejoins the Stack at 77 with the eighth placement.
  await showSetting(8101);
  await click('gamePractice');
  await set('setting-8101', 'extrinsic');
  await click('gameNone');
  await tap('#gamePool input[value="10"]');
  await click('gameStart');
  await click('gameLayers');
  async function turns(ids) {
    for (const id of ids) {
      const local = id >= 72 ? id - 72 : id;
      const middle = local >= 48;
      const axis = middle ? Math.floor((local - 48) / 6) : Math.floor(local / 12);
      const layer = middle ? 2 : local % 12 < 6 ? 1 : 3;
      await tap('#gameAxis button:nth-child(' + (axis + 1) + ')');
      await tap('#gameLayer button:nth-child(' + layer + ')');
      if (await evaluate("document.querySelector('#gameWide').checked") !== (id >= 72)) await click('gameWide');
      await tap('#gamePlanes button[data-turn="' + id + '"]');
    }
  }
  await turns([108, 98, 18, 74, 18, 81, 62, 7, 43, 93, 1, 57, 7, 1, 105, 77, 59, 48,
    0, 0, 76, 66, 1, 2, 94, 8, 6, 13, 21, 76]);
  assert.equal((await positions('fixed')).length, 24);
  await click('gameProjection');
  await set('gameBlend', 1000);
  await turns([1]);
  assert.deepEqual(await positions('fixed'), []);
  assert.deepEqual(await positions('released'), [59]);
  await check(`document.querySelector('#gameClears').textContent === '1' &&
    document.querySelector('#gameScore').textContent === '1200' &&
    document.querySelector('#gameRules').textContent.includes('+W') &&
    document.querySelector('#gameMessage').textContent.includes('1 released')`, 'One clear, fall and release');
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'clear and gravity playback in 4D');
  await screenshot('gameCleared4D');
  await click('gamePhysical');
  await set('gameBlend', 0);
  await turns([0, 110, 66, 15]);
  assert.deepEqual(await positions('released'), []);
  assert.deepEqual(await positions('fixed'), [0, 1, 2, 3, 77]);
  await check(`document.querySelector('#gameScore').textContent === '1300' &&
    document.querySelector('#gameReleased').hidden && document.querySelector('#gameCapacity').textContent === '5/80'`,
    'Rebuild and new lock settle together without scoring the fragment twice');
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'rebuilt Stack drawn');
  console.log('PASS: Game clear, gravity, release, split, undo and reconstruction in both views');
}

const readGameSave = () => evaluate("JSON.parse(localStorage.getItem('stack-it-up-4d.game'))");
async function confirmAction(selector, accept, expected) {
  const question = await evaluate(`(() => {
    let message;
    const original = window.confirm;
    window.confirm = text => { message = text; return ${accept}; };
    try { document.querySelector(${JSON.stringify(selector)}).click(); } finally { window.confirm = original; }
    return message;
  })()`);
  assert(question?.includes(expected), 'Expected ' + expected + ' for ' + selector + ', got ' + question);
}

async function testRuleWorkflow() {
  const before = await readGameSave();
  const stored = () => evaluate("localStorage.getItem('stack-it-up-4d.game.previous')");
  const backup = await stored();
  await confirmAction('#gameNew', false, 'Restart');
  await settingsPage('rules');
  await check("!document.querySelector('#gameSetup,#gameLive,#gameScienceTools') && document.querySelector('#gameStart').disabled",
    'One rule editor and no Apply for unchanged rules');
  await tap('#controls [data-route="rules/geometry"]');
  await check("document.querySelector('#setting-8101').disabled && document.querySelector('#setting-8104').disabled",
    'Geometry and seed are locked for the current game');
  await click('rule-new');
  const reloadGuard = "!window.dispatchEvent(new Event('beforeunload', { cancelable: true }))";
  assert.equal(await evaluate(reloadGuard), false, 'An untouched draft permits reload');
  await set('setting-8104', '42');
  assert.equal(await evaluate(reloadGuard), true, 'A changed draft guards reload');
  await evaluate("document.querySelector('#setting-8104').focus()");
  await tap('#settingDefault button');
  assert.equal(await evaluate(reloadGuard), false, 'Undoing the last draft change permits reload');
  await check("document.querySelector('#setting-8104').value==='' && !document.querySelector('#gameStart').disabled", 'Reset seed to random without starting');
  await set('setting-8104', '4294967296');
  await check("document.querySelector('#gameStart').disabled && document.querySelector('#gameRuleError').textContent.includes('seed')",
    'Out-of-range seed blocks Start');
  await set('setting-8104', '0');
  await click('setting-8107');
  await showSetting(8114);
  await check("document.querySelector('#setting-8112').closest('.setting').hidden && !document.querySelector('#setting-8114').disabled",
    'New game draft retains the core between pages');
  await click('setting-8114');
  await showSetting(8150);
  await click('setting-8150');
  await click('setting-8151');
  await click('setting-8152');
  await check("!document.querySelector('#setting-8154').disabled", 'Banding enables early lock');
  await click('setting-8159');
  await check("document.querySelector('#setting-8160').disabled", 'Scattered settlement disables shared cell');
  await showSetting(8130);
  await check("document.querySelector('#setting-8130').disabled && !!document.querySelector('.settingDependency button')",
    'Classic schedule supersedes standard releases');
  await confirmAction('#rule-current', false, 'Discard');
  await confirmAction('#preferences [data-close]', false, 'Discard');
  await confirmAction('#settingsPath [data-route=""]', false, 'Discard');
  await showSetting(8104);
  await check("document.querySelector('#setting-8104').value==='0'", 'Rejected exits keep the entire draft');
  await confirmAction('#rule-current', true, 'Discard');
  await showSetting(8108);
  await click('setting-8108');
  await set('find', '#8101');
  await confirmAction('[data-hit="8101"]', false, 'Discard');
  await chord('Escape');
  await check("document.querySelector('#setting-8108').checked && !document.querySelector('#gameStart').disabled",
    'Setup search respects the live draft');
  await confirmAction('#settingsPath [data-route=""]', true, 'Discard');
  await tap('#controls [data-route="current"]');
  await tap('#controls [data-route="current/game"]');
  await check("!document.querySelector('#gameEditors')", 'Draft For Science cannot authorize replacement');
  assert.deepEqual(await readGameSave(), before);
  assert.equal(await stored(), backup, 'Browsing and cancellation leave the recovery copy alone');
  await showSetting(8108);
  await click('setting-8108');
  await click('setting-8109');
  await click('gameStart');
  const applied = await readGameSave();
  assert.deepEqual(applied.state.queue, before.state.queue);
  assert.equal(applied.state.rng, before.state.rng);
  assert(applied.state.rules.science && applied.state.rules.chooseNext);
  await settingsPage('current/game');
  await check("document.querySelectorAll('#gameEditors select').length === 3", 'Three authorized Science slots');
  await resize(320, 568);
  await screenshot('science320');
  await check("document.querySelector('#controls').scrollWidth<=document.querySelector('#controls').clientWidth+1", 'Science controls fit portrait');
  await set('gameEdit-held', 2, 'change');
  await confirmAction('#preferences [data-close]', false, 'Discard');
  await click('gameSet-held');
  assert.equal((await readGameSave()).state.held, 2);
  const next = before.state.queue[1] === 2 ? 1 : 2;
  await set('gameEdit-next', next, 'change');
  await click('gameSet-next');
  assert.equal((await readGameSave()).state.queue[1], next);
  const build = before.state.queue[0] === 2 ? 1 : 2;
  await set('gameEdit-current', build, 'change');
  await click('gameSet-current');
  assert.equal((await readGameSave()).state.queue[0], build);
  await tap('#preferences [data-close]');
  for (let n = 0; n < 4; n++) await click('gameUndo');
  assert.deepEqual(await readGameSave(), before, 'One undo per replacement and one for the live rules');
  await resize(568, 320);
  await settingsPage('rules');
  await click('rule-new');
  await tap('#controls [data-route="rules/geometry"]');
  await check(`document.querySelector('#preferences .scroll').clientHeight>45 &&
    document.querySelector('#controls').scrollWidth<=document.querySelector('#controls').clientWidth+1 &&
    (${onScreen})(document.querySelector('#gameStart'))`, 'Rule navigation and actions fit landscape');
  await screenshot('rulesLandscape');
  await tap('#preferences [data-close]');
  await resize(1440, 900);
  console.log('PASS: rule drafts, guards, shared search, pending edits, live Apply, For Science and undo');
}

async function testGame() {
  await wait("document.querySelectorAll('#gameMap .slot').length === 80", 'sparse game on the Pages route');
  await check(
    `document.querySelector('#mode').value === 'game' && !document.querySelector('#boards .viewport') &&
    !localStorage.getItem('packing-studio-4d.v1') && document.querySelectorAll('#gameNext li').length === 5`,
    'Game starts without mounting or saving a complete packing',
  );
  const positions = (cls) => evaluate(
    `Array.from(document.querySelectorAll('#gameMap .slot.${cls}'), e => Number(e.dataset.position)).sort((a,b) => a-b)`,
  );
  const active = await positions('moving');
  await testSettingsBrowser();
  await testGameHud();
  await testGameBulkGrid();
  await testRuleWorkflow();
  await chord('KeyH');
  await check("document.querySelector('#gameHold').disabled", 'Hold is used');
  await press('KeyZ', true, 2);
  await press('KeyZ', false, 2);
  assert.deepEqual(await positions('moving'), active);
  await check("!document.querySelector('#gameHold').disabled", 'Undo restores Hold');
  await showSetting(8101);
  await check(`[...document.querySelectorAll('#gamePool input:checked')].map(el=>el.value).join()==='1,2,10,11,7,8,9' &&
    document.querySelectorAll('#gamePool input').length===8 && !document.querySelector('#setting-8106').checked`,
    'Seven default draws and one optional I');
  await click('gameNone');
  await check(
    `document.querySelector('#gameStart').disabled && document.querySelector('#gamePool input[value="12"]').disabled &&
    document.querySelector('#setting-8106').disabled`, 'Empty bag, screws and Extrinsic I are disabled',
  );
  await click('gamePractice');
  await confirmAction('#gameDraftCancel', true, 'Discard');
  await check("document.querySelector('#controls').dataset.route===''",'Cancel returns to Home');
  await tap('#preferences [data-close]');
  assert.deepEqual(await positions('moving'), active, 'Cancelled draft preserves Active');
  await showSetting(8101);
  await click('gameNone');
  await tap('#gamePool input[value="10"]');
  await tap('#gamePool input[value="9"]');
  await set('setting-8104', 15);
  await click('setting-8106');
  await screenshot('screwSetup');
  await resize(320, 740);
  await check(`document.querySelector('#preferences .scroll').scrollWidth<=document.querySelector('#preferences .scroll').clientWidth &&
    document.querySelector('label[for=setting-8106] .sid').title.includes('8106')`, 'Either-hand setup fits at 320 px');
  await screenshot('screwSetupCompact');
  await click('gameStart');
  await check(`document.querySelector('#gameCurrent').textContent.includes('Either screw') &&
    document.querySelector('#gameMessage').textContent.includes('Form either screw') &&
    document.querySelectorAll('#gameCurrent canvas').length===2 &&
    document.documentElement.scrollWidth<=innerWidth`, 'Both screw hands in Build at 320 px');
  await screenshot('screwCompact');
  await resize(1440, 900);
  await click('gameHold');
  await check(`document.querySelector('#gameHeld').textContent.includes('Either screw') &&
    document.querySelectorAll('#gameHeld canvas').length===2`, 'Either-hand Hold preview');
  await click('gameUndo');
  await turn(1, 3, 4);
  await turn(4, 1, 1);
  await turn(3, 2, 5);
  await check("document.querySelector('#gameMessage').textContent.includes('Right screw')",
    'A left draw accepts and records a built right screw');
  await check(`[...document.querySelectorAll('#gameCurrent [data-piece]')].map(s=>s.dataset.piece).join('')==='JL' &&
    document.querySelectorAll('#gameCurrent canvas').length===2`, 'Combined J/L previews both orientations');
  await turn(2, 1, 1);
  await turn(1, 3, 1);
  await turn(1, 2, 5);
  assert.deepEqual(await positions('fixed'), [0, 3, 4, 5, 7, 13, 14, 16]);
  await check(`document.querySelector('#gameScore').textContent==='200' &&
    document.querySelector('#gameMessage').textContent.includes('J/L')`, 'Hook in the screw crook locks on turn six');
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'Screw and hook rendered');
  await screenshot('screwCrook');
  await showSetting(8101);
  await check("document.querySelector('#setting-8106').checked", 'Either screw hand remains selected');
  await click('gameDefaults');
  await click('gamePractice');
  await click('gameStart');
  assert.deepEqual(await positions('moving'), [13, 31, 45, 69]);
  await testGameViews(positions);
  await click('gameAim');
  assert.equal((await positions('target')).length, 4);
  await click('gameNextFit');
  await screenshot('game');
  await resize(320, 740);
  const fitsWidth = 'document.documentElement.scrollWidth <= innerWidth';
  await check(fitsWidth, 'Game fits at 320 px');
  await screenshot('gameCompact');
  await showSetting(8101);
  await check("document.querySelector('#preferences .scroll').scrollWidth <= document.querySelector('#preferences .scroll').clientWidth",
    'New game fits at 320 px');
  await tap('#preferences [data-close]');
  await resize(1440, 900);
  const count = await evaluate(`(() => {
    const ids = new Set();
    for (const axis of document.querySelectorAll('#gameAxis button')) {
      axis.click();
      for (const layer of document.querySelectorAll('#gameLayer button')) {
        layer.click();
        const wide = document.querySelector('#gameWide');
        for (let k = 0; k < (wide.disabled ? 1 : 2); k++) {
          for (const turn of document.querySelectorAll('#gamePlanes button')) ids.add(turn.dataset.turn);
          if (!wide.disabled) wide.click();
        }
      }
    }
    return ids.size;
  })()`);
  assert.equal(count, 120, 'all directed layer turns available');
  async function turn(axis, layer, key) {
    await tap('#gameAxis button:nth-child(' + axis + ')');
    await tap('#gameLayer button:nth-child(' + layer + ')');
    await tap('#gamePlanes button:nth-child(' + key + ')');
  }
  await turn(2, 1, 5);
  await turn(2, 2, 6);
  await turn(4, 3, 5);
  assert.deepEqual(await positions('fixed'), [31, 57, 66, 75]);
  await check(
    `document.querySelector('#gameScore').textContent === '100' && document.querySelector('#gameUndo').disabled &&
    !document.querySelector('#gameHold').disabled && !document.querySelector('#gameMap .target')`,
    'The I locks exactly once and clears the old guide',
  );
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'I locks in Physical');
  await editSetting(7006);
  await screenshot('gameLocked');
  await set('gameBlend', 1000);
  await check(`document.querySelectorAll('#gameBoards .tray:not([hidden])').length===2 &&
    !document.querySelector('#gameBoards .retryFrame')`, 'Projected Stack and Active after the lock');
  await screenshot('gameLockedProjection');
  await set('gameBlend', 550);
  await editSetting(7006);
  await check("!document.querySelector('#gameBoards .retryFrame')", 'Combined fold after the lock');
  await set('gameBlend', 0);
  assert.deepEqual(await positions('fixed'), [31, 57, 66, 75]);
  // Each Intrinsic I consumes two of the eight 1C positions. Finish the
  // practice bag so top-out is checked on a sparse board with many gaps.
  for (const step of [
    [1, 3, 4], [4, 3, 1], [1, 1, 3],
    [1, 1, 4], [2, 1, 4], [1, 3, 3],
    [2, 1, 6], [4, 1, 5], [2, 3, 5],
  ]) await turn(...step);
  assert.equal((await positions('fixed')).length, 16);
  assert.deepEqual(await positions('moving'), []);
  await check(
    `document.querySelector('#gameScore').textContent === '400' && document.querySelector('#gameHold').disabled &&
    document.querySelector('#gameCapacity').textContent === '16/80' && document.querySelector('#gameAimText').textContent.includes('1C') &&
    document.querySelector('#gameMessage').textContent.includes('Top out')`,
    'No fifth I can fit, even with 64 free positions',
  );
  await wait("!document.querySelector('#gameBoards [aria-busy], #gameBoards .retryFrame')", 'final Stack drawn at top-out');
  await checkGameHud('Queue stays visible at top-out');
  await screenshot('gameOver');

  // A one-ticket bag and seed 307 give the ordered T used by the offline study.
  await confirmAction('#gameAgain', false, 'Restart');
  await showSetting(8102);
  await check("document.querySelector('#gameStart').disabled && document.querySelector('#gameRuleError').textContent.includes('ended')", 'Live edits locked at top-out');
  await tap('#preferences [data-close]');
  const ended = await readGameSave();
  await confirmAction('#gameAgain', true, 'Restart');
  const restarted = await readGameSave();
  assert.deepEqual(restarted.state.rules, ended.state.rules);
  assert.equal(restarted.state.score, 0);
  assert.equal(restarted.state.over, false);
  await check("document.querySelector('#gameUndo').disabled && document.querySelector('#gameAgain').hidden", 'Confirmed restart resets an ended game');
  await showSetting(8101);
  await set('setting-8101', 'extrinsic');
  await click('gameNone');
  await tap('#gamePool input[value="2"]');
  await set('setting-8104', 307);
  await click('gameStart');
  await turn(1, 3, 5);
  await turn(4, 1, 3);
  await turn(3, 1, 2);
  await turn(2, 2, 5);
  await turn(3, 3, 3);
  await check("!document.querySelector('#gameChoose').hidden", 'A tie still allows turns');
  await editSetting(7025);
  await click('gameChoose');
  const pendingGame = await readGameSave();
  await showSetting(8108);
  await check("document.querySelector('#gameStart').disabled && document.querySelector('#gameRuleError').textContent.includes('placement')", 'Pending choices block live edits');
  await tap('#preferences [data-close]');
  assert.deepEqual(await readGameSave(), pendingGame);
  await checkGameHud('Queue stays visible during a compact placement choice');
  await check(`(${onScreen})(document.querySelector('#gameConfirm'))`, 'Compact HUD keeps placement actions accessible');
  await editSetting(7025);
  await tap('#gameChoices button:nth-child(2)');
  const wanted = await positions('target');
  assert.equal(wanted.length, 4);
  for (const fold of [450, 1000, 0]) {
    await set('gameBlend', fold);
    assert.deepEqual(await positions('target'), wanted);
    await check("!document.querySelector('#gameBoards .retryFrame')", 'Pending choice survives folding');
  }
  await screenshot('gameChoice');
  await set('mode', 'explorer', 'change');
  await wait("document.querySelectorAll('#owners button').length === 20", 'deferred packing initialization');
  await delay(240);
  const saved = "localStorage.getItem('packing-studio-4d.v1')";
  const packing = await evaluate(saved);
  await set('mode', 'game', 'change');
  assert.deepEqual(await positions('target'), wanted);
  await click('gameConfirm');
  assert.deepEqual(await positions('fixed'), wanted);
  await testGameResolution(positions, turn);
  await delay(180);
  assert.equal(await evaluate(saved), packing, 'Game leaves the packing save intact');
  await set('mode', 'explorer', 'change');
  console.log('PASS: Game bags, Hold, undo, fit guide, all turns, I lock, T choice and workspace isolation');
}
try {
  const { targetId } = await call('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await call('Target.attachToTarget', { targetId, flatten: true }));
  await call('Runtime.enable');
  await call('Page.enable');
  if (process.env.STUDIO_PIPE) await call('Fetch.enable', { patterns: [{ urlPattern: base + '*' }] });
  await resize(1440, 900);
  const page = await call('Page.navigate', { url: base + '#game' });
  assert(!page.errorText, page.errorText);
  await testGame();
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
  await showSetting(118);
  const wasHighlighted = await evaluate("document.getElementById('setting-118').checked");
  await click('setting-118');
  assert.notEqual(await evaluate("document.getElementById('setting-118').checked"), wasHighlighted);
  await check(
    "document.getElementById('demoPause').textContent==='Resume'",
    'Toggle highlighting without interrupting Demo',
  );
  await click('setting-118');
  await close('preferences');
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
  await testDemoModes();
  await set('blend', 0);
  await tap('[data-tab="view"]');
  await showSetting(1054);
  await checkBulkToggle('setting-1054', '#boards .scene');
  await close('preferences');
  await tap('[data-tab="pieces"]');
  await testPiecePresentation();
  await referenceProjection();
  if (!startup.explorer.cellLabels) await editSetting(1023);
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
  await editSetting(1023);
  await check(
    "!document.querySelector('.cellLabels')",
    'Disable Explorer labels',
  );
  await dragPiece('.viewport:first-child .scene', 'projected drag');
  await dragPiece('.viewport:first-child .tray canvas', 'outer tray drag');
  await check("!document.querySelector('.tray').hidden", 'missing +W cell');
  await tap('[data-tab="view"]');
  const changedDistance = startup.target.distance === 12 ? 13 : 12;
  await showSetting(1023);
  await check("!document.getElementById('setting-1023').checked", 'Explorer labels stay disabled');
  await click('setting-1023');
  await showSetting(1030);
  await set('setting-1030', changedDistance);
  await set('setting-1034', 15);
  await close('preferences');
  await screenshot('view');
  await click('layers');
  await check(
    "!document.querySelector('.cellLabels')",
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
  await showSetting(104);
  await click('setting-104');
  await showSetting(107);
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
  await editSetting(1003, 'ghost');
  await editSetting(1023);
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
  await showSetting(1003);
  await screenshot('settings');
  await check("document.getElementById('setting-1003').value==='ghost'", 'reload selection preference');
  await check(
    "!document.getElementById('setting-1023').checked && !document.querySelector('.cellLabels')",
    'Reload saved cell label preference',
  );
  await showSetting(1030);
  await check(
    `document.getElementById('setting-1030').valueAsNumber===${changedDistance}`,
    'reload projection preference',
  );
  await showSetting(3030);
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
  if (!startup.target.cellLabels) await editSetting(3023);
  if (!startup.start.cellLabels) await editSetting(2023);
  await set('blend', 0);
  await testSolverBulkGrid();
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
  await editSetting(3023);
  await check(
    "!document.querySelector('.viewport:last-child .cellLabels') && document.querySelector('.viewport:first-child .highlight')?.dataset.cell==='Up'",
    'Disable only Target B labels',
  );
  await editSetting(3023);
  await check(
    "!document.querySelector('.viewport:last-child .cellLabels .highlight')",
    'Hiding B labels clears its pin',
  );
  await editSetting(2023);
  await check(
    "!document.querySelector('.viewport:first-child .cellLabels') && document.querySelector('.viewport:last-child .cellLabels')",
    'Disable only Start A labels',
  );
  await editSetting(2023);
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
    "document.getElementById('settings').offsetWidth>0",
    'Settings available on mobile Start A',
  );
  await labelsFit();
  await editSetting(2023);
  await check("!document.querySelector('.viewport:first-child .cellLabels')", 'Disable mobile A labels');
  await editSetting(2023);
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
  await resetAppearance();
  await referenceProjection();
  await click('reset');
  await click('physical');
  await settingsPage('appearance/packing/explorer/palette');
  await resize(320, 820);
  await screenshot('palette320');
  const noOverflow =
    "Array.from(document.querySelectorAll('#preferences,#preferences .scroll,#controls')).every(x=>x.scrollWidth<=x.clientWidth+1)";
  await check(noOverflow, 'Palette horizontal scroll at 320');
  await showSetting(1040);
  await check(noOverflow, 'Outlines horizontal scroll at 320');
  await showSetting(1018);
  await set('setting-1018', 'angular');
  await check(noOverflow, 'Models horizontal scroll at 320');
  await screenshot('models320');
  await set('setting-1018', 'solids');
  await check(noOverflow, 'Balls & Solids horizontal scroll at 320');
  await set('setting-1018', 'blocks');
  await showSetting(1001);
  await resize(1440, 900);
  await screenshot('palette');
  await check("document.querySelectorAll('.paletteGrid button').length===20", 'twenty editable swatches');
  const oldColor = await evaluate("document.querySelector('#colorWell').value");
  await set('colorWell', '#aa1100');
  await set('colorWell', '#bb2200');
  await check("document.querySelector('.palettePick .hex').value==='#bb2200' && document.querySelector('#setting-1001').value==='custom'",
    'Live color updates before the picker closes');
  await set('colorWell', '#bb2200', 'change');
  await click('undoPalette');
  assert.equal(await evaluate("document.querySelector('#colorWell').value"), oldColor, 'Picker drag uses one Undo');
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
  await settingsPage('appearance/packing/explorer/models');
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
  await settingsPage('appearance/packing/explorer/outlines');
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
  await settingsPage('appearance/packing/explorer/outlines');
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
  await settingsPage('appearance/packing/explorer/models');
  await set('setting-1011', 0);
  await close('preferences');
  await screenshot('outlineOnly');
  assert((await inkPixels()) > 100, 'zero model opacity still shows outlines');
  await click('projection');
  await showSetting(1030);
  await set('setting-1031', 2.5);
  await set('setting-1032', 100);
  const cellPerimeters = await inkPixels();
  await showSetting(1040);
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
  await settingsPage('appearance/packing/explorer/models');
  await check(
    "document.getElementById('setting-1018').value==='angular'&&document.getElementById('setting-1022').value==='23'",
    'Tengen settings saved',
  );
  await showSetting(1001);
  await check("document.getElementById('setting-1001').value==='custom'", 'custom palette saved');
  const paletteValues =
    "Array.from(document.querySelectorAll('.paletteGrid button'),el=>el.style.getPropertyValue('--swatch'))";
  const explorerPalette = await evaluate(paletteValues);
  await showSetting(1040);
  await check(
    "document.getElementById('setting-1040').checked&&document.getElementById('setting-1043').value==='#ff0099'",
    'outline settings saved',
  );
  await showSetting(3040);
  await check("!document.getElementById('setting-3040').checked", 'B unaffected by Explorer settings');
  await showSetting(3001);
  await tap('.paletteSources button[data-source=explorer]');
  await check("document.getElementById('setting-3001').value==='custom'", 'B received a custom palette');
  assert.deepEqual(await evaluate(paletteValues), explorerPalette, 'copy all twenty Explorer swatches to B');
  await click('undoPalette');
  await check("document.getElementById('setting-3001').value==='studio'", 'restore B palette after copy');
  await close('preferences');
  await resetAppearance();
  await referenceProjection();
  await click('physical');
  await settingsPage('appearance/packing/explorer/models');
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
  await showSetting(2018);
  await set('setting-2018', 'angular');
  await showSetting(2040);
  await click('setting-2040');
  await click('setting-2046');
  await click('setting-2047');
  await showSetting(3018);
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
  await showSetting(2023);
  if (await evaluate("document.getElementById('setting-2023').checked")) await click('setting-2023');
  await showSetting(3023);
  if (!(await evaluate("document.getElementById('setting-3023').checked"))) await click('setting-3023');
  await close('preferences');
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
  await testPainterTargets();
  await testSmartcube();
  const savedGame = await readGameSave();
  await call('Page.navigate', { url: base + '?direct=paint#paint' });
  await wait("location.search==='?direct=paint' && !!document.querySelector('#painter .scene')", 'Direct Painter entry');
  await showSetting(8123);
  await check("document.querySelector('.ruleReference.match')?.textContent.includes('8123') && !document.querySelector('#gameStart, #gameMap .slot, #boards .viewport')",
    'Other modes can inspect game rules without initializing Game or packings');
  await tap('#preferences [data-close]');
  assert.deepEqual(await readGameSave(), savedGame);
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
