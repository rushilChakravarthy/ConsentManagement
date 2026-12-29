# Consent protocol, version 1.0

How an application asks for consent, checks it and learns that it changed. All messages are JSON over HTTPS. The machine-readable version is [openapi.yaml](openapi.yaml).

The words **app** and **app server** mean the participating application. **Platform** means Consent Keeper.

## Before you start

1. An administrator adds your app in Consent Keeper with its **return link**, an https link that your app opens.
2. They publish a privacy notice that contains your purposes. Each purpose has a code, such as `personalized_offers`, and a list of data types.
3. They create a credential: a client id and a client secret. Keep the secret on your server. Anything inside a phone app can be read by its user.

## 1. Connect

`POST /oauth/token` with the OAuth 2.0 client credentials grant, as a form or as JSON:

```json
{ "grant_type": "client_credentials", "client_id": "ck_…", "client_secret": "cks_…" }
```

You get an `access_token` that lasts 5 minutes. Send it as `Authorization: Bearer …` in every call below. The credential itself is checked on every call, so a revoked one stops at once.

`GET /v1/connection` tells you if everything is set up.

## 2. Ask

`POST /v1/consent-requests`

```json
{ "purposes": ["personalized_offers"], "state": "a-random-value-you-keep", "subject": "sub_…" }
```

`state` is a new random value tied to this person's session on your server. Send `subject` if you already know this person's id.

- `201` `{ "status": "pending", "id": "req_…", "url": "https://…/r/req_…", "expiresAt": "…" }`. Open `url` on the person's phone.
- `200` `{ "status": "answered", "subject": "sub_…", "purposes": { "personalized_offers": "declined" } }`. The person already answered. Do not ask again.

A request works once and ends after 10 minutes.

## 3. Get the answer

The person comes back through your return link:

```
https://shop.example/return?request_id=req_…&state=…&status=completed&code=…
```

1. Check that `state` and `request_id` match the ones in this person's session. If not, stop.
2. If `status` is `no_choice`, there is no code and nothing was granted.
3. From your server, send `POST /v1/consent-requests/{id}/result` with `{ "code": "…" }`. The code works once.

```json
{ "status": "completed", "subject": "sub_…", "purposes": { "personalized_offers": "granted" } }
```

Save `subject`. It is a random id for this person in your app only. Another app gets a different one.

If the person never comes back, `GET /v1/consent-requests/{id}` gives the status without any identity.

## 4. Check, every time

`POST /v1/verify` before you use the data:

```json
{ "subject": "sub_…", "purpose": "personalized_offers", "dataTypes": ["purchase_history"] }
```

```json
{ "allow": true, "reason": "consent_granted", "expiresAt": "…", "decision": "<signed token>" }
```

`decision` is a JWT signed with Ed25519 (`alg: EdDSA`, `typ: consent-decision+jwt`). Trust only this token, after checking all of these:

| Claim | Must be |
| --- | --- |
| signature | valid for a key in `/.well-known/jwks.json` |
| `iss` | the platform's address |
| `aud` | your app id |
| `exp` | in the future, allowing 5 seconds for clock differences |
| `sub`, `purpose`, `data_types` | what you asked about |
| `decision` | `allow` |

If any check fails, or the platform does not answer, **deny**.

### Rules for keeping an answer

- Reuse an `allow` for at most 30 seconds from when you sent the question, and never past `exp`.
- Never reuse a `deny`.
- In a long job, check again before each batch.

These rules give the 60-second promise: 30 seconds for the answer, 5 for clock differences, and the rest is margin. It holds even if every alert is lost.

### Reasons for a deny

`no_consent`, `consent_declined`, `consent_withdrawn`, `consent_expired`, `renewal_required`, `data_not_covered`, `unknown_purpose`, `purpose_retired`, `app_suspended`

If one data type is not covered, the whole check is denied.

## 5. Hear about changes (optional)

If your app has an alert address, the platform posts a JWT there when consent changes (`typ: consent-alert+jwt`, content type `application/jwt`) with `subject`, `purpose`, `state` and `changedAt`. Check it like a decision, then drop any answer you kept for that person. Answer with a 2xx status. A failed alert is sent again up to 5 times, after 2, 5, 15, 60 and 300 seconds.

## States

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> granted: accept
  requested --> declined: decline
  requested --> [*]: leave or 10 minutes pass
  granted --> withdrawn: withdraw
  granted --> expired: end date passes
  granted --> renewal_required: wider notice published
  renewal_required --> granted: accept
  renewal_required --> declined: decline
  renewal_required --> withdrawn: withdraw
  declined --> granted: allow in Permissions
  withdrawn --> granted: allow in Permissions
  expired --> granted: accept
  expired --> declined: decline
```

Only `granted` permits processing. A notice is **wider** if a purpose gets a new data type, a new recipient or a longer retention time. The platform decides this by comparing versions. Other purposes in the same notice are not affected.

## Errors

Every error looks like this: `{ "error": { "code": "…", "message": "…" } }`. Use `code` in programs. `message` is for people and may change.

| Status | Code | What to do |
| --- | --- | --- |
| 400 | `invalid_request` | Fix the field named in the message |
| 400 | `unknown_purpose` | Publish a notice that contains the purpose |
| 400 | `code_invalid` | Start a new request |
| 401 | `invalid_client` | Check the client id and secret |
| 401 | `credential_revoked`, `credential_ended` | Use the new credential |
| 401 | `token_missing`, `token_invalid` | Get a new access token |
| 403 | `app_suspended` | Ask your administrator to resume the app |
| 404 | `not_found` | The id is wrong, or belongs to another app |
| 409 | `no_notice` | Publish a privacy notice |
| 429 | `too_many_requests` | Wait a minute |

## With the SDK

The SDK does steps 1 to 5 for you, on Node 22 or newer.

```ts
import { ConsentClient } from '@consent-keeper/sdk'

const consent = new ConsentClient({ baseUrl: 'https://consent.example.org', clientId, clientSecret })

// Ask
const request = await consent.requestConsent({ purposes: ['personalized_offers'], state })
const { subject, purposes } = await consent.getResult(requestId, code)

// Guard a route, in Express or as a Fastify preHandler
app.get('/offers', consent.guard({
  purpose: 'personalized_offers', dataTypes: ['purchase_history'], subject: (req) => req.session.subject,
}), sendOffers)

// Or check by hand. This never throws.
const { allow, reason } = await consent.check({ subject, purpose: 'personalized_offers', dataTypes: ['purchase_history'] })

// Long jobs: people who withdraw midway are skipped
await consent.runInBatches(people, { purpose: 'personalized_offers', dataTypes: ['purchase_history'] }, sendEmails)

// Alerts: pass the raw body
await consent.handleAlert(rawBody)
```

## Versions

The version is in `GET /v1/connection` and in the path `/v1`. New optional fields can appear within version 1. Anything that breaks an existing app gets a new path.
