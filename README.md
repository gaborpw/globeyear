# globeyear-data

Compiles historical world-border maps (1945 to the last full year) for a daily
"guess the year of this globe" game. The output is one simplified border map per year.

## Sources and licences

The sources are listed here once each is wired into `fetch`. Each source keeps its
own licence; check it before reuse. The code in this repository is GPL-3.0 (see `LICENSE`).

## Usage

Needs Node 24 (`.nvmrc`). Scripts run with Node 24 directly (its built-in TypeScript support).

```sh
npm ci
npm run fetch   # download the source datasets into sources/
npm run build   # compile the yearly maps into build/
npm run check   # typecheck and run the tests
```

Borders are approximate and drawn for world scale.
