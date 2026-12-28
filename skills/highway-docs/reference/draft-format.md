# Draft format

The keys are in Portuguese because they are the ones in `js/data.js`. All files in the draft folder
are joined. Leave out any optional field the material does not give: never write "N/A", "?" or a guess.

```json
{
  "servicos": {
    "credit-bureau": {
      "nome": "Credit bureau",
      "tipo": "externo",
      "confirmar": ["interno"],
      "descricao": "Score and restrictions of the customer.",
      "trecho": "Credit bureau: score and restrictions"
    }
  },
  "paginas": [
    {
      "id": "credit-analysis",
      "nome": "Credit analysis",
      "rota": "/proposal/analysis",
      "descricao": "Waits for the credit decision.",
      "trecho": "## Credit analysis",
      "momentos": [
        {
          "nome": "On submit",
          "chamadas": [
            {
              "servico": "credit-bureau",
              "metodo": "GET",
              "rota": "/score/{id}",
              "assincrona": false,
              "trecho": "GET /score/{id}"
            }
          ]
        }
      ]
    }
  ],
  "pendencias": ["The material does not give the route of the insurance service."],
  "ignorados": [{ "trecho": "| Owner | Squad A |", "motivo": "Team information, not a call." }]
}
```

| Field | Required | Notes |
|---|---|---|
| `servicos.<id>` | yes | lowercase letters, digits and hyphens |
| `nome`, `tipo` | yes | `nome` is what people call it, short |
| `trecho` (service) | yes | from the line that best describes it: a catalog or description first, else the matrix header or the call |
| `trecho` | yes, on every service, page, call and `ignorados` | literal piece of one line, 3+ characters |
| `paginas[].id` | no | made from `nome` when missing |
| `momentos[].nome` | no | when the calls happen: "On open", "On submit". Derive it from the text ("types the plate" → "On typing the plate"). Nothing in the text → leave out, and the page shows "Chamadas" |
| `metodo`, `rota` | no | `rota` must appear in the source exactly as you wrote it |
| `confirmar` | no | other possible types, see types.md |

Order matters: pages in journey order, calls in the order they happen, else in the order of the text.
A call without a moment keeps its place in that order: open a new moment without `nome` there. Only a
call the text gives no place for (it is just in the matrix) goes first.

## Reading each layout

**Matrix, services in the columns.** One call per marked cell. All calls of a row share the row as `trecho`.

```
| Exit     | Customers | Bureau | Events |
|----------|-----------|--------|--------|
| Analysis | X         | X      | async  |
```
→ page "Analysis" with 3 calls, each with `"trecho": "| Analysis | X | X | async |"`. The Events call
gets `"assincrona": true`. Extra spaces do not matter. An empty cell, "-" or "no" is not a call.

**Matrix, pages in the columns.** Same thing turned: each marked cell is a call of the page in that
column, and the `trecho` is the row of the service.

**List per page.** The heading is the page, each item is a call.

```
### Exit 3 - Contract
- on open: contracts-api GET /contracts/{id}
- after signing, publishes contract.signed
```
→ two moments: "On open" and "After signing". The second call is `fila`, `"metodo": "EVENTO"`,
`"rota": "contract.signed"`.

**Prose.** One sentence may hold several calls: use the piece of the sentence that states each one.

**The same call in two places** (a matrix and a detailed section): write it once, with the more detailed
data, and put the matrix row in `ignorados` naming what it repeats. When only some cells of the row are
repeated, do both: calls quoting the row for the missing ones, and the row in `ignorados`. The script then checks that the page
has at least as many services as the row has marked cells.

```json
{ "trecho": "| Analysis | X | X | async |", "motivo": "Repeated in the detail section.", "pagina": "analysis" }
```

- `pagina`: id of the page, when the row is a page. `servico`: id of the service, when the row is a service.
- A service marked in the row but absent from the detail still needs its call: quote the row in it.

**A matrix column whose marks are not calls** ("Critical", "In production"): name it once in
`99-notes.json`, as written in the header. Its marks stop counting. Never invent a call for it.

```json
{ "colunasIgnoradas": ["Critical"] }
```

**Symbols in the cells.** The script knows x, ✓, ✅, ☑, ●, yes/sim, sync/async (also with a note: "X¹", "✅ async")
and cells with a method and a route. `GET /a<br>POST /b` in one cell is two calls. For anything else, say
in `99-notes.json` whether the symbol is a call:

```json
{ "marcas": { "L": true, "E": true, "?": false } }
```

Declare single symbols only: "L¹" and "L E" are then understood. A cell with two symbols ("L E", read and
write) is one call, unless the material gives a route for each.

**Several services in one cell** (`| Offer | bureau, pricing, events |`): one call for each, all quoting the row.

**Diagrams** (Mermaid): an arrow from the page to a service is a call; between two services, a link
(below). When it repeats something you already have, put the line in `ignorados`.

## Links
Both are optional and each one needs its own `trecho`. `motivo` is a few words, in the language of the material.

```json
{
  "servicos": { "credit-engine": { "...": "...", "usa": [
    { "servico": "bureau", "motivo": "reads the score", "trecho": "credit-engine queries the bureau" }] } },
  "paginas": [{ "...": "...", "dependeDe": [
    { "pagina": "analysis", "motivo": "only opens when approved", "trecho": "Contract only opens after an approved analysis" }] }]
}
```

- `usa` (service → service): the material says one service calls, reads, writes to, publishes to or feeds from
  another. "X publishes to topic T" is X `usa` T; "Y consumes T" is Y `usa` T. A call made by the page is not a link.
- `dependeDe` (page → page): the material says a page needs another one: requires, only after, blocked until,
  uses the result of. Being next in the journey, or calling the same service, is **not** a dependency.
- Direction: who needs goes first. Not sure a link exists → leave it out and add a line to `pendencias`.
