// Run: node --test skills/highway-docs/tests/highway.test.cjs
// Uses the loan-highway folder that holds this skill, or the one next to this repo; set LOAN_HIGHWAY for another.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.join(__dirname, '../scripts/highway.cjs');
const SOURCE = path.join(__dirname, 'fixtures/matrix.md');
const ORIGIN = process.env.LOAN_HIGHWAY ?? [
  path.join(__dirname, '../../../..'), // inside loan-highway/.claude/skills
  path.join(__dirname, '../../../../ai-projects-playground/pocs/loan-highway'),
].find((dir) => fs.existsSync(path.join(dir, 'js/types.js'))) ?? '';
const skip = !fs.existsSync(path.join(ORIGIN, 'js/types.js')) && 'loan-highway not found';

const row = (name, cells) => `| ${name} | ${cells.join(' | ')} |`;
const analysis = row('Analysis', ['', 'X', '', 'async']);
const contract = row('Contract', ['', '', 'X', 'async']);
const draft = () => ({
  servicos: {
    login: { nome: 'Login', tipo: 'autenticacao', trecho: '| Login |' },
    bureau: { nome: 'Bureau', tipo: 'externo', trecho: '**Bureau**: external provider' },
    contracts: { nome: 'Contracts', tipo: 'interno', confirmar: ['banco', 'interno'], trecho: '**Contracts**: owns the contract table' },
    events: { nome: 'Events', tipo: 'fila', trecho: '| Events |' },
  },
  paginas: [
    { nome: 'Home', trecho: '| Home ', momentos: [{ chamadas: [{ servico: 'login', trecho: row('Home', ['X', '', '', '']) }] }] },
    { nome: 'Analysis', trecho: '| Analysis', momentos: [{ chamadas: [
      { servico: 'bureau', metodo: 'get', rota: 'https://bureau.internal.example/score/{id}', trecho: analysis },
      { servico: 'events', assincrona: true, trecho: analysis }] }] },
    { nome: 'Contract', trecho: '| Contract ', momentos: [{ chamadas: [
      { servico: 'contracts', trecho: contract }, { servico: 'events', assincrona: true, trecho: contract }] }] },
  ],
  pendencias: ['No route for Contracts.'],
  ignorados: [{ trecho: '* Team: Squad A', motivo: 'Team information.' }],
});

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'highway-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(ORIGIN, 'js'), path.join(dir, 'js'), { recursive: true });
  const file = path.join(dir, 'draft.json');
  const target = path.join(dir, 'js/data.js');
  return {
    dir, target,
    // Same check against any Markdown text, for layouts the fixture does not have.
    text(markdown, json) {
      const source = path.join(dir, 'source.md');
      fs.writeFileSync(file, JSON.stringify(json));
      fs.writeFileSync(source, markdown);
      return spawnSync('node', [SCRIPT, 'build', '--site', dir, '--draft', file, '--source', source], { encoding: 'utf8' }).stdout;
    },
    run(json, ...extra) {
      fs.writeFileSync(file, JSON.stringify(json));
      return spawnSync('node', [SCRIPT, 'build', '--site', dir, '--draft', file, '--source', SOURCE, ...extra], { encoding: 'utf8' });
    },
    data() {
      const context = {};
      new Function('globalThis', fs.readFileSync(target, 'utf8'))(context);
      return context.LOAN_HIGHWAY;
    },
  };
}

test('preview does not write; --write does, and a second run changes nothing', { skip }, (t) => {
  const site = setup(t);
  const before = fs.readFileSync(site.target, 'utf8');
  const preview = site.run(draft());
  assert.equal(preview.status, 0, preview.stdout + preview.stderr);
  assert.doesNotMatch(preview.stdout, /not used|do not match/);
  assert.equal(fs.readFileSync(site.target, 'utf8'), before);

  site.run(draft(), '--write');
  const data = site.data();
  assert.deepEqual(data.paginas.map((p) => [p.id, p.km]), [['home', 10], ['analysis', 20], ['contract', 30]]);
  assert.deepEqual(data.servicos.contracts.confirmar, ['banco']);
  assert.deepEqual(data.paginas[1].momentos[0].chamadas[0], { servico: 'bureau', metodo: 'GET', rota: '/score/{id}' });
  assert.equal(fs.readFileSync(path.join(site.dir, 'js/data.backup.js'), 'utf8'), before);
  assert.match(site.run(draft(), '--write').stdout, /Nothing changed/);
});

