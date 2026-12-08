// ui-tour → Figma, step 1 of 3 (code for the Figma MCP tool `use_figma`, Figma Plugin API).
// figma.cjs prepends `const DATA = {...}` (one chunk of screens). Creates or reuses the page DATA.page,
// adds the summary card (first chunk), one section per route group and one card per screen with an
// empty "shot" rectangle per viewport, sized to the screenshot. Returns JSON: { layers: { image file →
// rectangle id }, cards: { screen id → card id } }. Then `upload_assets` fills each rectangle.

const COLOR = {
  card: hex('#ffffff'), ink: hex('#1f2328'), muted: hex('#57606a'), line: hex('#d0d7de'), shot: hex('#eaeef2'),
  bad: hex('#cf222e'), warn: hex('#9a6700'), ok: hex('#1a7f37'), accent: hex('#0969da'), chip: hex('#ddf4ff'), page: hex('#f6f8fa')
};
function hex(h) { const n = parseInt(h.slice(1), 16); return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 }; }
function solid(c) { return [{ type: 'SOLID', color: c }]; }

await figma.loadFontAsync({ family: 'Inter', style: 'Regular' });
await figma.loadFontAsync({ family: 'Inter', style: 'Semi Bold' });
await figma.loadFontAsync({ family: 'Inter', style: 'Bold' });

let page = figma.root.children.find((p) => p.name === DATA.page);
if (!page) { page = figma.createPage(); page.name = DATA.page; }
await figma.setCurrentPageAsync(page);
page.backgrounds = solid(COLOR.page);

function text(chars, size, color, style) {
  const t = figma.createText();
  t.fontName = { family: 'Inter', style: style || 'Regular' };
  t.characters = String(chars);
  t.fontSize = size;
  t.fills = solid(color);
  return t;
}
function stack(direction, gap, pad) {
  const f = figma.createFrame();
  f.layoutMode = direction;
  f.primaryAxisSizingMode = 'AUTO';
  f.counterAxisSizingMode = 'AUTO';
  f.itemSpacing = gap;
  f.paddingTop = f.paddingBottom = f.paddingLeft = f.paddingRight = pad || 0;
  f.fills = [];
  f.clipsContent = false;
  return f;
}
// New nodes land on the current page as soon as they are created: leave the ones being placed out.
function bottomOf(nodes, skip) {
  let y = -Infinity;
  for (const n of nodes) if (!skip || skip.indexOf(n) < 0) y = Math.max(y, n.y + n.height);
  return y === -Infinity ? 0 : y;
}
// A block that grew pushes down every top-level node that started below its old bottom.
function shiftBelow(from, delta, except) {
  if (delta > 0) for (const n of page.children) if (n !== except && n.y >= from - 1) n.y += delta;
}
function levelColor(level) { return level === 'bad' ? COLOR.bad : level === 'warn' ? COLOR.warn : COLOR.ok; }

const result = { page: page.id, layers: {}, cards: {} };
const GAP = 80;

if (DATA.summary) {
  const s = DATA.summary;
  const box = stack('VERTICAL', 14, 40);
  box.name = 'ui-tour · ' + DATA.run;
  box.fills = solid(COLOR.card);
  box.cornerRadius = 16;
  box.strokes = solid(COLOR.line);
  box.appendChild(text(s.title, 44, COLOR.ink, 'Bold'));
  box.appendChild(text(s.subtitle, 18, COLOR.muted));
  if (s.problems.length) {
    box.appendChild(text(s.problemsTitle, 20, COLOR.ink, 'Semi Bold'));
    box.appendChild(text(s.problems.join('\n'), 16, COLOR.bad));
  }
  if (s.menu) box.appendChild(text(s.menu, 16, COLOR.muted));
  if (s.skipped) box.appendChild(text(s.skipped, 14, COLOR.muted));
  page.appendChild(box);
  // Running the same script again (after a failed call) replaces the summary in place.
  const old = page.children.find((n) => n.type === 'FRAME' && n.name === box.name && n !== box);
  if (old) {
    box.x = old.x;
    box.y = old.y;
    const oldBottom = old.y + old.height;
    old.remove();
    shiftBelow(oldBottom, box.y + box.height - oldBottom, box);
  } else {
    box.x = 0;
    box.y = page.children.length > 1 ? bottomOf(page.children, [box]) + GAP * 2 : 0;
  }
}

