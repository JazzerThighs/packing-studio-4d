import { $, optionList } from './icons.mjs';
import { shapes, classes, filters, scores, presetsFor, counts, checkCriteria } from '../core/criteria.mjs';
import { shapeRules } from '../core/shapes.mjs';
import { defaultCriteria, changeRule } from '../core/workspace.mjs';

export function picker({ workspace, paired, apply, generate }) {
  const dialog = $('picker'),
    inputs = new Map();
  let release = false,
    draft;
  optionList($('pickerShapeRule'), shapeRules);
  $('clearLocks').onclick = () => {
    release = true;
    $('locks').textContent = 'Locks will be released when you apply or generate.';
    $('clearLocks').hidden = true;
  };
  const error = document.createElement('p');
  error.style.color = 'var(--warn)';
  error.role = 'alert';
  dialog.querySelector('footer').before(error);
  error.style.padding = '0 20px';
  for (const [title, keys] of [
    ['Shapes', Object.keys(shapes)],
    ['Placement and geometry', Object.keys(classes)],
    ['Cubie composition · 4C / 3C / 2C / 1C', scores],
  ]) {
    const details = document.createElement('details');
    details.open = title === 'Shapes';
    const summary = document.createElement('summary');
    summary.textContent = title;
    details.append(summary);
    const header = document.createElement('div');
    header.className = 'rangeRow muted';
    header.innerHTML = '<span>Category</span><span>Now</span><span>Min</span><span>Max</span>';
    details.append(header);
    for (const k of keys) {
      const row = document.createElement('div');
      row.className = 'rangeRow';
      const label = document.createElement('span'),
        current = document.createElement('span');
      label.textContent = filters[k];
      row.append(label, current);
      const limits = ['minimum', 'maximum'].map((word, i) => {
        const input = document.createElement('input');
        input.setAttribute('aria-label', filters[k] + ' ' + word);
        input.dataset.key = k;
        input.dataset.bound = word;
        input.type = 'number';
        input.min = 0;
        input.max = 20;
        input.required = true;
        input.value = i ? 20 : 0;
        input.oninput = () => {
          $('preset').value = 'custom';
          highlight();
        };
        row.append(input);
        return input;
      });
      inputs.set(k, { row, current, limits });
      details.append(row);
    }
    $('ranges').append(details);
  }
  function readRanges() {
    const ranges = {};
    for (const [k, { limits }] of inputs) {
      if (limits.some((input) => !input.checkValidity())) throw Error('Counts must be integers from 0 to 20.');
      const [lo, hi] = limits.map((input) => +input.value);
      if (lo || hi !== 20) ranges[k] = [lo, hi];
    }
    return ranges;
  }
  function bagStatus() {
    let check;
    try {
      check = checkCriteria(readRanges(), draft.shapeRule, $('space').value);
    } catch (error) {
      check = { status: 'invalid_bag', reason: error.message };
    }
    const note = $('bagStatus');
    note.dataset.status = check.status;
    const blocked = check.status !== 'not_proven_impossible';
    note.classList.toggle('warn', blocked);
    note.textContent = (check.status === 'provably_impossible' ? 'Impossible bag · ' : '') + check.reason;
    $('generate').disabled = blocked;
    $('apply').disabled = check.status === 'invalid_bag';
    error.textContent = '';
    return check;
  }
  function highlight() {
    bagStatus();
    for (const { row, limits } of inputs.values())
      row.classList.toggle('active', +limits[0].value > 0 || +limits[1].value < 20);
    for (const el of $('ranges').children) {
      const n = el.querySelectorAll('.active').length;
      const summary = el.firstChild;
      summary.dataset.title ??= summary.textContent;
      summary.textContent = summary.dataset.title + (n ? ' (' + n + ')' : '');
    }
  }
  function setRanges(ranges) {
    for (const [k, { limits }] of inputs)
      limits.forEach((input, i) => (input.value = (ranges[k] || [0, 20])[i]));
    highlight();
  }
  function destination() {
    const w = workspace(),
      which = $('destination').value;
    const target = paired() && which === '1';
    $('familyText').textContent = paired()
      ? 'Stay in ' + (target ? 'Start A' : 'Target B') + '’s family'
      : 'Stay in pinned family · ' + w.pin.name;
    $('family').parentElement.hidden = paired() && which === 'both';
    const { groups, interpretations } = w.boards[target ? 1 : 0].current;
    const totals = counts(groups, draft.shapeRule, interpretations);
    for (const [k, { current }] of inputs) current.textContent = totals[k];
  }
  function showRule() {
    const allowsI = draft.shapeRule !== 'extrinsic';
    $('pickerShapeRule').value = draft.shapeRule;
    inputs.get('I').row.hidden = !allowsI;
    optionList($('preset'), {
      custom: 'Custom ranges',
      ...Object.fromEntries(Object.entries(presetsFor(draft.shapeRule)).map(([k, v]) => [k, v[0]])),
    });
    $('ruleInfo').textContent = {
      extrinsic: 'Use the four grid axes. A straight I needs four positions along one axis.',
      intrinsic: 'Preserve distances within each cell. A straight I spans two cells and uses two centers.',
      unfoldable:
        'Use one cell or unfold two neighboring cells. A piece can have several shapes. Search chooses one per piece to meet your ranges. “Now” uses the choices in Pieces.',
    }[draft.shapeRule];
    $('ruleInfo').textContent += ' Shape ranges and shape locks are saved separately for each rule.';
    $('preset').value = Object.keys(draft.ranges).length ? 'custom' : 'any';
    setRanges(draft.ranges);
    destination();
    if (!release) showLocks();
  }
  $('pickerShapeRule').onchange = () => {
    if (bagStatus().status === 'invalid_bag') {
      $('pickerShapeRule').value = draft.shapeRule;
      return;
    }
    draft = changeRule({ ...draft, ranges: readRanges() }, $('pickerShapeRule').value);
    showRule();
  };
  function fill(f) {
    draft = f;
    $('space').value = f.mode;
    $('symmetry').value = f.symmetry;
    $('family').checked = f.family;
    showRule();
    error.textContent = '';
  }
  function showLocks() {
    const w = workspace();
    const locks =
      draft.shapeRule === w.filter.shapeRule ? w.shapeLocks : (w.locksByRule[draft.shapeRule] ?? {});
    const names = Object.entries(locks).map(([i, k]) => +i + 1 + ' ' + shapes[k]);
    const locked = w.locked.length || names.length;
    $('clearLocks').hidden = !locked;
    $('locks').textContent = locked
      ? [
          'Using the current family.',
          names.length ? 'Shapes · ' + names.join(', ') : '',
          w.locked.length ? 'Positions · ' + w.locked.map((i) => i + 1).join(', ') : '',
        ].join(' ')
      : '';
  }
  function open() {
    const w = workspace();
    $('destinationLabel').hidden = !paired();
    $('destination').value = String(w.active);
    release = false;
    fill(w.filter);
    dialog.showModal();
    dialog.querySelector('.scroll').scrollTop = 0;
  }
  $('destination').onchange = destination;
  $('space').onchange = highlight;
  $('preset').onchange = () => {
    const p = presetsFor(draft.shapeRule)[$('preset').value];
    if (p) setRanges(p[1]);
  };
  $('clearFilters').onclick = () =>
    fill({ ...defaultCriteria(draft.shapeRule), rangesByRule: draft.rangesByRule });
  function finish(run) {
    try {
      const check = bagStatus();
      if (check.status === 'invalid_bag' || (run && check.status === 'provably_impossible')) return;
      const ranges = readRanges();
      const f = {
        shapeRule: draft.shapeRule,
        rangesByRule: draft.rangesByRule,
        mode: $('space').value,
        symmetry: $('symmetry').value,
        family: $('family').checked,
        ranges,
      };
      const dest = $('destination').value;
      if (release) {
        workspace().locked = [];
        workspace().shapeLocks = {};
        workspace().locksByRule = {};
      }
      dialog.close();
      apply(f, dest);
      if (run) generate(dest);
    } catch (err) {
      error.textContent = err.message;
    }
  }
  $('apply').onclick = () => finish(false);
  $('generate').onclick = () => finish(true);
  return open;
}