test('rejects invented items, invented routes and unknown types', { skip }, (t) => {
  const site = setup(t);
  const bad = draft();
  bad.servicos.insurance = { nome: 'Insurance', tipo: 'magic', trecho: 'Insurance service' };
  bad.paginas[1].momentos[0].chamadas[0].rota = '/made-up';
  const result = site.run(bad, '--write');
  assert.equal(result.status, 1);
  for (const text of [/Insurance service/, /"magic" does not exist/, /"\/made-up" is not in the source/]) assert.match(result.stdout, text);
  assert.match(fs.readFileSync(site.target, 'utf8'), /exemplo: true/);
});

test('reports skipped lines and matrix cells', { skip }, (t) => {
  const partial = draft();
  partial.ignorados = [];
  partial.paginas[1].momentos[0].chamadas.pop();
  const site = setup(t);
  const { stdout, status } = site.run(partial, '--write');
  assert.equal(status, 1);
  assert.match(stdout, /RESULT: INCOMPLETE/);
  assert.match(fs.readFileSync(site.target, 'utf8'), /exemplo: true/);
  assert.match(stdout, /not used[^]*Squad A/);
  assert.match(stdout, /2 marked cells, 1 calls/);
});

test('a matrix row skipped as repeated is checked against its page', { skip }, (t) => {
  const site = setup(t);
  const json = draft();
  const [bureau, events] = json.paginas[1].momentos[0].chamadas;
  bureau.trecho = 'GET https://bureau.internal.example/score/{id}';
  events.trecho = '| Events |';
  const skipped = { trecho: analysis, motivo: 'Repeated.' };
  json.ignorados.push(skipped);
  assert.match(site.run(json).stdout, /add "pagina" or "servico"/);
  skipped.pagina = 'analysis';
  assert.match(site.run(json).stdout, /RESULT: OK/);
  json.paginas[1].momentos[0].chamadas.pop();
  assert.match(site.run(json).stdout, /2 marked cells, but "analysis" covers only 1/);
});

test('colunasIgnoradas takes a column out of the count, and must exist', { skip }, (t) => {
  const json = draft();
  json.paginas[1].momentos[0].chamadas.pop();
  json.paginas[2].momentos[0].chamadas.pop();
  json.colunasIgnoradas = ['Events'];
  assert.match(setup(t).run(json).stdout, /RESULT: OK/);
  json.colunasIgnoradas = ['Critical'];
  assert.match(setup(t).run(json).stdout, /no table has a column named "Critical"/);
});

test('keeps names and types settled by hand', { skip }, (t) => {
  const site = setup(t);
  site.run(draft(), '--write');
  const edited = fs.readFileSync(site.target, 'utf8').replace('nome: "Contracts", tipo: "interno"', 'nome: "Contract base", tipo: "banco"');
  fs.writeFileSync(site.target, edited);
  const result = site.run(draft(), '--write');
  assert.match(result.stdout, /Hand edits kept/);
  const { contracts } = site.data().servicos;
  assert.deepEqual([contracts.nome, contracts.tipo, contracts.confirmar], ['Contract base', 'banco', undefined]);
});

test('blocks credentials and personal data', { skip }, (t) => {
  const leak = draft();
  leak.pendencias = ['Ask 123.456.789-09 about it'];
  const result = setup(t).run(leak);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /looks like a CPF/);
});

