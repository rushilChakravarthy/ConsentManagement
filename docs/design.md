# Design

## Where decisions are made

Phones show things and send choices. Servers decide. An app on someone's phone can be modified, so the shop's server, not the shop app, checks consent before it reads past purchases.

```mermaid
flowchart LR
  K[Consent Keeper app] --> S[Consent service]
  A[Shop app] --> B[Shop server with the SDK]
  A -. opens to ask .-> K
  K -. returns the answer .-> A
  B -- check --> S
  S -- alert --> B
  S --> D[(PostgreSQL)]
  S --> C[Signed checkpoints, outside the database]
```

`server/src/domain.ts` holds every consent rule as plain functions, with no database or clock. The rest of the server loads facts, asks those functions, and saves the result.

## History and what it can prove

Each organization has one chain. An entry's SHA-256 hash covers its content and the hash before it. The consent and its entry are saved in one transaction, so neither exists without the other.

| Someone… | Found by |
| --- | --- |
| edits, removes, reorders or inserts an entry | recalculating the chain, which names the first bad entry |
| cuts entries off the end | comparing with the last signed checkpoint |
| cuts entries added after the last checkpoint | **not found** |
| controls the database, the checkpoint files and the signing key | **not found** |

Checkpoints are made every hour and whenever someone taps the button. Two locks stop the service itself from changing the past: its database role has no right to update or delete entries, and a trigger refuses it for every role.

## Personal data

- The consent service stores a name, an email, a password hash and the choices. Nothing else about a person.
- Each app gets its own random id for a person. Organizations never see a name or an email.
- The history holds those ids only. Deleting an account removes the link between the id and the person, and the chain still passes its check.
- Request logs hold the method and path only. Passwords and tokens are never logged.

## Known limits

- **No push notifications.** When a notice gets wider, checks are denied at once and the app shows "Paused until you answer", but the phone does not buzz. This needs a Firebase project.
- **Organization screens are in English only.** Screens for individuals are in English and Hindi.
- **Signing key changes are manual.** The SDK fetches the new key by itself, but checkpoints signed with an old key would no longer verify.
- **One server process is assumed** for request limits and checkpoint files.
- **Without a web domain, links open a page first** and the person taps a button to open the app.