// A new Worker per request makes cancellation immediate, even during recursion.
export function searchWorker() {
  let worker, onCancel;
  function cancel() {
    worker?.terminate();
    worker = onCancel = null;
    $('busy').hidden = true;
    $('workspace').inert = false;
    document.querySelector('.top').inert = false;
  }
  $('cancelSearch').onclick = () => onCancel?.({ status: 'cancelled', reason: 'Search cancelled.' });
  function start(jobs, done, fail) {
    cancel();
    const results = [];
    let active = null;
    function finish(result) {
      if (worker !== active) return;
      cancel();
      fail(result);
    }
    function submit() {
      const job = jobs[results.length](results);
      const check = checkCriteria(job.ranges, job.shapeRule, job.mode);
      if (check.status !== 'not_proven_impossible') return finish({ ...check, nodes: 0, attempts: 0 });
      if (!active) {
        try {
          active = worker = new Worker(new URL('../search.worker.mjs', import.meta.url), { type: 'module' });
        } catch (err) {
          return fail({ status: 'error', reason: err.message });
        }
        onCancel = finish;
        $('busy').hidden = false;
        $('workspace').inert = true;
        document.querySelector('.top').inert = true;
        worker.onerror = (ev) =>
          finish({ status: 'error', reason: ev.message || 'Could not start the search worker.' });
        worker.onmessage = ({ data }) => {
          if (worker !== active) return;
          if (data.progress) {
            $('searchStatus').textContent = 'Searching · ' + data.progress.nodes.toLocaleString() + ' nodes';
            return;
          }
          if (!data.result.groups) return finish(data.result);
          results.push(data.result);
          if (results.length < jobs.length) submit();
          else {
            cancel();
            done(results);
          }
        };
      }
      $('searchStatus').textContent =
        jobs.length > 1 ? 'Generating ' + (results.length ? 'B' : 'A') + '…' : 'Generating packing…';
      active.postMessage(job);
    }
    submit();
  }
  return { start, cancel };
}