test('outline lists sections with their counts', () => {
  const { stdout } = spawnSync('node', [SCRIPT, 'outline', '--source', SOURCE], { encoding: 'utf8' });
  assert.match(stdout, /1-8 {2}# Integration notes {2}\[3\]/);
  assert.match(stdout, /## Details {2}\[3\]/);
});

// Two services, one page; `calls` are [service, quote] pairs.
const small = (page, calls, notes = {}) => ({
  servicos: {
    bureau: { nome: 'Bureau', tipo: 'externo', trecho: 'Bureau' },
    pricing: { nome: 'Pricing', tipo: 'interno', trecho: 'Pricing' },
  },
  paginas: [{ nome: 'Offer', trecho: page, momentos: [{ chamadas: calls.map(([servico, trecho]) => ({ servico, trecho })) }] }],
  ...notes,
});
const HEAD = '| Page | Bureau | Pricing |\n|:-:|:-:|:-:|\n';

for (const [name, line] of [
  ['footnotes and notes', '| Offer | X\u00b9 | \u2705 async |'],
  ['method and route', '| Offer | GET /score | POST /price |'],
  ['several routes in one cell', '| Offer | GET /score<br>GET /limits | - |'],
  ['checkbox symbols', '| Offer | \u2611 | x (cache) |'],
]) {
  test(`counts marked cells: ${name}`, { skip }, (t) => {
    const site = setup(t);
    assert.match(site.text(HEAD + line, small('Offer', [['bureau', line]])), /INCOMPLETE[^]*2 marked cells, 1 calls/);
    assert.match(site.text(HEAD + line, small('Offer', [['bureau', line], ['pricing', line]])), /RESULT: OK/);
  });
}

test('asks what an unknown symbol means, once', { skip }, (t) => {
  const site = setup(t);
  const line = '| Offer | L | E |';
  const one = [['bureau', line]];
  assert.match(site.text(HEAD + line, small('Offer', one)), /INCOMPLETE[^]*"L"[^]*"E"/);
  assert.match(site.text(HEAD + line, small('Offer', one, { marcas: { L: true, E: true } })), /2 marked cells, 1 calls/);
  assert.match(site.text(HEAD + line, small('Offer', one, { marcas: { L: true, E: false } })), /RESULT: OK/);
});

test('reads tables without outer pipes', { skip }, (t) => {
  const markdown = 'Page | Bureau | Pricing\n---|---|---\nOffer | X | X\n';
  assert.match(setup(t).text(markdown, small('Offer | X', [['bureau', 'Offer | X | X']])), /2 marked cells, 1 calls/);
});

test('reads HTML tables, one row per <tr>', { skip }, (t) => {
  const markdown = '<table>\n<tr><th>Page</th><th>Bureau</th><th>Pricing</th></tr>\n<tr>\n  <td><b>Offer</b></td>\n  <td>X</td>\n  <td>X</td>\n</tr>\n</table>\n';
  const line = '| Offer | X | X |';
  const site = setup(t);
  assert.match(site.text(markdown, small('| Offer |', [['bureau', line]])), /source.md:3 {2}2 marked cells, 1 calls/);
  assert.match(site.text(markdown, small('| Offer |', [['bureau', line], ['pricing', line]])), /RESULT: OK/);
  const outline = spawnSync('node', [SCRIPT, 'outline', '--source', path.join(site.dir, 'source.md')], { encoding: 'utf8' }).stdout;
  assert.match(outline, /3: \| Offer \| X \| X \|/);
});

test('reports calls in diagrams and prose, but not diagram answers', { skip }, (t) => {
  const markdown = '# Offer\nBureau and Pricing.\nIt calls GET /score first.\n```mermaid\nsequenceDiagram\nWeb->>Pricing: price\nPricing-->>Web: ok\n```\n';
  const out = setup(t).text(markdown, small('# Offer', [['bureau', 'Bureau']]));
  assert.match(out, /not used[^]*GET \/score[^]*Web->>Pricing/);
  assert.doesNotMatch(out, /Pricing-->>Web/);
});

test('equal rows in two tables do not block the result', { skip }, (t) => {
  const line = '| Offer | X | X |';
  const markdown = `${HEAD}${line}\n\ntext\n\n${HEAD}${line}\n`;
  assert.match(setup(t).text(markdown, small('Offer', [['bureau', line], ['pricing', line]])), /RESULT: OK/);
});

test('points out a service named on a line that has no call from it', { skip }, (t) => {
  const markdown = '| Page | Calls |\n|---|---|\n| Offer | Bureau, Pricing |\n';
  const line = '| Offer | Bureau, Pricing |';
  const site = setup(t);
  assert.match(site.text(markdown, small('| Offer', [['bureau', line]])), /named on a line[^]*pricing/);
  assert.doesNotMatch(site.text(markdown, small('| Offer', [['bureau', line], ['pricing', line]])), /named on a line/);
});

test('page routes are checked and lose the host too', { skip }, (t) => {
  const site = setup(t);
  const json = small('# Offer', [['bureau', 'Bureau, Pricing']]);
  json.paginas[0].rota = 'https://app.internal.example/offer';
  assert.match(site.text('# Offer\nBureau, Pricing', json), /route "https:\/\/app.internal.example\/offer" is not in the source/);
});

test('symbols combine and take footnotes', { skip }, (t) => {
  const site = setup(t);
  const line = '| Offer | L E | P\u00b9 |';
  const marcas = { L: true, E: true, P: false };
  assert.match(site.text(HEAD + line, small('Offer', [['bureau', line]], { marcas })), /RESULT: OK/);
  assert.match(site.text(HEAD + line, small('Offer', [['bureau', line]], { marcas: { ...marcas, P: true } })), /2 marked cells, 1 calls/);
});

test('links need proof and a target, and hand-made ones are kept', { skip }, (t) => {
  const site = setup(t);
  const json = draft();
  json.servicos.contracts.usa = [{ servico: 'events', motivo: 'publishes', trecho: contract }];
  json.paginas[2].dependeDe = [{ pagina: 'analysis', trecho: '| Contract ' }];
  assert.match(site.run(json, '--write').stdout, /2 links[^]*contracts uses events[^]*contract depends on analysis/);
  assert.deepEqual(site.data().servicos.contracts.usa, [{ servico: 'events', motivo: 'publishes' }]);
  assert.deepEqual(site.data().paginas[2].dependeDe, [{ pagina: 'analysis' }]);

  json.servicos.contracts.usa = [];
  assert.match(site.run(json).stdout, /contracts.usa: kept the link to "events"/);
  json.servicos.contracts.usa = [{ servico: 'ghost', trecho: contract }];
  assert.match(site.run(json).stdout, /ERRORS[^]*ghost/);
  json.servicos.contracts.usa = [{ servico: 'events', trecho: 'contracts feed the events' }];
  assert.match(site.run(json).stdout, /link 1 \(events\): "trecho" not found/);
});

test('--version writes its own file and adds its button once', { skip: skip || (!fs.existsSync(path.join(ORIGIN, 'js/versions.js')) && 'site without versions') }, (t) => {
  const site = setup(t);
  const read = (file) => fs.readFileSync(path.join(site.dir, 'js', file), 'utf8');
  const [first, list] = [read('data.js'), read('versions.js')];
  const flags = ['--version', 'v9', '--name', "New 'flow'"];
  assert.match(site.run(draft(), ...flags).stdout, /New version "v9"/);
  assert.equal(read('versions.js'), list);

  assert.match(site.run(draft(), ...flags, '--write').stdout, /js\/data-v9.js written/);
  assert.equal(read('data.js'), first);
  assert.match(read('data-v9.js'), /exemplo: false/);
  assert.match(site.run(draft(), ...flags, '--write').stdout, /Nothing changed/);
  const context = {};
  new Function('globalThis', read('versions.js'))(context);
  assert.deepEqual(context.HIGHWAY_VERSIONS.filter((v) => v.id === 'v9'), [{ id: 'v9', nome: "New 'flow'", arquivo: 'js/data-v9.js' }]);
});
