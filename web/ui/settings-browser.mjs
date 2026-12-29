import { $, icon } from './icons.mjs';
import { pages, searchSettings, settingsById } from './settings-routes.mjs';

// Keep pointer capture on the header. An input, scroll gesture or button
// inside the dialog must never start a drag. Position lasts for this visit.
function moveable(dialog) {
  const handle = $('settingsHandle'), toggle = $('settingsNavToggle');
  const desktop = matchMedia('(min-width: 900px)');
  let drag, position;
  function place(x, y) {
    const rect = dialog.getBoundingClientRect();
    const left = Math.max(0, Math.min(x, innerWidth - rect.width));
    const top = Math.max(0, Math.min(y, innerHeight - rect.height));
    position = { left, top };
    dialog.style.left = left + 'px';
    dialog.style.top = top + 'px';
  }
  function stop() {
    if (drag && handle.hasPointerCapture(drag.id)) handle.releasePointerCapture(drag.id);
    drag = null;
    handle.classList.remove('moving');
  }
  function fit() {
    if (!desktop.matches) {
      stop();
      dialog.style.left = dialog.style.top = '';
    } else if (dialog.open) {
      if (position) place(position.left, position.top);
      else dialog.style.left = dialog.style.top = '';
    }
    const title = $('settingsTitle');
    title.tabIndex = desktop.matches ? 0 : -1;
    title.title = desktop.matches ? 'Drag or use arrow keys to move. Double-click to restore position.' : '';
  }
  handle.onpointerdown = (ev) => {
    if (!desktop.matches || ev.button !== 0 || !ev.isPrimary || ev.target.closest('button')) return;
    const rect = dialog.getBoundingClientRect();
    drag = { id: ev.pointerId, x: ev.clientX - rect.left, y: ev.clientY - rect.top };
    handle.setPointerCapture(ev.pointerId);
    handle.classList.add('moving');
    ev.preventDefault();
  };
  handle.onpointermove = (ev) => {
    if (ev.pointerId === drag?.id) place(ev.clientX - drag.x, ev.clientY - drag.y);
  };
  handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = (ev) => {
    if (ev.pointerId === drag?.id) stop();
  };
  handle.ondblclick = (ev) => {
    if (!desktop.matches || ev.target.closest('button')) return;
    position = null;
    fit();
  };
  $('settingsTitle').onkeydown = (ev) => {
    if (!desktop.matches) return;
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[ev.key];
    if (!delta) return;
    ev.preventDefault();
    const { left, top } = dialog.getBoundingClientRect(), step = ev.shiftKey ? 48 : 12;
    place(left + delta[0] * step, top + delta[1] * step);
  };
  toggle.onclick = () => {
    const collapsed = dialog.classList.toggle('hideNav');
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.title = collapsed ? 'Show sidebar' : 'Hide sidebar';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.innerHTML = icon(collapsed ? 'wide' : 'collapse');
    fit();
  };
  window.addEventListener('resize', fit);
  window.addEventListener('blur', stop);
  dialog.addEventListener('close', stop);
  return fit;
}

