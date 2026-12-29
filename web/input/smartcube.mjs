// Browser side of Stack It Up's cube provider. Only this module knows about
// the decoder, the device picker and its observable connection.
import { cubeReport, validCubeState, turnVerification } from './cube-reports.mjs';

const cancelled = () => new DOMException('Pairing cancelled', 'AbortError');

// Address-dependent adapters already require a decoded report before returning.
// For other devices prove the link with a device state or a physical turn pair.
async function verify(connection, signal, onStatus) {
  if (connection.deviceMAC) return;
  let subscription, timer, abort;
  try {
    await new Promise((resolve, reject) => {
      const lost = () => reject(new DOMException('Disconnected', 'NetworkError'));
      abort = () => reject(cancelled());
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, { once: true });
      const checkTurn = connection.capabilities?.facelets ? null : turnVerification(onStatus);
      timer = setTimeout(() => reject(Error('Verification timed out')), checkTurn ? 20000 : 8000);
      // GoCube replays a default solved state on subscribe. Wait for its reply.
      let accept = connection.protocol?.id !== 'gocube';
      subscription = connection.events$.subscribe({
        next(event) {
          if (event.type === 'DISCONNECT') return lost();
          if (checkTurn ? checkTurn(event) :
            accept && event.type === 'FACELETS' && validCubeState(event.facelets)) resolve();
        },
        error: lost, complete: lost,
      });
      accept = true;
      if (!checkTurn) connection.sendCommand({ type: 'REQUEST_FACELETS' }).catch(reject);
    });
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
    subscription?.unsubscribe();
  }
}

export function createCubeProvider({
  library = () => import('../vendor/smartcube/smartcube.mjs'), environment = globalThis,
} = {}) {
  let api;
  return {
    // Resolve the module before enabling Connect so requestDevice runs in
    // the original user gesture, even on the first visit.
    async load() {
      const bluetooth = environment.navigator?.bluetooth;
      if (!environment.isSecureContext || !bluetooth?.requestDevice)
        throw Error('Use a browser with Web Bluetooth on HTTPS or localhost. Manual controls are available.');
      api ??= await library();
      return bluetooth.getAvailability?.().catch(() => undefined);
    },
    async connect({ onStatus, signal, all, manualMac, onMacRequired }) {
      let selected = false, askedForAddress = false, connection;
      try {
        if (signal.aborted) throw cancelled();
        connection = await api.connectSmartCube({
          signal,
          deviceSelection: all ? 'any' : 'filtered',
          onStatus(stage) {
            if (signal.aborted) return;
            if (stage.startsWith('Select your cube')) return onStatus('Choose your cube in the browser.');
            selected = true;
            onStatus(stage.startsWith('Verifying') ? 'Checking for decoded cube data.' : 'Connecting to the cube…');
          },
          macAddressProvider: async (_device, required) => {
            askedForAddress ||= required;
            return manualMac || null;
          },
        });
        if (signal.aborted) throw cancelled();
        await verify(connection, signal, onStatus);
        if (signal.aborted) throw cancelled();
        return {
          capabilities: connection.capabilities,
          confirmedMac: manualMac && connection.deviceMAC?.toUpperCase() === manualMac ? manualMac : null,
          disconnect: () => connection.disconnect(),
          subscribe(next, lost) {
            return connection.events$.subscribe({
              next(event) {
                const report = cubeReport(event);
                if (report?.type === 'DISCONNECT') lost();
                else if (report) next(report);
              },
              error: lost, complete: lost,
            });
          },
        };
      } catch (error) {
        if (connection) await connection.disconnect().catch(() => {});
        if (signal.aborted || error?.name === 'AbortError') throw cancelled();
        if (['SecurityError', 'NotAllowedError'].includes(error?.name))
          throw Error('Bluetooth permission denied. Allow access in the browser to try again.');
        if (!selected && error?.name === 'NotFoundError') throw Error('No cube selected. Check Bluetooth and try again.');
        if (askedForAddress || /\bMAC\b/i.test(error?.message) || (manualMac && /address/i.test(error?.message))) {
          onMacRequired();
          throw Error('Could not verify the cube address. Enter its Bluetooth MAC address and try again.');
        }
        if (/timeout|timed out/i.test(error?.message)) throw Error('Connection timed out. Wake the cube and try again.');
        if (error?.name === 'NetworkError') throw Error('Cube disconnected. Wake it and try again.');
        throw Error('This device did not provide compatible smartcube data. Try another cube.');
      }
    },
  };
}
