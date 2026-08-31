# EdgeShield

EdgeShield is a full-stack Cloudflare Workers application that evaluates incoming HTTP events for suspicious behavior, stores them in durable state, and exposes a React dashboard for reviewing event history. The project combines:

- a Vite + React frontend for viewing security events,
- a Hono API running on Cloudflare Workers,
- Durable Objects for persistent event storage and per-IP request throttling,
- an AI-assisted risk model powered by Cloudflare AI,
- deterministic security rules that flag clearly suspicious requests.

This is not just a demo UI. It is structured as a lightweight security telemetry and risk-analysis system designed for edge deployment.

## What the project does

The app accepts event records such as:

```json
{
  "ip": "203.0.113.10",
  "path": "/admin/users",
  "method": "DELETE",
  "userAgent": "sqlmap",
  "timestamp": 1724420000
}
```

Then it evaluates whether the event is safe, suspicious, or dangerous based on multiple signals:

- explicit rule-based detection,
- repeated requests to the same path from the same IP,
- AI-based anomaly assessment using recent event history,
- rate limiting through an IP-scoped Durable Object,
- persisted event storage for later inspection.

If the combined risk score exceeds the configured threshold, the event is rejected with a 403 response. Otherwise, it is saved and can be searched from the dashboard.

## Architecture overview

The application is split into two major runtime layers:

### 1. Frontend: React + Vite

The frontend lives under the `src/` directory and is a browser dashboard used to:

- view paginated security events,
- filter by IP, method, and path,
- navigate through pages via `nextCursor` / `cursorHistory`,
- inspect recent request activity visually.

This UI is intentionally simple but useful for testing the backend. It calls the Hono endpoints under `/api/events`.

### 2. Backend: Cloudflare Worker + Hono + Durable Objects

The backend is configured in `wrangler.jsonc` and uses the Worker entry point at `./api/index.ts`.

Key responsibilities:

- validate incoming event payloads,
- enforce IP-based rate limits,
- calculate risk scores,
- enrich risk data with recent event history,
- persist accepted events,
- serve event queries and health endpoints.

## Project structure

```text
edgeshield-fullstack/
├── api/
│   ├── analizeRiskWithAI.ts        # AI-based risk scoring wrapper
│   ├── index.ts                    # Hono app entry point and API routes
│   ├── tt.ts                       # repeated-path risk logic
│   ├── config/
│   │   └── riskRules.ts            # rule-based security checks
│   ├── durable-objects/
│   │   ├── eventStore.ts           # persistent event log DO
│   │   └── rateLimiter.ts          # per-IP request limiter DO
│   ├── middleware/
│   │   ├── limitRate.ts            # rate-limit middleware
│   │   └── validateEvent.ts        # input validation middleware
│   ├── service/
│   │   └── riskAnalyzer.ts         # deterministic risk scoring
│   └── types/
│       └── events.ts               # shared TypeScript models and bindings
├── src/
│   ├── App.tsx                    # dashboard page
│   ├── App.css                    # styling
│   ├── main.tsx                   # React bootstrap
│   └── index.css                  # base UI styling
├── public/
├── worker/
│   └── index.ts                   # simple worker fallback/stub
├── package.json
├── vite.config.ts
├── wrangler.jsonc
├── tsconfig.*.json
├── worker-configuration.d.ts
├── index.html
└── README.md
```

## Main runtime flow

### Event submission pipeline

When a client sends a request to `POST /api/events`, the sequence is:

1. `validateEvent` middleware checks that `ip`, `path`, `method`, and `userAgent` exist and are non-empty strings.
2. `limitRate` middleware resolves the client IP using `cf-connecting-ip` and routes traffic to a per-IP `RateLimiter` Durable Object.
3. The `RateLimiter` Durable Object enforces a sliding 10-second window with a hard cap of 10 requests.
4. The request is passed to `evaluateEventRisk` in `api/index.ts`.
5. The system pulls recent events for that IP and path from `EVENT_STORE`.
6. `analyzeRiskWithAI` sends the current event and recent history to the Cloudflare AI model.
7. `countRecentPathAttempts` and `getRepeatedPathRisk` compute repeated endpoint abuse risk.
8. `analyzeRisk` applies the rule engine.
9. Risk scores are combined, capped appropriately, and the final verdict is computed.
10. If the risk score is below the threshold, the event is saved with a generated UUID; otherwise, the API rejects it with `403`.