function card(s) {
  const f = stack('VERTICAL', 14, 28);
  f.name = s.id;
  f.fills = solid(COLOR.card);
  f.cornerRadius = 14;
  f.strokes = solid(COLOR.line);
  f.strokeWeight = 1;

  const head = stack('HORIZONTAL', 12, 0);
  head.counterAxisAlignItems = 'CENTER';
  const dot = figma.createEllipse();
  dot.resize(14, 14);
  dot.fills = solid(levelColor(s.level));
  head.appendChild(dot);
  head.appendChild(text(s.n + ' · ' + s.title, 26, COLOR.ink, 'Bold'));
  f.appendChild(head);
  f.appendChild(text(s.route === s.path ? s.route : s.route + '    ' + s.path, 15, COLOR.muted));

  const shots = stack('HORIZONTAL', 28, 0);
  for (const im of s.images) {
    const col = stack('VERTICAL', 8, 0);
    col.appendChild(text(im.viewport + ' · ' + im.cssWidth + ' px' + (im.cropped ? ' · ' + DATA.labels.cropped : ''), 13, COLOR.muted));
    const r = figma.createRectangle();
    r.name = im.file;
    r.resize(Math.max(1, Math.round(im.cssWidth * DATA.scale)), Math.max(1, Math.round(im.cssHeight * DATA.scale)));
    r.fills = solid(COLOR.shot);
    r.cornerRadius = 8;
    r.strokes = solid(COLOR.line);
    r.strokeWeight = 1;
    col.appendChild(r);
    shots.appendChild(col);
    result.layers[im.file] = r.id;
  }
  f.appendChild(shots);

  if (s.problems.length) f.appendChild(text(s.problems.join('\n'), 15, COLOR.bad, 'Semi Bold'));
  if (s.leadsTo.length) {
    const row = stack('HORIZONTAL', 8, 0);
    row.name = 'links';
    row.counterAxisAlignItems = 'CENTER';
    row.appendChild(text(DATA.labels.leadsTo, 14, COLOR.muted));
    for (const to of s.leadsTo) {
      const chip = stack('HORIZONTAL', 0, 0);
      chip.name = '→ ' + to;
      chip.paddingLeft = chip.paddingRight = 12;
      chip.paddingTop = chip.paddingBottom = 5;
      chip.cornerRadius = 999;
      chip.fills = solid(COLOR.chip);
      chip.appendChild(text(DATA.titles[to] || to, 14, COLOR.accent, 'Semi Bold'));
      row.appendChild(chip);
    }
    f.appendChild(row);
  }
  const link = text(s.url, 13, COLOR.accent);
  link.hyperlink = { type: 'URL', value: s.url };
  f.appendChild(link);
  result.cards[s.id] = f.id;
  return f;
}

// One section per route group. A group split across scripts adds rows to its section; a card that
// is already there (same script run again) is replaced in place.
for (const g of DATA.groups) {
  let section = page.children.find((n) => n.type === 'SECTION' && n.name === g.name);
  const oldBottom = section ? section.y + section.height : null;
  if (!section) {
    section = figma.createSection();
    section.name = g.name;
    page.appendChild(section);
    section.x = 0;
    section.y = bottomOf(page.children, [section]) + GAP * 2;
  }
  const fresh = [];
  for (const id of g.screens) {
    const s = DATA.screens.find((v) => v.id === id);
    if (!s) continue;
    const old = section.children.find((n) => n.name === s.id);
    const c = card(s);
    section.appendChild(c);
    if (old) { c.x = old.x; c.y = old.y; old.remove(); } else fresh.push(c);
  }
  const kept = section.children.filter((n) => fresh.indexOf(n) < 0);
  let x = GAP;
  let y = kept.length ? bottomOf(kept) + GAP : GAP;
  let rowHeight = 0;
  let col = 0;
  for (const c of fresh) {
    if (col === DATA.columns) { x = GAP; y += rowHeight + GAP; rowHeight = 0; col = 0; }
    c.x = x;
    c.y = y;
    x += c.width + GAP;
    rowHeight = Math.max(rowHeight, c.height);
    col++;
  }
  let right = 0;
  let bottom = 0;
  for (const n of section.children) { right = Math.max(right, n.x + n.width); bottom = Math.max(bottom, n.y + n.height); }
  section.resizeWithoutConstraints(Math.max(right + GAP, 400), bottom + GAP);
  if (oldBottom !== null) shiftBelow(oldBottom, section.y + section.height - oldBottom, section);
}

return JSON.stringify(result);
