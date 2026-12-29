# Consent Keeper

A mobile app where people see, give and withdraw consent for the use of their data, and a server and SDK that make participating apps obey.

It is a student engineering project. It is not a registered Consent Manager, does not prove legal compliance, and cannot control apps that do not take part.

| Folder | What it is |
| --- | --- |
| `apps/keeper` | The Consent Keeper app for individuals, administrators and auditors (React Native, Expo) |
| `apps/shop` | Corner Shop, a demo app that asks for consent |
| `server` | Consent service: accounts, notices, decisions, history |
| `sdk` | `ConsentClient`, which other servers use to check consent |
| `demo/shop-server` | Corner Shop's own server, which uses the SDK |
| `docs` | [Protocol](docs/protocol.md), [API](docs/openapi.yaml), [design](docs/design.md), [accessibility](docs/accessibility.md), [AI usage log](docs/ai-usage-log.md) |

## Try it

You need Node 22.18 or newer. No database is needed: the demo uses an embedded PostgreSQL in `data/`.

```
npm install
npm run demo
```

This starts both servers, adds made-up data and prints the addresses and demo accounts.

**On an Android phone.** Open the latest [CI run](../../actions/workflows/ci.yml), download `keeper-android` and `shop-android`, and install both. Put the phone on the same Wi-Fi as the computer. In each app, open **Server address** and enter the address that the demo printed.

**In a browser**, for a quick look:

```
cd apps/keeper && npm install && npm run web
```

## The two-minute demonstration

1. In Corner Shop, tap **Personalize my offers**, then **Open Consent Keeper**.
2. Sign in as `meera@example.com`. Turn on **Personalized offers** and confirm. The shop now shows offers for you.
3. In Consent Keeper, tap **Withdraw**, then **Yes, withdraw**.
4. Return to the shop. It shows the same offers as for everyone.
5. Sign in as `farah@example.com` (organization) and tap **Check the history**.

## Tests

```
npm run typecheck
npm test                      # rules, API, history, SDK, demo shop
npm run build:web && npm run e2e   # both apps in Chrome, at phone size
```

Set `TEST_DATABASE_URL` to run the same tests on a real PostgreSQL server.

## Deploy

Build the `Dockerfile`, set the variables in `.env.example`, and give it a PostgreSQL database and a disk for checkpoints. In production the server refuses to start without a database, an https address, a signing key and a mail server.

For links to open the app directly, build with `APP_LINK_HOST=<your host>` and set `ANDROID_CERT_SHA256` on the server. Without this, people see a page with an **Open Consent Keeper** button instead.
