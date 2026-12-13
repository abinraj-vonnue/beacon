# Beacon

Beacon is a self-hosted HTTP monitoring service built as an npm workspaces monorepo. It contains a Fastify API, a background worker that runs monitor checks and processes incidents, and a shared package for code used by both services.

## Repository structure

- `apps/api` — Fastify HTTP API, authentication, monitor routes, and database migrations.
- `apps/worker` — background monitor scheduler, HTTP checks, incident processing, and webhook notifications.
- `packages/shared` — shared types and incident-state logic.
- `docs/adr` — architecture decision records.

## Local development

Use Node.js and npm, then install dependencies from the repository root:

```sh
npm install
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env` before starting the Docker Compose stack. The example file provides the local API settings; Compose also requires the database password.

Start the API in watch mode:

```sh
npm run dev --workspace=@beacon/api
```

Build and start the API:

```sh
npm run build --workspace=@beacon/api
npm start --workspace=@beacon/api
```

Build and start the worker:

```sh
npm run build:worker
npm start --workspace=worker
```

The API and worker read `DATABASE_URL` from the root `.env` file when launched through their workspace scripts. The API also supports `PORT` and `LOG_LEVEL`; the worker's `WEBHOOK_URL` is optional.

## Docker Compose

After setting `POSTGRES_PASSWORD` in `.env`, start the complete stack:

```sh
docker compose up --build
```

Compose starts PostgreSQL, runs migrations, and then starts the API and worker. The API is published on port `3000`; its liveness and database-readiness endpoints are `/healthz` and `/readyz`.

## Worker behavior

The worker claims one monitor at a time with a 90-second lease. Monitor checks time out after at most 60 seconds. If result processing fails, the worker moves the monitor's next check to five seconds later so it can retry promptly.

Incident webhooks are best effort. They are sent after the database transaction commits; delivery failures and unsuccessful HTTP responses are logged and are not retried. Durable webhook delivery is deferred to a later reliability improvement.

## Tests

Run the currently configured test suite from the repository root:

```sh
npm test
```

At present, this command runs the worker tests only. The API package does not yet have an implemented test suite.
