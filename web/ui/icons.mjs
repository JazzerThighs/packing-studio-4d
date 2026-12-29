const paths = {
  bluetooth: 'm5 6 14 12-7 4V2l7 4L5 18',
  brush: 'M9 13 18 3a2 2 0 0 1 3 3L11 16ZM9 13c-6-1-3 6-7 7 7 2 10-1 9-4',
  sample: 'M14 7l4-4a2 2 0 0 1 3 3l-4 4m-5-5 7 7m-3-2L6 20l-4 1 1-4L13 7M7 13h6',
  erase: 'M2 14 14 2l8 8-11 11H9ZM7 9l8 8M11 21h11',
  edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1ZM14 6l4 4',
  tag: 'M3 3h9l10 10-9 9L3 12Zm6 5a1 1 0 1 1-2 0 1 1 0 1 1 2 0',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  down: 'm6 9 6 6 6-6',
  undo: 'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v2',
  redo: 'm15 5 6 6-6 6m6-6H10a6 6 0 0 0-6 6v2',
  save: 'M12 3v12m-5-5 5 5 5-5M4 14v6h16v-6',
  load: 'M12 16V4m-5 5 5-5 5 5M4 14v6h16v-6',
  folder: 'M2 18V5h7l2 3h10v3M2 19l3-8h17l-3 8Z',
  settings:
    'M9.5 4 10 2h4l.5 2 2 .9 2-.8 2.5 3.4-1.4 1.8.5 2.1 1.9 1-1 4-2.4.1-1.3 1.6.3 2.2-3.6 1.6-1.5-1.8h-2L9 22l-3.6-1.8.3-2.2-1.4-1.7L2 16l-.7-3.9 2-1 .5-2L2.6 7l2.6-3 2.2.9ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 5 2c-1.5 1-2 1.5-2 3m0 3h.01',
  random: 'M3 6h3c5 0 6 12 11 12h4m-3-3 3 3-3 3M3 18h3c2 0 3-2 4-4m4-6c1-2 2-2 4-2h3m-3-3 3 3-3 3',
  filter: 'M3 6h10m4 0h4M3 12h4m4 0h10M3 18h10m4 0h4M13 4v4M7 10v4m10 2v4',
  pin: 'm5 3 14 0-3 3v5l3 4H5l3-4V6ZM12 15v7',
  reset: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  cube: 'M12 2 21 7v10l-9 5-9-5V7ZM3 7l9 5 9-5M12 12v10',
  hyper:
    'M12 1 22 6v12l-10 5-10-5V6Zm0 5 5 3v6l-5 3-5-3V9Zm0 6 10-6m-10 6L2 6m10 6v11M12 1v5M2 18l5-3m15 3-5-3',
  layers: 'm12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5',
  close: 'm6 6 12 12M6 18 18 6',
  plus: 'M4 12h16M12 4v16',
  minus: 'M4 12h16',
  home: 'M3 10V4h6m6 0h6v6m0 4v6h-6m-6 0H3v-6M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  play: 'M6 3 21 12 6 21Z',
  pause: 'M8 4v16m8-16v16',
  swap: 'M3 7h17m-4-4 4 4-4 4m5 6H4m4 4-4-4 4-4',
  orbit: 'M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M4 14C-5 1 30 2 21 14M5 10C1 22 23 24 19 10',
  turn: 'M20 11a8 8 0 0 0-16 0m0 0-3-3m3 3 3-3M4 15a8 8 0 0 0 16 0m0 0-3 3m3-3 3 3',
  check: 'm4 12 5 5L20 6',
  wide: 'M3 9V3h6M3 15v6h6m6 0h6v-6m-6-12h6v6',
  collapse: 'M3 9h6V3M3 15h6v6M21 9h-6V3m6 12h-6v6',
  keep: 'M3 3h18v18H3zM3 10h18M7 6.5h6M7 14h10m-10 3.5h6',
  highlight: 'M3 8V3h5m8 0h5v5m0 8v5h-5M8 21H3v-5M12 7a5 5 0 1 0 .01 0',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
};
export const icon = (k) => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[k] + '"/></svg>';
export const $ = (id) => document.getElementById(id);
export const label = (i) => String(i + 1).padStart(2, '0');
export function mountIcons(root = document) {
  root
    .querySelectorAll('[data-icon]')
    .forEach((el) => el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon)));
}
export function optionList(select, values) {
  select.replaceChildren(...Object.entries(values).map(([k, v]) => new Option(v, k)));
}
export function download(name, data) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
