# Globeyear site

The website for Globeyear, a daily game: you see a world map on a globe and guess its year. It is a Next.js app with
its own `package.json`, kept apart from the data build at the root of the repository. The game itself is still being
built; today the site has a placeholder home page.

## Running it

Needs Node 24 (`.nvmrc`) and Docker for the local database. From this folder:

```sh
npm ci                 # install the exact versions in package-lock.json
docker compose up -d   # Postgres 17 on 127.0.0.1:5433 (database, user and password all "globeyear", local only)
npm run dev            # the site on http://localhost:3000
```

Copy `.env.example` to `.env` and fill in the values the site needs. `.env` is git-ignored; never commit a real value.
`docker compose down` stops the database and keeps its data.

## Scripts

- `npm run dev`: the development server.
- `npm run build`: the production build.
- `npm run start`: serves the production build.
- `npm run lint`: ESLint.
- `npm run typecheck`: writes Next.js's route types, then runs `tsc --noEmit`.
- `npm test`: the unit tests in `test/` (Vitest).
- `npm run test:e2e`: the browser tests in `e2e/` (Playwright, Chromium). Run `npm run build` first, and once
  `npx playwright install chromium`. They start the production build on port 3100.
- `npm run check`: lint, then typecheck, then the unit tests. CI runs this, the build and the browser tests
  (`.github/workflows/site.yml`).

## Two TypeScripts

Two TypeScript packages are installed side by side, because typescript-eslint (which ESLint uses through
`eslint-config-next`) does not support TypeScript 7 yet: it needs TypeScript's programmatic API, which TypeScript 7
does not ship. Its tracking issue is typescript-eslint/typescript-eslint#10940. This is the setup the TypeScript 7
announcement documents:

- `@typescript/native` is TypeScript 7.0.2 and provides the `tsc` command, so `npm run typecheck` checks the code
  with TypeScript 7.
- `typescript` is Microsoft's TypeScript 6.0 compatibility package (`@typescript/typescript6`). ESLint loads its
  API, and `next build` type-checks with its `tsc6` command.

Remove this when typescript-eslint supports TypeScript 7: `typescript` goes back to a plain `7.x` version and
`@typescript/native` is dropped.

Three ESLint plugins that `eslint-config-next` uses (eslint-plugin-react, eslint-plugin-import and
eslint-plugin-jsx-a11y) declare support for ESLint up to 9, so npm prints peer warnings on install. Their rules were
checked to run under ESLint 10.

## Plans

The design and the build plans live in `docs/superpowers/` at the root of the repository.
