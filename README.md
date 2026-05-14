# Zip Extractor Tool / Customs Calculator

This repository contains a PNPM workspace and an imported application under `customs-calculator`.

## Repository structure

- `package.json` — root workspace scripts.
- `customs-calculator/` — main application folder.
- `customs-calculator/package.json` — application scripts and dependencies.
- `customs-calculator/attached_assets/iraq_customs_extracted/backend/` — extracted Python backend assets.

## Requirements

- Node.js 20+
- PNPM
- Python 3, only if you use the extracted backend assets

## Install

```bash
pnpm install
```

The root package enforces PNPM during install. Do not use `npm install` here.

## Main application commands

From the `customs-calculator` directory:

```bash
cd customs-calculator
pnpm install
pnpm run dev
```

Other available commands:

```bash
pnpm run build
pnpm run start
pnpm run check
pnpm run db:push
```

## Notes

- This repository appears to be imported from Replit/ZIP sources.
- Some folders may contain generated or attached assets rather than source code that should be edited directly.
- Before deploying, review environment variables and database settings.

## Security

Do not commit tokens, API keys, `.env` files, private credentials, or generated secrets.
# calculator-border
