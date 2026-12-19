const paths = {
  brand: '<path d="M4.5 7.4 12 3l7.5 4.4L12 12 4.5 7.4Z"/><path d="m4.5 12 7.5 4.6 7.5-4.6M4.5 16.6 12 21l7.5-4.4"/>',
  overview: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.2"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.2"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.2"/>',
  grid: '<rect x="3.8" y="4" width="16.4" height="16" rx="2"/><path d="M9 4v16"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5-9-5Zm0 4.8 9 5 9-5M3 17l9 5 9-5"/>',
  sparkle: '<path d="M11 3.2c.7 4.4 2.4 6.1 6.8 6.8-4.4.8-6.1 2.5-6.8 6.8-.8-4.3-2.5-6-6.8-6.8 4.3-.7 6-2.4 6.8-6.8ZM18 14v6m-3-3h6"/>',
  message: '<path d="M20.5 11.8a7.9 7.9 0 0 1-8.3 7.5H4l1.8-3.2a7.2 7.2 0 0 1-2-4.9c0-4.4 3.8-7.7 8.3-7.7 4.7 0 8.4 3.4 8.4 8.3Z"/><path d="M8.3 11.7h.1m3.6 0h.1m3.5 0h.1"/>',
  flag: '<path d="M5 21V4m0 1c6-4 8 4 14 0v10c-6 4-8-4-14 0"/>',
  book: '<path d="M12 6a8 8 0 0 0-8-2v14a8 8 0 0 1 8 2 8 8 0 0 1 8-2V4a8 8 0 0 0-8 2v14"/>',
  shield: '<path d="M12 3.5c3 2.1 5.8 3 8 3.2v5.6c0 4.7-3.5 7.2-8 8.7-4.5-1.5-8-4-8-8.7V6.7c2.2-.2 5-1.1 8-3.2Z"/><path d="m9 12 2 2 4-4"/>',
  calendar: '<rect x="3.5" y="5.5" width="17" height="15" rx="2"/><path d="M7.5 3v5m9-5v5m-13 2h17"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  'arrow-right': '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  'arrow-up-right': '<path d="M6 18 18 6M8 6h10v10"/>',
  'arrow-up': '<path d="M12 20V4M6 10l6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  file: '<path d="M13.5 3.5H6a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9l-6.5-6Zm0 0v6H20M8 13h8m-8 3.5h6"/>',
  sheet: '<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M4 9h16M4 14.5h16M10 9v11.5"/>',
  chart: '<path d="M4 4v16h16M8 16v-5m5 5V7m5 9v-8"/>',
  bolt: '<path d="m13 2-8 12h6l-.5 8 8.5-12h-6L13 2Z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4.5v2"/>',
  check: '<path d="m4.5 12 5 5 10-10"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4.5 4.5"/>',
  pencil: '<path d="m4 16 11-11 4 4L8 20H4v-4Zm9-9 4 4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  download: '<path d="M12 4v12m-5-5 5 5 5-5M4 17v3h16v-3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-1.4 6m1.4-6V5m0 6h-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
};

export function icon(name, size = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': 1.65, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': true,
  })) svg.setAttribute(key, value);
  svg.innerHTML = paths[name] || paths.file;
  return svg;
}

export function node(tag, attrs = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') element.className = value;
    else if (key.startsWith('on')) element.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) element.setAttribute(key, '');
    else element.setAttribute(key, value);
  }
  element.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
  return element;
}

export function button(label, { icon: glyph, style = 'secondary', onClick, disabled, ...attrs } = {}) {
  return node('button', { type: 'button', class: 'button ' + style, onclick: onClick, disabled, ...attrs }, glyph && icon(glyph, 16), label);
}

export function link(label, page, glyph = 'arrow-right') {
  return node('a', { class: 'text-link', href: '#' + page }, label, glyph && icon(glyph, 15));
}

export function chip(label, style = '', glyph = '') {
  return node('span', { class: 'chip ' + style }, glyph && icon(glyph, 14), label);
}

export function empty(title, detail, action) {
  return node('div', { class: 'card empty' }, node('span', { class: 'round-icon lavender' }, icon('layers', 22)),
    node('h2', {}, title), node('p', {}, detail), action);
}

const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dayFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export function dateLabel(value) {
  if (!value) return 'Undated';
  return (value.length === 7 ? monthFormat : dayFormat).format(new Date(value));
}

export function sourceStyle(type) {
  return {
    journal: ['book', 'lavender', 'Journal'], calendar: ['calendar', 'blue', 'Calendar'],
    spreadsheet: ['sheet', 'mint', 'Spreadsheet'], project: ['flag', 'sun', 'Project log'], notes: ['file', 'lavender', 'Notes'],
  }[type] || ['file', 'lavender', 'Notes'];
}