export function settingsBrowser({ workspace, mount, dispose, available, canLeave, dirty }) {
  const dialog = $('preferences'), find = $('find'), nav = $('settingsNav'), path = $('settingsPath');
  const controls = $('controls'), scroll = controls.parentElement, back = $('settingsBack');
  const bar = $('settingDefault'), reset = bar.querySelector('button');
  const fit = moveable(dialog), last = new Map(), history = [];
  let node, query, target, editor, focused;
  const relevant = (item) => {
    const id = workspace();
    return item.owner === (['game', 'paint'].includes(id) ? id : 'packing') ? 0 : 1;
  };
  const ordered = (items) => [...items].sort((a, b) => relevant(a) - relevant(b));
  const button = (text, action) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = action;
    return b;
  };
  function link(page) {
    const b = button(page.title, () => visit(page));
    b.dataset.route = page.route;
    if (!query && node === page) b.setAttribute('aria-current', 'page');
    return b;
  }
  function snapshot() {
    const el = document.activeElement;
    return { node, query, target, top: scroll.scrollTop, navTop: nav.scrollTop,
      focus: el.id || el.dataset.hit || el.dataset.route, sidebar: nav.contains(el) };
  }
  function visit(page, item) {
    if (!query && node === page && !item && !target) return;
    if (!canLeave(page, item)) return;
    if (page.route) history.push(snapshot());
    else history.length = 0;
    show({ node: page, target: item });
  }
  function choose(item) {
    visit(pages.get(item.route), item);
  }
  function close() {
    if (!dialog.open) return true;
    if (!canLeave()) return false;
    dialog.close();
    return true;
  }
  function previous() {
    if (!canLeave(history.at(-1)?.node ?? node.parent)) return;
    if (history.length) show(history.pop());
    else if (node.parent) show({ node: node.parent });
    else dialog.close();
  }
  function navigation() {
    const chain = [];
    for (let p = node; p; p = p.parent) chain.unshift(p);
    nav.replaceChildren(link(pages.get('')));
    function branch(parent, depth) {
      for (const child of ordered(parent.children)) {
        if (!available(child)) continue;
        const b = link(child);
        b.style.setProperty('--level', depth);
        nav.append(b);
        if (chain.includes(child)) branch(child, depth + 1);
      }
    }
    branch(pages.get(''), 0);
    path.replaceChildren();
    if (!query) for (const p of chain.slice(0, -1)) {
      const b = link(p);
      if (!p.route) {
        b.innerHTML = icon('home');
        b.setAttribute('aria-label', 'Settings home');
      }
      path.append(b, '›');
    }
    const heading = document.createElement('strong');
    heading.textContent = query ? 'Search results' : node.title;
    heading.tabIndex = -1;
    path.append(heading);
    back.disabled = !history.length && !node.parent && !query;
    return heading;
  }
  function results() {
    const hits = ordered(searchSettings(query));
    $('settingsCount').textContent = hits.length + (hits.length === 1 ? ' result' : ' results');
    if (!hits.length) controls.textContent = 'No matches. Try a setting name or ID.';
    const list = document.createDocumentFragment();
    for (const item of hits) {
      const b = button((item.loose ? 'Loose · ' : '') + item.label, () => choose(item));
      b.className = 'settingHit';
      b.dataset.hit = item.id ?? item.route + '/' + item.key;
      const sub = document.createElement('small');
      sub.textContent = pages.get(item.route).path;
      b.prepend(sub);
      if (item.id) {
        const number = document.createElement('span');
        number.textContent = '#' + item.id;
        b.append(number);
      }
      list.append(b);
    }
    controls.append(list);
  }
  function shortcuts() {
    const id = workspace();
    const owner = id === 'explorer' || id === 'solver' ? 'packing' : id;
    const group = pages.get('appearance/' + owner);
    const row = document.createElement('div');
    row.className = 'settingsShortcuts';
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Appearance for this workspace');
    for (const page of group.children) {
      if (owner === 'packing' && (id === 'explorer') !== (page.profile === 'explorer')) continue;
      row.append(link(page));
    }
    const label = document.createElement('strong');
    label.textContent = 'Appearance for this workspace';
    row.prepend(label);
    controls.append(row);
  }
  function show(state) {
    editor?.dispose?.();
    editor = null;
    node = state.node;
    query = state.query || '';
    target = state.target;
    find.value = query;
    focused = null;
    bar.hidden = true;
    $('settingsWarning').hidden = true;
    $('settingsCount').textContent = '';
    controls.replaceChildren();
    controls.dataset.route = node.route;
    const heading = navigation();
    if (query) results();
    else {
      if (!node.route) shortcuts();
      if (!node.route || !node.route.startsWith('current/') && !node.route.startsWith('rules/'))
        last.set(workspace(), node);
      for (const child of ordered(node.children)) {
        if (!available(child)) continue;
        const b = link(child);
        b.className = 'settingsChild';
        b.insertAdjacentHTML('beforeend', icon('right'));
        controls.append(b);
      }
      editor = mount(node, target, choose, () => show({ node, top: scroll.scrollTop }));
    }
    const area = state.sidebar ? nav : controls;
    const restored = state.focus && (dialog.querySelector('[id="' + CSS.escape(state.focus) + '"]') ||
      area.querySelector('button[data-hit="' + CSS.escape(state.focus) + '"],button[data-route="' + CSS.escape(state.focus) + '"]'));
    const first = restored || (query || state.start && matchMedia('(min-width: 900px)').matches ? find : heading);
    first.focus({ preventScroll: true });
    scroll.scrollTop = state.top ?? 0;
    if (state.navTop != null) nav.scrollTop = state.navTop;
    else nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
    if (target && state.top == null) editor?.reveal?.(target);
  }
  function search() {
    if (!find.value.trim()) {
      if (query) previous();
      return;
    }
    if (!query) {
      if (!canLeave(node)) { find.value = ''; return; }
      history.push(snapshot());
    }
    show({ node, query: find.value });
  }
  function inspect(item) {
    focused = item;
    bar.hidden = !item;
    if (!item) return;
    const v = item.defaultValue, choices = item.row?.[4];
    const value = choices === 'seed' ? 'Random' : typeof v === 'boolean' ? (v ? 'On' : 'Off') :
      Array.isArray(choices) ? v + choices[3] : choices?.[v] ?? v;
    bar.querySelector('span').textContent = item.label + ' · Default ' + value;
    reset.disabled = !!$('setting-' + item.id)?.disabled;
  }
  dialog.addEventListener('focusin', (ev) => {
    if (bar.contains(ev.target)) return;
    const el = ev.target.closest('[id^="setting-"]') ??
      ev.target.closest('.setting')?.querySelector('[id^="setting-"]');
    inspect(el && settingsById.get(Number(el.id.slice(8))));
  });
  reset.onclick = () => {
    if (!focused || reset.disabled) return;
    const item = focused;
    editor.reset(item);
    $('setting-' + item.id)?.focus({ preventScroll: true });
  };
  dialog.onkeydown = (ev) => {
    if (ev.isComposing) return;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      previous();
    } else if (ev.altKey && ev.key === 'Backspace' && focused && !reset.disabled) {
      ev.preventDefault();
      reset.click();
    } else if (ev.key === 'Enter' && ev.target === find) {
      ev.preventDefault();
      controls.querySelector('.settingHit')?.click();
    } else if (ev.key === 'Tab') {
      const all = [...dialog.querySelectorAll('button,input,select,summary,[tabindex="0"]')]
        .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
      const last = all.at(-1), first = all[0];
      if ((ev.shiftKey && ev.target === first) || (!ev.shiftKey && ev.target === last)) {
        ev.preventDefault();
        (ev.shiftKey ? last : first).focus();
      }
    }
  };
  dialog.oncancel = (ev) => { ev.preventDefault(); previous(); };
  function guardReload(ev) {
    if (!dialog.open || !dirty()) return;
    ev.preventDefault();
    ev.returnValue = true;
  }
  dialog.querySelector('[data-close]').onclick = close;
  dialog.onclose = () => {
    if (dialog.open) return;
    window.removeEventListener('beforeunload', guardReload);
    editor?.dispose?.();
    editor = null;
    dispose();
    controls.replaceChildren();
    if (!document.querySelector('dialog[open]')) $('settings').focus({ preventScroll: true });
  };
  find.oninput = search;
  back.onclick = previous;
  return {
    close,
    home: () => visit(pages.get('')),
    open() {
      if (dialog.open) return;
      history.length = 0;
      dialog.showModal();
      window.addEventListener('beforeunload', guardReload);
      fit();
      const saved = last.get(workspace());
      show({ node: saved && available(saved) ? saved : pages.get(''), start: true });
    },
  };
}
