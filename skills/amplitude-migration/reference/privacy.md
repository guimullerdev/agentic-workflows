# Personal data

This is engineering guidance, not legal advice: the company's privacy lead or DPO approves the final list.

## Classes and recommendation
| Class | Examples | Recommend | Why |
|---|---|---|---|
| `secret` | password, token, one-time code, CVV, full card number | `drop`, not negotiable | A leak gives access. Card data brings PCI DSS |
| `special_category` | health, religion, race, union, sexual life, biometrics | `drop` | Sensitive under LGPD art. 5 II and GDPR art. 9 |
| `government_id` | CPF, CNPJ, RG, CNH, PIS, passport | `drop`; use the internal id | Analytics needs to tell users apart, not to know who they are. A CNPJ identifies a company, but a sole trader's points to a person |
| `financial` | account, Pix key, salary, income | `drop` or `bucket` | A range answers the question |
| `contact`, `identity` | e-mail, phone, address, name, birth date | `drop` or `derive` | E-mail domain, state, age range |
| `location` | coordinates, IP | `derive` | City or state |
| free text, search, errors | `query`, `comment`, `error.message` | `derive` | People type anything. Send length, result count, error code |

A name is a hint, not proof: `ref: form.phone` is a phone, `buttonName` is not a person.

## Decisions
| Decision | Meaning | Enforced by |
|---|---|---|
| `allow` | raw value, only in the events of `scope` | catalog entry + `RAW_ALLOWED` with the decision id |
| `mask` | the filter replaces it (`[cpf]`) | `privacy.ts` |
| `derive` / `bucket` | send something computed from it: `hasCnpj`, `personType`, `ageRange` | the caller, before `track()` |
| `pseudonymize` | keyed hash (HMAC) made **on the server** | the API returns the ready value |
| `drop` | not sent | absent from the catalog |
| `pending` | no answer yet: same as `drop` | absent from the catalog |

- **A plain hash of a CPF, CNPJ or phone does not protect it.** There are few enough values to try them all. Hashing in
  the browser does not help either, since the salt is public. A keyed hash is still personal data.
- Most requests for the CPF want something else: "is it the same person?" → internal id; "person or company?" →
  `personType`; "was it filled in?" → `documentProvided: true`. Offer that next to the question.
- `allow` needs: purpose, legal basis, who sees it in Amplitude, retention, and how deletion requests are met.

## Where it leaks without anyone calling `track()`
URL path and query (`/customer/:cpf`, `?email=`) · page title · referrer · text of clicked elements ·
`id` and `class` · Session Replay (text and HTML attributes such as `title`, `placeholder`) · network tracking URLs ·
form `action` · error messages · the user id itself.
The right fix for personal data in a URL is the URL. The filter is the safety net.

## Defense in layers
1. **Catalog:** typed events, unknown properties dropped at run time. Stops `...form`.
2. **Filter:** e-mail, CPF, CNPJ (numeric and alphanumeric) and secrets by pattern, in every event, autocapture included.
   Check digits avoid masking order numbers. It does not recognize names or addresses: only layer 1 does.
3. **SDK settings:** autocapture off where it is not needed, remote configuration off, masks in the markup.
4. **Test:** fill the forms with fake data and assert on the outgoing request.
5. **Amplitude:** block or drop unexpected events and properties in Data; limit who can see what is sensitive.
