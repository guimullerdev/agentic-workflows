# Choosing the type

The valid values are the keys of `SITE/js/types.js` (`padrao` is not one of them). The user may have
added types there: read the file and use what fits.

Use the first row that matches **what the material says**:

| Signal in the text | `tipo` |
|---|---|
| login, token, session, SSO, OAuth, Keycloak, Cognito, permissions | `autenticacao` |
| topic, queue, event, publishes, consumes, Kafka, SQS, SNS, RabbitMQ, webhook sent | `fila` |
| Redis, cache, "kept in memory", TTL | `cache` |
| table, schema, query, Oracle, Postgres, Mongo, DynamoDB, "reads from the database" | `banco` |
| upload, bucket, S3, attachment, PDF or image storage | `arquivo` |
| another company, partner, government agency, bureau, "third party", "external", paid provider | `externo` |
| API, microservice, BFF, or a system of the company itself | `interno` |

## When to use `confirmar`
Add it when any of these is true:
- only the name is there, with nothing about what the service is;
- two rows match (a "documents API" may be `interno` or `arquivo`);
- the material contradicts itself (one table says external, another says internal).

`tipo` gets the most likely one, `confirmar` gets the 1 to 3 others. With only a name and no hint:
`"tipo": "interno", "confirmar": ["externo"]`.

Do not add it when the text is explicit. Marking everything makes the mark useless.

## Asynchronous calls
`"assincrona": true` only when the page does not wait for the answer: an event, a message, or text such
as "async", "background", "fire and forget". Type `fila` is normally asynchronous. No information →
leave it out.
