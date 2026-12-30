import { $, mountIcons } from './icons.mjs';
import { signed } from '../core/moves.mjs';
import { identity, axisAngle, multiply } from '../input/cube-math.mjs';
import { tuningGroups } from '../input/smartcube-tuning.mjs';
import { motionSample } from '../input/cell-controller.mjs';
import { mountGyroMonitor } from './gyro-monitor.mjs';

const historyKey = 'packing-studio-4d.bluetooth.macHistory';
const tuningKey = 'packing-studio-4d.bluetooth.controls.v1';
const macPattern = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/;
function savedAddresses() {
  try {
    const list = JSON.parse(localStorage.getItem(historyKey));
    if (Array.isArray(list)) return list.filter((mac) => typeof mac === 'string' && macPattern.test(mac));
  } catch { /* Private browsing can block storage. */ }
  return [];
}
function formatMac(input) {
  const hex = (value) => value.replace(/[^0-9a-f]/gi, '').toUpperCase().slice(0, 12);
  const digits = hex(input.value.slice(0, input.selectionStart)).length;
  input.value = hex(input.value).match(/.{1,2}/g)?.join(':') || '';
  const caret = digits + Math.floor(Math.max(0, digits - 1) / 2);
  input.setSelectionRange(caret, caret);
}

const phases = {
  idle: 'Disconnected', connecting: 'Pairing', faces: 'Set up faces', neutral: 'Set up gyro', ready: 'Connected',
};
function orient(model, pose) {
  if (!pose) { model.style.transform = ''; return; }
  // CSS is right/down/front, the exact negative of left/up/back in
  // sensor space. Inverting all three coordinates preserves the rotation.
  const [x, y, z, w] = pose;
  model.style.transform = 'rotate3d(' + [x, y, z, 2 * Math.acos(Math.max(-1, Math.min(1, w))) + 'rad'] + ')';
}

function neutralGrip(get) {
  const pad = get('Aim'), model = pad.querySelector('.cubeModel');
  let grip = identity, drag;
  function reset(pose = identity) {
    grip = pose;
    get('Roll').checked = false;
    orient(model, grip);
  }
  function turn(dx, dy, shift) {
    const roll = shift || get('Roll').checked;
    const delta = roll ? axisAngle([0, 0, 1], (dx || dy) * .01) :
      axisAngle([-dy, dx, 0], Math.hypot(dx, dy) * .01);
    grip = multiply(delta, grip);
    orient(model, grip);
  }
  get('Level').onclick = () => reset();
  pad.onpointerdown = (ev) => {
    if (ev.button !== 0 || !ev.isPrimary) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    pad.setPointerCapture(ev.pointerId);
  };
  pad.onpointermove = (ev) => {
    if (ev.pointerId !== drag?.id) return;
    turn(ev.clientX - drag.x, ev.clientY - drag.y, ev.shiftKey);
    drag.x = ev.clientX;
    drag.y = ev.clientY;
  };
  pad.onlostpointercapture = () => { drag = null; };
  pad.onkeydown = (ev) => {
    const directions = { ArrowLeft: [-8,0], ArrowRight: [8,0], ArrowUp: [0,-8], ArrowDown: [0,8] };
    if (!directions[ev.key]) return;
    ev.preventDefault();
    ev.stopPropagation();
    turn(...directions[ev.key], ev.shiftKey);
  };
  return { reset, read: () => grip };
}

function angleText(pose) {
  if (!pose) return 'Turns only';
  return 'Sensor · ' + Math.round(360 * Math.acos(Math.min(1, Math.abs(pose[3]))) / Math.PI) + '° from neutral';
}

