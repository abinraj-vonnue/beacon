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

It provides an API for managing HTTP monitors and a background worker that
checks monitored endpoints and tracks incidents.

## Features

- Create, list, retrieve, update, and delete monitors.
- Validate monitor configuration and restrict URLs to HTTP or HTTPS.
- Authenticate monitor API requests with generated API keys.
- Store API-key hashes rather than plaintext keys.
- Run scheduled HTTP checks using a background worker.
- Open incidents after three consecutive failed checks.
- Resolve open incidents after a successful check.
- Persist data in PostgreSQL.
- Run the API and worker as non-root Docker containers with read-only
  root filesystems and resource limits.

## Architecture

- `apps/api` — Fastify HTTP API and SQL migrations.
- `apps/worker` — Background monitor-checking worker.
- `packages/shared` — Shared incident-state logic.
- `compose.yaml` — PostgreSQL, migrations, API, worker, and HTTP test target.
- `docs/adr` — Architecture decision records.

Beacon uses an npm workspaces monorepo and native ECMAScript modules.

## Prerequisites

For the Docker quickstart:

- Git
- Docker Engine
- Docker Compose v2

For local TypeScript builds and tests, also install Node.js 24 and npm.

## Quickstart

### 1. Clone the repository

```bash
git clone https://github.com/abinraj-vonnue/beacon.git
cd beacon
```

### 2. Configure the environment

```bash
cp .env.example .env
```

The example contains a development-only PostgreSQL password.
Change it before using the deployment outside a local development environment.

Do not commit `.env` or put real credentials in `.env.example`.

`DATABASE_URL` in the example uses `localhost` for applications run directly
on your host. Docker Compose sets the API and worker connection separately,
using the `db` service name inside the Compose network.

### 3. Start Beacon

```bash
make up
```

This builds the API and worker images, starts PostgreSQL, applies pending
migrations, and starts the application services.

Check service status and logs:

```bash
make ps
make logs
```

### 4. Check API health

```bash
curl http://localhost:3000/healthz
curl http://localhost:3000/readyz
```

`/healthz` checks whether the API process responds.
`/readyz` also checks database connectivity.

### 5. Create an API key

Generate a key inside the running API container:

```bash
docker compose --env-file .env -f compose.yaml exec api \
  node apps/api/dist/create-api-key.js "local development"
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
