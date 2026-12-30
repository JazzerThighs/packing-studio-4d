import { createCubeProvider } from './smartcube.mjs';
import { calibrationFrame, gyroDelta } from './cube-calibration.mjs';
import { createSmartcubeControls } from './smartcube-controls.mjs';

const faces = ['U', 'F', 'R'], names = ['top', 'front', 'right'];
const disconnected = 'Wake your cube, then select Connect.';
const initial = () => ({
  phase: 'idle', message: disconnected, addressRequired: false,
  step: 0, undo: false, faces: {}, gyro: false, pose: null, recent: [], count: 0,
});

// One device per app. watch() is for status changes. subscribe() is a live,
// non-replaying input stream for the puzzle controller. Neither path
// owns a workspace, a camera, an undo stack or a puzzle command queue.
export function createBluetoothCube(provider = createCubeProvider(), now = () => performance.now(),
  controls = createSmartcubeControls({ now })) {
  const observers = new Set(), inputs = new Set();
  let state = initial(), session, active = true, acceptFrom = 0;
  let frame, reference, sample, sampleTime, packet, calibrationKind;
  function update(changes) {
    state = { ...state, ...changes };
    for (const fn of observers) fn(state);
  }
  function emit(event) {
    for (const fn of inputs) fn(event);
    controls.push(event);
  }
  function suspend() {
    // The decoder timestamps reports at whole milliseconds.
    acceptFrom = Math.floor(now());
    controls.suspend();
  }
  function disconnect(message = disconnected) {
    const old = session;
    session = null;
    old?.abort.abort();
    old?.subscription?.unsubscribe();
    frame = reference = sample = packet = null;
    controls.reset();
    update({ ...initial(), message });
    return old?.link?.disconnect().catch(() => {});
  }

  function prompt() {
    const { step, undo } = state;
    const face = faces[step];
    update({ phase: 'faces', message: undo
      ? 'Undo the same turn (' + face + '′) without changing your grip.'
      : 'Turn the ' + names[step] + ' face (' + face + ') clockwise a quarter turn. Keep the same grip.' });
  }
  function neutral() {
    sample = null;
    update({ phase: 'neutral', pose: null,
      message: 'Hold U on top, F facing you and R on the right. Confirm your neutral grip.' });
  }
  function ready(grip) {
    const pose = reference ? gyroDelta(frame, reference, sample) : null;
    controls.reset({ kind: calibrationKind, pose, grip, at: sampleTime,
      sensorPose: pose && sample, quaternion: pose && packet });
    update({ phase: 'ready', pose,
      message: reference ? 'Face turns and gyro are ready.' : 'Face turns are ready.' });
  }
  function calibrate(kind = 'full') {
    if (!session?.link) return;
    if (kind === 'gyro') {
      if (state.phase === 'ready' && state.gyro) {
        calibrationKind = kind;
        suspend();
        neutral();
      }
      return;
    }
    suspend();
    calibrationKind = kind === 'ufr' && frame ? 'ufr' : 'full';
    if (calibrationKind === 'full') reference = null;
    frame = sample = null;
    state = { ...initial(), gyro: calibrationKind === 'ufr' && state.gyro };
    prompt();
  }
  function calibrationMove(move) {
    const { step, undo } = state, face = faces[step];
    if (!undo) {
      if (move.length !== 1)
        return update({ message: 'Restore that turn, then start with one clockwise ' + face + ' turn.' });
      const proposed = { ...state.faces, [face]: move };
      if (!calibrationFrame(proposed))
        return update({ message: 'That face conflicts with the earlier turns. Undo it and try ' + face + ' again.' });
      state = { ...state, undo: true, faces: proposed };
      return prompt();
    }
    if (move !== state.faces[face] + "'")
      return update({ message: 'Restore accidental turns, then undo the original ' + face + ' turn on the same face.' });
    state = { ...state, step: step + 1, undo: false };
    if (step < 2) return prompt();
    frame = calibrationFrame(state.faces);
    // The newly named U/F/R faces are upright in the grip used for
    // these six reports. Keep the saved model angle, as in Stack It Up.
    if (calibrationKind === 'ufr' && reference) reference = sample;
    if (sample && calibrationKind === 'full') neutral();
    else ready();
  }
  function confirmNeutral(grip) {
    if (state.phase !== 'neutral') return;
    if (!sample || now() - sampleTime > 1500) {
      sample = null;
      return update({ message: 'Waiting for a fresh gyro reading. Move the cube slightly, then hold it still.' });
    }
    reference = sample;
    ready(grip);
  }
  function receive(event) {
    if (!active || event.capturedAt < acceptFrom) return;
    const { type, capturedAt } = event;
    if (type === 'GYRO') {
      if (session.link.capabilities?.gyroscope === false) return;
      if (event.pose) {
        sample = event.pose;
        packet = event.quaternion;
        sampleTime = capturedAt;
        if (!state.gyro) update({ gyro: true });
      }
      if (state.phase !== 'ready' || !reference) return;
      const pose = event.pose && gyroDelta(frame, reference, event.pose);
      if (pose) state = { ...state, pose };
      emit({ type, capturedAt, pose, sensorPose: event.pose, quaternion: event.quaternion, velocity: event.velocity });
      return;
    }
    if (type !== 'MOVE') return;
    if (state.phase === 'faces' && event.localTimestamp !== null) return calibrationMove(event.move);
    if (state.phase !== 'ready') return;
    const { move: deviceMove, serial, localTimestamp, cubeTimestamp } = event;
    const move = frame.mapping[deviceMove[0]] + deviceMove.slice(1);
    update({ recent: [...state.recent.slice(-9), move], count: state.count + 1 });
    emit({ type, move, deviceMove, serial, localTimestamp, cubeTimestamp, capturedAt });
  }

  async function connect({ all = false, manualMac = '' } = {}) {
    if (session) return;
    const current = session = { abort: new AbortController() };
    const lost = () => {
      if (session === current) void disconnect('Cube disconnected. Wake it and select Connect to reconnect.');
    };
    update({ ...initial(), phase: 'connecting', message: 'Choose your cube in the browser.' });
    try {
      const link = await provider.connect({
        all, manualMac, signal: current.abort.signal,
        onStatus(message) { if (session === current) update({ message }); },
        onMacRequired() { if (session === current) update({ addressRequired: true }); },
      });
      if (session !== current) {
        await link.disconnect();
        return;
      }
      current.link = link;
      calibrate();
      // Ignore a cached report replayed synchronously during subscription.
      current.subscription = link.subscribe((event) => {
        if (session === current && current.subscription) receive(event);
      }, lost);
      if (session !== current) current.subscription.unsubscribe();
      else return link.confirmedMac;
    } catch (error) {
      if (session !== current) return;
      const { addressRequired } = state;
      void disconnect(error.name === 'AbortError' ? 'Pairing cancelled.' : error.message);
      if (addressRequired) update({ addressRequired });
    }
  }

  return {
    controls, load: provider.load, connect, disconnect, calibrate, confirmNeutral, suspend,
    turnsOnly() {
      if (state.phase !== 'neutral') return;
      reference = null;
      ready();
    },
    read: () => state,
    watch(fn) { observers.add(fn); fn(state); return () => observers.delete(fn); },
    subscribe(fn) { inputs.add(fn); return () => inputs.delete(fn); },
    setActive(value) {
      active = value;
      if (!value) { sample = null; suspend(); }
      else acceptFrom = Math.floor(now());
    },
  };
}