### Risk model in detail

There are three layers of risk evaluation:

#### Deterministic rules

Defined in `api/config/riskRules.ts`, they immediately flag obvious suspicious patterns:

- `Suspicious path` → +40
  - triggers when path segments include `admin` or `.env`
- `Suspicious user agent` → +30
  - triggers when user agent contains `curl` or `sqlmap`
- `Dangerous HTTP Method` → +20
  - triggers when method is `DELETE`

These are intentionally direct and aggressive because they catch obvious attack signatures.

#### Repeated path abuse

`api/tt.ts` calculates repeated attack behavior:

- `>= 30` matching attempts → +40
- `>= 15` matching attempts → +25
- `>= 5` matching attempts → +10

This means if the same IP keeps hitting the same route repeatedly, the score rises even if each individual request looks benign.

#### AI-assisted analysis

`api/analizeRiskWithAI.ts` uses the Cloudflare AI binding:

```ts
"@cf/meta/llama-3.1-8b-instruct-fast"
```

The model receives:

- the current event,
- recent historical events,
- a security-focused system prompt,
- a JSON schema response format.

It is instructed to look for behavioral anomalies, not to infer reputation or geography. The final AI score is capped at 25 before being merged into the overall risk score.

### Final decision logic

The combined score uses the following logic:

```ts
const RISK_THRESHOLD = 90;
risk.allowed = risk.riskScore < RISK_THRESHOLD;
```

This means:

- risk score under 90 → allowed
- 90 or above → rejected

The system also stores the list of reasons behind the decision so the front-end can explain the threat assessment.

## Durable Objects

### `EventStore`

Located in `api/durable-objects/eventStore.ts`, this Durable Object is responsible for:

- generating UUIDs for each event,
- saving events to storage under keys like `event:<uuid>`,
- retrieving a single event by ID,
- filtering events by IP, method, path, and timestamp range,
- returning paginated results with an optional `cursor`.

This object provides the `/events` and `/recent-events` internal endpoints used by the Worker.

### `RateLimiter`

Located in `api/durable-objects/rateLimiter.ts`, this Durable Object:

- keeps a rolling request counter for a given IP,
- resets the window every 10 seconds,
- allows up to 10 requests per IP per 10-second window,
- returns `429 Too Many Requests` when the threshold is exceeded.

This prevents abuse bursts from a single client.

## API endpoints

### Health check

```http
GET /api/health
```

Response example:

```json
{
  "status": "ok",
  "service": "EdgeShield"
}
```

### Create and evaluate an event

```http
POST /api/events
```

Request body:

```json
{
  "ip": "203.0.113.45",
  "path": "/login",
  "method": "GET",
  "userAgent": "Mozilla/5.0"
}
```

Behavior:

- validates input,
- applies rate limiting,
- reads recent historical events,
- calculates risk,
- either accepts and stores it or rejects it with 403.

Successful response:

```json
{
  "event": {
    "id": "uuid",
    "ip": "203.0.113.45",
    "path": "/login",
    "method": "GET",
    "userAgent": "Mozilla/5.0",
    "timestamp": 1724420000
  },
  "risk": {
    "riskScore": 12,
    "allowed": true,
    "reasons": ["Repeated requests to the same path: 3 recent attempts"]
  }
}
```

Rejected response:

```json
{
  "error": "Event not allowed",
  "riskScore": 96,
  "reasons": [
    "Suspicious path",
    "Suspicious user agent",
    "AI: repeated dangerous pattern"
  ]
}
```

### List events

```http
GET /api/events?limit=10&ip=203.0.113.45&method=GET&path=/login
```

Filters:

- `limit`: 1-100
- `cursor`: pagination cursor
- `ip`: exact IP match
- `method`: exact HTTP method
- `path`: exact path
- `from`: timestamp lower bound
- `to`: timestamp upper bound

Response:

```json
{
  "events": [
    {
      "id": "uuid",
      "ip": "203.0.113.45",
      "path": "/login",
      "method": "GET",
      "userAgent": "Mozilla/5.0",
      "timestamp": 1724420000
    }
  ],
  "nextCursor": "next-uuid-or-null"
}
```

### Get a single event

```http
GET /api/events/:id
```

## Frontend dashboard

The React UI in `src/App.tsx` provides a simple security console:

- `IP address` filter input
- `method` dropdown
- `path` input
- `Apply Filters` button
- paginated table of raw events
- `Previous` and `Next` controls for page navigation

Columns include:

- Method
- Path
- IP Address
- User Agent
- Timestamp

This dashboard is useful for verifying that malicious events are blocked and that allowed traffic is still stored and inspectable.

## Cloudflare-specific configuration

`wrangler.jsonc` defines the project as a Cloudflare Worker with:

- Worker entry: `./api/index.ts`
- Durable Object binding:
  - `EVENT_STORE`
  - `RATE_LIMITER`
- AI binding:
  - `AI`
- asset directory: `./dist/client`
- observability enabled

This is a proper Cloudflare edge deployment rather than a generic Node app. The backend is meant to run on Cloudflare’s worker runtime, not on a normal Express or Fastify server.

## Local development

### Prerequisites

- Node.js 18+
- npm
- Cloudflare account / Wrangler access for deployment
- optional: Cloudflare AI access enabled for the project binding

### Install dependencies

```bash
npm install
```

### Start the dev environment

```bash
npm run dev
```

This uses Vite and the Cloudflare plugin so the frontend and Worker runtime can be served in a development flow.

### Build

```bash
npm run build
```

### Preview production build

```bash
npm run preview
```

### Deploy

```bash
npm run deploy
```

This runs the build and then deploys with Wrangler.

## Useful examples

### Example: suspicious request

```bash
curl -X POST http://localhost:5173/api/events \
  -H "Content-Type: application/json" \
  -d '{
    "ip": "198.51.100.22",
    "path": "/admin/.env",
    "method": "DELETE",
    "userAgent": "sqlmap/1.5"
  }'
```

Result: likely rejected due to suspicious path, suspicious user agent, and dangerous method.

### Example: normal traffic

```bash
curl -X POST http://localhost:5173/api/events \
  -H "Content-Type: application/json" \
  -d '{
    "ip": "198.51.100.23",
    "path": "/products/42",
    "method": "GET",
    "userAgent": "Mozilla/5.0"
  }'
```

Result: accepted unless recent anomalous activity causes the score to rise.

## Security model summary

EdgeShield is designed to be a compact edge security layer that can detect suspicious HTTP activity before it reaches an application. It focuses on:

- request validation,
- rate limiting,
- event retention,
- behavioral anomaly detection,
- AI-assisted scoring,
- tamper-evident event log retention through Durable Objects.

The project is intentionally pragmatic: it does not implement a full authentication or authorization system. Instead, it demonstrates how a Cloudflare edge deployment can inspect, score, reject, and review suspicious application traffic.

## Notes and limitations

- The AI model is used as a secondary signal; deterministic rules remain the strongest signal for obvious malicious patterns.
- The project uses a single global event store and a single shared rate limiter key per IP. This is suitable for development and a small deployment but should be scaled according to traffic requirements.
- The current code is best understood as a security telemetry prototype or a learning project for edge-based threat analysis.
- Some code comments and naming are intentionally simple and educational rather than production-optimized enterprise code.

## Recommended next improvements

- add authentication to the event ingestion API,
- persist richer metadata such as headers, status codes, and geographic origin,
- add a real admin panel with charts and threat summaries,
- implement a true user/session model instead of raw IP-based heuristics,
- add abuse scoring persistence and historical trend analysis,
- add unit tests for risk scoring, pagination, and rate-limiter behavior.

## Summary

EdgeShield is a Cloudflare Worker-based event risk detection system that inspects incoming HTTP activity, enriches it with historical context, combines deterministic and AI-driven analysis, blocks dangerous traffic, and presents the resulting event stream in a small React dashboard. It is a strong example of combining Cloudflare edge runtime, Durable Objects, AI inference, and a lightweight frontend into one cohesive security analytics app.
