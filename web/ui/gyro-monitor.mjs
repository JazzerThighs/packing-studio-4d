import { $ } from './icons.mjs';
import { drawSpheres, layerColors, spherePoses } from './gyro-spheres.mjs';
import { distance } from '../input/cube-math.mjs';

const value = (n, digits = 1) => (Number.isFinite(n) ? n.toFixed(digits) : '—');
const degrees = (a, b) => (a && b ? value((distance(a, b) * 180) / Math.PI) + '°' : '—');
const label = (move) => move?.replace("'", '′') ?? '—';
const text = (el, next) => {
  if (el.textContent !== next) el.textContent = next;
};

export function mountGyroMonitor(root, cube) {
  const page = $('gyroMonitorPage').content.firstElementChild.cloneNode(true);
  root.append(page);
  const pick = (selector) => page.querySelector(selector);
  const canvas = pick('canvas'),
    face = pick('[data-face]'),
    axes = pick('[data-axes]'),
    more = pick('details');
  const visible = new Set(Object.keys(layerColors));
  const fields = [
    'Device quaternion',
    'Face mapping',
    'Neutral alignment',
    'Steady hold',
    'Smartcube move',
    'Quarter-turn endpoint',
    'Motion burst',
    'Pairing windows',
    'Last classification',
    'Display lag',
    'Turn queue',
  ].map((name) => {
    const dt = document.createElement('dt'),
      dd = document.createElement('dd');
    dt.textContent = name;
    pick('dl').append(dt, dd);
    return dd;
  });
  let yaw, pitch, drag, timer;
  function reset() {
    yaw = -0.46;
    pitch = 0.28;
  }
  reset();
  for (const f of 'UDFBRL') for (const turn of [f, f + "'"]) face.add(new Option(label(turn), turn));
  for (const box of page.querySelectorAll('.gyroLayers input')) {
    axes.add(new Option(box.parentElement.textContent.trim(), box.value));
    box.parentElement.style.setProperty('--layer', layerColors[box.value]);
    box.onchange = () => {
      if (box.checked) visible.add(box.value);
      else visible.delete(box.value);
      if (!visible.size) {
        visible.add(box.value);
        box.checked = true;
      }
      refresh();
    };
  }
  axes.value = 'displayed';
  function orbit(dx, dy) {
    yaw += dx;
    pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, pitch + dy));
    refresh();
  }
  canvas.onpointerdown = (ev) => {
    if (ev.button !== 0 || !ev.isPrimary) return;
    drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    canvas.setPointerCapture(ev.pointerId);
  };
  canvas.onpointermove = (ev) => {
    if (drag?.id !== ev.pointerId) return;
    orbit((ev.clientX - drag.x) * 0.012, (ev.clientY - drag.y) * 0.012);
    drag.x = ev.clientX;
    drag.y = ev.clientY;
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  canvas.onkeydown = (ev) => {
    const axes = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] };
    if (axes[ev.key]) {
      ev.preventDefault();
      ev.stopPropagation();
      orbit(...axes[ev.key]);
    }
  };
  axes.onchange = face.onchange = more.ontoggle = refresh;
  pick('[data-reset]').onclick = () => {
    reset();
    refresh();
  };

  function refresh() {
    clearTimeout(timer);
    if (!page.isConnected || document.hidden) return;
    const { phase, faces } = cube.read();
    const c = cube.controls.settings,
      s = cube.controls.diagnostics(face.value);
    const { neutral: n, gesture: g, lastTurn: last, backlog } = s;
    const live = phase === 'ready';
    const status =
      phase === 'idle'
        ? 'Reference view · Connect a cube for live input'
        : !live
          ? 'Waiting for calibration'
          : !s.raw
            ? 'Turns only'
            : s.sampleAge > 1000
              ? 'Last sample ' + value(s.sampleAge / 1000) + ' s ago'
              : 'Receiving gyro';
    const turn = last && last.kind + ' · ' + label(last.face) + ' → ' + label(last.mapped);
    text(pick('[data-status]'), status);
    text(pick('[data-last]'), g.pending ? label(g.pending.face) + ' pending' : turn || '');
    text(
      pick('[data-zones]'),
      'Neutral ±' + c.neutralTolerance + '° · ' + g.source + ' ' + label(g.face) + ' ±' + c.gestureTolerance + '°',
    );
    const correction = c.autocompensate && c.neutralTolerance > 0;
    pick('[data-dwell]').value = n.correcting ? 1 : n.dwell / Math.max(1, c.neutralDelay);
    text(pick('[data-hold]'), !correction ? 'Off' : n.correcting ? 'Correcting' : n.pose ? n.dwell + ' ms' : '—');
    const burst = g.burstAge != null && g.burstAge <= c.wideWindow;
    pick('[data-rise]').value = !c.wideWindow
      ? 0
      : burst
        ? 1
        : Math.max(0, g.rawRise / g.levelThreshold || 0, g.rateRise / g.rateThreshold || 0);
    text(
      pick('[data-burst]'),
      !c.wideWindow ? 'Off' : burst ? 'In window' : g.rate != null || g.velocityLevel != null ? 'Listening' : '—',
    );

    const poses = spherePoses(s);
    const available = (key) => visible.has(key) && !!poses[key];
    for (const option of axes.options) option.disabled = !available(option.value);
    if (!available(axes.value)) axes.value = ['displayed', 'neutral', 'calibrated', 'raw', 'gesture'].find(available) ?? '';
    axes.disabled = !axes.value;
    axes.style.color = layerColors[axes.value] ?? '';
    drawSpheres(canvas, s, c, visible, yaw, pitch, axes.value);
    if (more.open) {
      const zone = !correction
        ? 'Off'
        : !n.pose
          ? 'Paused'
          : n.correcting
            ? 'Correcting'
            : n.error > c.neutralTolerance
              ? 'Outside zone'
              : n.speed > c.neutralCutoff
                ? 'Moving'
                : 'Within zone';
      const lines = [
        s.packet ? ['x', 'y', 'z', 'w'].map((k) => k + ' ' + value(s.packet[k], 3)).join('  ') : 'Waiting for gyro',
        ['U', 'F', 'R'].map((f) => (faces[f] ?? '—') + ' → ' + f).join('   '),
        zone + ' · ' + value(n.error) + '° / ' + c.neutralTolerance + '° · gain ' + c.neutralSpeed + '×',
        value(n.speed) + '°/s / ' + c.neutralCutoff + '°/s cutoff · ' + n.dwell + ' / ' + c.neutralDelay + ' ms',
        (c.controlPuzzle ? 'Paused in Settings' : 'Off') + ' · ' + c.moveSpeed + '°/s minimum · 90° ±' + c.moveTolerance + '°',
        g.source +
          ' ' +
          label(g.face) +
          ' · ' +
          value(g.error) +
          '° from endpoint' +
          (g.landing ? ' · visual return' : ''),
        'Device level ' +
          value(g.velocityLevel) +
          ' (rise ' +
          value(g.rawRise) +
          ' / ' +
          g.levelThreshold +
          ') · pose ' +
          value(g.rate) +
          '°/s (rise ' +
          value(g.rateRise) +
          ' / ' +
          g.rateThreshold +
          '°/s)' +
          (g.burstAge != null ? ' · last burst ' + value(g.burstAge / 1000) + ' s ago' : ''),
        'Wide ' +
          (g.pending?.wideWindow ?? c.wideWindow) +
          ' ms · slice ' +
          (g.pending?.sliceWindow ?? c.sliceWindow) +
          ' ms' +
          (g.pending
            ? ' · ' +
              label(g.pending.face) +
              ' pending ' +
              Math.round(g.pending.age) +
              ' ms' +
              (g.pending.burst ? ' · burst matched' : '') +
              (g.pending.aligned ? ' · endpoint matched' : '')
            : ''),
        last ? turn + ' · ' + last.status + ' · ' + value(last.age / 1000) + ' s ago' : 'Waiting for a turn',
        'Raw → calibrated ' +
          degrees(s.raw, s.calibrated) +
          ' · calibrated → aligned ' +
          degrees(s.calibrated, s.aligned) +
          ' · target → display ' +
          degrees(s.target, s.displayed) +
          (c.smoothing
            ? ' · ' +
              (g.settling ? 'return ' + c.returnTightness : 'tracking ' + c.tightness) +
              '× · ' +
              c.response +
              ' ms · ' +
              c.speed +
              '°/s · ' +
              c.acceleration +
              '°/s²'
            : ' · direct'),
        s.error ||
          (backlog.playing ? 'Playing' : 'Idle') +
            ' · ' +
            backlog.pending +
            ' pending · ' +
            Math.round(backlog.oldestAge) +
            ' ms',
      ];
      lines.forEach((line, i) => text(fields[i], line));
    }
    if (live) timer = setTimeout(refresh, 60);
  }

  const resize = new ResizeObserver(refresh);
  resize.observe(canvas);
  document.addEventListener('visibilitychange', refresh);
  const unwatch = cube.watch(refresh);
  return {
    reveal() {
      canvas.focus();
    },
    dispose() {
      unwatch();
      resize.disconnect();
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    },
  };
}