function editTuning(controls, make, items, cube) {
  const processor = cube.controls;
  const values = processor.settings;
  const notes = [
    'Try a quarter turn here. Set the minimum speed above slow hand movements and below your deliberate turns. Tolerance sets how close you must get to 90°. Puzzle input pauses while Settings is open.',
    'The slice window lets opposite faces pair before a selection or rotation takes effect. Zero disables pairing. Wide turns apply only to the diagnostic preview.',
    'These limits affect the displayed pose only. The detector always reads the original motion.',
    'Hold still near a resting grip to correct drift. Set the cutoff below your move speed. A zero zone stops new corrections.',
  ];
  const meter = document.createElement('p');
  meter.className = 'settingNote cubeSpeed';
  meter.textContent = 'Waiting for calibrated gyro readings';
  let last, frame, speed = 0, peak = 0, peakTime = 0;
  const unsubscribe = cube.subscribe((event) => {
    if (event.type !== 'GYRO' || !event.pose) return;
    const motion = motionSample(last, event.pose, event.capturedAt, values.moveSpeed);
    last = motion.reference;
    speed = motion.speed ?? 0;
    if (speed >= peak || event.capturedAt - peakTime > 2000) {
      peak = speed;
      peakTime = event.capturedAt;
    }
    if (!frame) frame = requestAnimationFrame(() => {
      frame = null;
      meter.textContent = 'Motion ' + Math.round(speed) + '°/s · Peak ' + Math.round(peak) + '°/s';
    });
  });
  function change() {
    processor.configure(values);
    try { localStorage.setItem(tuningKey, JSON.stringify(processor.settings)); }
    catch {
      $('settingsWarning').textContent = 'Bluetooth tuning is available for this visit only.';
      $('settingsWarning').hidden = false;
    }
  }
  for (const [i, [title, rows]] of tuningGroups.entries()) {
    const heading = document.createElement('h2'), note = document.createElement('p');
    heading.textContent = title;
    note.textContent = notes[i];
    note.className = 'settingNote';
    controls.append(heading, note);
    if (!i) controls.append(meter);
    for (const [id] of rows) controls.append(make(items.find((item) => item.id === id), values, change));
  }
  return {
    dispose() { unsubscribe(); cancelAnimationFrame(frame); },
    reveal(item) { $('setting-' + item.id).focus(); },
    reset(item) {
      const input = $('setting-' + item.id);
      if (input.type === 'checkbox') input.checked = item.defaultValue;
      else input.value = item.defaultValue;
      input.dispatchEvent(new Event('input'));
    },
  };
}

