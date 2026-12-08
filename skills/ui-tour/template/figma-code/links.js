// ui-tour → Figma, step 3 of 3 (code for `use_figma`, Figma Plugin API), after every layout chunk
// and the uploads. figma.cjs prepends `const LINKS = { page, start, flowName }`. Every "→ <screen>" chip
// of a card navigates to that screen's card in prototype mode; the first menu screen is the flow start.
// Returns JSON: { links, missing }.

const page = figma.root.children.find((p) => p.name === LINKS.page);
if (!page) throw new Error('page not found: ' + LINKS.page + ' (run the layout scripts first)');
await figma.setCurrentPageAsync(page);

const cards = {};
for (const n of page.findAll((n) => n.type === 'FRAME' && !!n.parent && (n.parent.type === 'SECTION' || n.parent.type === 'PAGE'))) cards[n.name] = n;

let links = 0;
const missing = [];
for (const name of Object.keys(cards)) {
  const row = cards[name].findOne((n) => n.name === 'links');
  if (!row) continue;
  for (const chip of row.children) {
    if (chip.name.indexOf('→ ') !== 0) continue;
    const dest = cards[chip.name.slice(2)];
    if (!dest) { missing.push(name + ' → ' + chip.name.slice(2)); continue; }
    await chip.setReactionsAsync([{ trigger: { type: 'ON_CLICK' }, actions: [{ type: 'NODE', destinationId: dest.id, navigation: 'NAVIGATE', transition: null }] }]);
    links++;
  }
}
if (LINKS.start && cards[LINKS.start]) page.flowStartingPoints = [{ nodeId: cards[LINKS.start].id, name: LINKS.flowName }];

return JSON.stringify({ links: links, missing: missing });
