# Threat Model

## Project Overview

This workspace contains a pnpm TypeScript monorepo and a production-relevant standalone `customs-calculator/` application. The deployed app is an Iraqi Customs Duty Calculator built with React/Vite on the client and Express 5 on the server, using PostgreSQL with Drizzle ORM for users, customs checkpoints, and tariff/product data. It exposes public search, tariff lookup, calculation, authentication, and AI-assisted customs manifest extraction endpoints.

Production assumptions: `NODE_ENV` is set to `production`; the Replit platform terminates TLS and handles certificate renewal; mockup sandbox and attached/generated experimental assets are development-only unless explicitly wired into production routes.

## Assets

- **User accounts and sessions** -- usernames, bcrypt password hashes, and Express session cookies. Compromise allows account impersonation and access to any future user-scoped features.
- **Customs manifest content** -- uploaded document images and extracted data such as importer names, declaration numbers, container numbers, origins, quantities, and financial customs values. These may contain personal, business, or trade-sensitive information.
- **Application secrets** -- `DATABASE_URL`, `SESSION_SECRET`, and OpenAI integration keys from environment variables. Exposure could compromise the database, sessions, or paid external services.
- **Tariff/product database** -- customs product and checkpoint data used for duty calculations. Tampering could cause inaccurate financial outputs.
- **External AI quota and cost** -- OpenAI-backed manifest extraction consumes paid resources and must not be freely abusable.

## Trust Boundaries

- **Browser to Express API** -- all `/api/*` requests originate from an untrusted client. The server must validate inputs, enforce authentication/authorization where required, avoid leaking internal errors, and protect state-changing or paid operations.
- **Express API to PostgreSQL** -- the server uses Drizzle and `pg` to query persistent data. SQL must remain parameterized or be built only from strict server-side allowlists.
- **Express API to OpenAI-compatible service** -- manifest extraction forwards uploaded document images to an external AI service using a server-side API key. Requests crossing this boundary can incur cost and process sensitive documents.
- **Public to authenticated surfaces** -- most catalog/search/calculation pages are public, while account/session endpoints are authenticated by session cookie. Any endpoint handling user-specific or sensitive documents should explicitly define whether it is public or authenticated.
- **Production to development-only code** -- Vite middleware, attached assets, generated mockups, and unregistered integration examples are not production routes when `NODE_ENV=production` and should normally be ignored unless shown reachable.

## Scan Anchors

- Production entry points: `customs-calculator/server/index.ts`, `customs-calculator/server/routes.ts`, `customs-calculator/server/storage.ts`, `customs-calculator/server/static.ts`, and `customs-calculator/client/src/App.tsx`.
- Highest-risk code areas: session configuration and API logging in `server/index.ts`; auth, manifest upload/extraction, tariff table SQL, and error handling in `server/routes.ts`; database queries in `server/storage.ts`.
- Public routes: `/api/health`, `/api/checkpoints`, `/api/products`, `/api/search`, `/api/hs/:hs_code`, `/api/calculate`, `/api/stats`, `/api/manifest/*`, `/api/tariff/*`, `/api/auth/register`, and `/api/auth/login` unless route middleware is added.
- Authenticated route currently identified: `/api/auth/me` checks `req.session.userId`; `/api/auth/logout` destroys whichever session is present.
- Dev-only or currently unregistered areas: `customs-calculator/server/vite.ts` in production, `customs-calculator/attached_assets/**`, `customs-calculator/server/replit_integrations/{chat,audio,image}/routes.ts` unless imported/registered, `node_modules`, build outputs, and generated artifacts.

## Threat Categories

### Spoofing

Session cookies are the primary identity mechanism. Production sessions must use a strong secret from the environment, secure cookie settings appropriate for TLS deployments, and session regeneration on login/register so attackers cannot predict, steal, or fixate identities. Authentication endpoints must resist credential stuffing and brute-force attempts.

### Tampering

The client is untrusted for customs calculation inputs and tariff table filters. Server-side validation must constrain numeric ranges, product identifiers, sort columns, and filters. Database writes such as user registration and seeding must not be exposed beyond intended startup or authenticated flows.

### Repudiation

Sensitive operations such as authentication attempts and AI manifest extraction should have enough server-side logging for abuse investigation, but logs must not include uploaded document contents, full extracted manifests, credentials, or session identifiers.

### Information Disclosure

API errors and logs must not disclose stack traces, database internals, OpenAI responses containing uploaded document data, or other sensitive extraction results. Manifest extraction handles potentially sensitive trade documents; any returned data must only go to the requester and should not be stored or logged unless explicitly required and protected.

### Denial of Service

Public endpoints that perform database searches, file upload parsing, or OpenAI calls can be abused for resource exhaustion or billing attacks. The application must enforce request size limits, item/file count limits, bounded loops, rate limits, timeouts, and authentication or quota controls for expensive AI operations.

### Elevation of Privilege

All future user-specific data and administrative functions must enforce server-side authorization based on the authenticated session, not only frontend visibility. SQL built with dynamic identifiers must use strict allowlists; user-controlled values must be parameterized.