export function smartcubePage(cube) {
  const gear = $('settings');
  try {
    const saved = JSON.parse(localStorage.getItem(tuningKey));
    if (saved) cube.controls.configure(saved);
  } catch { /* Keep the authored defaults when storage is unavailable. */ }
  let addresses, options, lastPhase;
  cube.watch(({ phase }) => {
    if (phase === lastPhase) return;
    lastPhase = phase;
    gear.dataset.cube = phase;
    const label = phase === 'idle' ? 'Settings' : 'Settings · Smartcube · ' + phases[phase];
    gear.title = label;
    gear.setAttribute('aria-label', label);
  });

  return function mount(controls, make, node) {
    if (node.route.endsWith('/tuning')) return editTuning(controls, make, node.items, cube);
    if (node.route.endsWith('/monitor')) return mountGyroMonitor(controls, cube);
    const devices = node.items.find((item) => item.key === 'allDevices');
    const page = $('smartcubePage').content.firstElementChild.cloneNode(true);
    for (const face of page.querySelectorAll('.cubeModel b'))
      face.dataset.axis = signed('LRDUBF'.indexOf(face.textContent));
    mountIcons(page);
    controls.prepend(page);
    const get = (id) => page.querySelector('#cube' + id);
    const connect = get('Connect'), stop = get('Disconnect'), mac = get('Mac'), details = get('Address');
    const status = get('Status'), phaseLabel = get('Phase');
    let loading = true, unavailable, warning, animation;
    options ??= { allDevices: devices.defaultValue };
    addresses ??= savedAddresses();
    get('Options').prepend(make(devices, options, () => {}));
    const all = page.querySelector('#setting-' + devices.id);

    function history() {
      const list = get('History');
      list.replaceChildren();
      for (const address of addresses) {
        const row = document.createElement('div');
        const select = document.createElement('button'), remove = document.createElement('button');
        select.textContent = address;
        select.onclick = () => { mac.value = address; mac.focus(); };
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove ' + address + ' from history');
        remove.onclick = () => {
          save(addresses.filter((item) => item !== address));
          if (mac.value === address) mac.value = '';
          mac.focus();
          history();
        };
        row.append(select, remove);
        list.append(row);
      }
    }
    function save(list) {
      addresses = list;
      try {
        if (list.length) localStorage.setItem(historyKey, JSON.stringify(list));
        else localStorage.removeItem(historyKey);
      } catch { /* Retain history for this visit. */ }
    }
    history();
    mac.oninput = () => {
      formatMac(mac);
      if (!mac.value || macPattern.test(mac.value)) status.textContent = unavailable || warning || cube.read().message;
    };
    connect.onclick = async () => {
      const manualMac = details.open ? mac.value : '';
      if (manualMac && !macPattern.test(manualMac)) {
        status.textContent = 'Enter all 12 digits of the MAC address or clear the field for automatic detection.';
        mac.focus();
        return;
      }
      warning = '';
      const confirmed = await cube.connect({ all: options.allDevices, manualMac });
      if (confirmed) {
        save([confirmed, ...addresses.filter((item) => item !== confirmed)]);
        if (page.isConnected) history();
      }
    };
    stop.onclick = () => void cube.disconnect();
    const grip = neutralGrip(get);
    get('Calibrate').onclick = () => cube.calibrate();
    get('Ufr').onclick = () => cube.calibrate('ufr');
    get('Gyro').onclick = () => cube.calibrate('gyro');
    get('Confirm').onclick = () => cube.confirmNeutral(grip.read());
    get('TurnsOnly').onclick = cube.turnsOnly;

    function render(state) {
      const { phase, step, message, gyro, addressRequired, recent, count } = state;
      const idle = phase === 'idle', pairing = phase === 'connecting', ready = phase === 'ready';
      const label = unavailable ? 'Unavailable' : phases[phase];
      phaseLabel.textContent = label;
      if (phase === 'neutral' && page.dataset.phase !== phase) grip.reset(cube.controls.diagnostics().neutral.anchor);
      get('Grip').hidden = phase !== 'neutral';
      page.dataset.phase = phase;
      const text = idle && (unavailable || warning || loading && 'Checking Web Bluetooth…') || message;
      if (status.textContent !== text) status.textContent = text;
      connect.hidden = !idle;
      connect.disabled = loading || !!unavailable;
      stop.hidden = idle;
      stop.textContent = pairing ? 'Cancel' : 'Disconnect';
      get('Options').hidden = !idle;
      if (addressRequired && idle) { details.open = true; mac.focus(); }
      if (!idle && !pairing) { details.open = false; mac.value = ''; }
      get('Setup').hidden = idle || pairing;
      get('Steps').hidden = phase !== 'faces';
      Array.from(get('Steps').children).forEach((chip, i) => {
        chip.className = i < step ? 'done' : i === step ? 'current' : '';
      });
      get('Confirm').hidden = get('TurnsOnly').hidden = phase !== 'neutral';
      get('Calibrate').textContent = ready ? 'Calibrate' : 'Restart calibration';
      get('Ufr').hidden = !ready;
      get('Gyro').hidden = !ready || !gyro;
      get('Monitor').hidden = !ready;
      if (ready) {
        get('Count').textContent = count + (count === 1 ? ' turn' : ' turns');
        get('Moves').textContent = recent.length ? recent.join('  ').replaceAll("'", '′') : 'Turn a face to test';
        const { lastTurn, displayed } = cube.controls.diagnostics();
        orient(get('Model'), displayed);
        get('Angle').textContent = angleText(state.pose);
        get('Gesture').textContent = lastTurn?.mapped ? lastTurn.kind + ' · ' + lastTurn.mapped.replace("'", '′') : '';
      }
    }
    const unwatch = cube.watch(render);
    const stopGestures = cube.controls.subscribe(({ kind, move }) => {
      get('Gesture').textContent = kind + ' · ' + move.replace("'", '′');
    });
    const stopPoses = cube.controls.subscribePose((pose) => orient(get('Model'), pose));
    const unsubscribe = cube.subscribe((event) => {
      if (event.type !== 'GYRO' || animation) return;
      animation = requestAnimationFrame(() => {
        animation = null;
        get('Angle').textContent = angleText(cube.read().pose);
      });
    });
    cube.load().then((available) => {
      if (available === false) warning = 'Bluetooth appears to be off. Turn it on, then select Connect.';
    }).catch((error) => {
      unavailable = error.message;
    }).finally(() => {
      loading = false;
      if (page.isConnected) render(cube.read());
    });

    return {
      reveal(item) {
        if (item.key === 'address' && !get('Options').hidden) {
          details.open = true;
          mac.focus();
        } else if (item.id && !get('Options').hidden) all.focus();
        else if (!stop.hidden) (item.key === 'calibrate' && !get('Setup').hidden ? get('Calibrate') : stop).focus();
        else if (!connect.disabled) connect.focus();
      },
      reset(item) { all.checked = options.allDevices = item.defaultValue; },
      dispose() { unwatch(); stopPoses(); stopGestures(); unsubscribe(); cancelAnimationFrame(animation); },
    };
  };
}
