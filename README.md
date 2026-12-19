# 20 by 20

A browser game where 400 word bubbles must be combined into 20 hidden categories of 20 words each.

- [Game specification](./specs.md)
- [Category source content](./categories.md)
- [Implementation plan](./TASKS.md)

## Requirements

- [nvm](https://github.com/nvm-sh/nvm)
- Node.js `26.8.2` (pinned in `.nvmrc`)

## Setup

```sh
nvm use
npm install
```

If `nvm use` cannot find the pinned version, install it first:

```sh
nvm install 26.8.2
nvm use
```

## Scripts

```sh
npm run dev                  # start the Vite dev server
npm run build                # type-check and build for production
npm run preview              # preview the production build
npm run typecheck            # TypeScript only
npm run test                 # run unit tests
npm run test:watch           # run unit tests in watch mode
npm run validate:categories  # validate the YAML category config
```

## Project layout

```text
src/                     application source
src/data/categories.yaml game category configuration
scripts/                 development scripts
public/                  static assets
specs.md                 product specification
categories.md            original category content
TASKS.md                 milestone and task breakdown
```
