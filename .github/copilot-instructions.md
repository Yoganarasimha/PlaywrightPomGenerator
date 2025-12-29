## Quick context

This repository is a TypeScript-based Playwright Page Object Model (POM) scraper/generator. Source TS files are compiled to `dist/` via `tsc` and the CLI entrypoint is built to `dist/cli.js` (exposed as the `playwright-pom` bin). Key folders you will read often: `src/` (TS source), `pages/` (page templates/definitions), `main/` (orchestrator), `lib/` (core generator library), `helpers/`, and `utils/` (types/utilities).

## High-level architecture (what to know first)
- Input: page definitions and configuration under `pages/` and `src/main` orchestrator.
- Core generator: `src/lib` contains the code that builds Page Object files and writes them to disk (compiled to `dist/lib` in published builds).
- Orchestration: `src/main/webScraperOrchestrator.ts` (compiled to `dist/main/webScraperOrchestrator.js`) coordinates Playwright runs and uses helper utilities from `src/helpers` and `src/utils`.
- CLI: `src/cli.ts` -> `dist/cli.js`. The package exposes a `playwright-pom` binary mapped to the compiled CLI.
- Logging: Winston is used for structured logs (see `src/utils` / `logs` usage patterns).

Why this structure
- The code compiles to `dist/` and the package `exports` map expects files under `dist/` — most runtime references (and CI) use compiled JS. When changing runtime code, make sure it builds cleanly with `tsc` so downstream imports resolve.

## Developer workflows (explicit)
- Build: `npm run build` (invokes `tsc`).
- Dev: `npm run dev` (runs `tsc --watch`).
- Run CLI / scrape: `npm run scrape` or `npm run start` (both build then run `node dist/index.js` or the CLI).
- Clean: `npm run clean` uses `rm -rf dist` (note: this is a Unix command; on Windows PowerShell `rm` is an alias but behaviour may differ — prefer `rimraf` if you need cross-platform safety).

When you need to change runtime behavior
- Edit files under `src/` and run `npm run build` before executing anything under `dist/`.
- If you add exported APIs, update the `exports` block in `package.json` to include the compiled path under `dist/`.

## Project-specific conventions & patterns
- Source -> dist: Everything is authored in TypeScript in `src/` and published/consumed from `dist/`. Refer to `package.json` exports (`./`, `./orchestrator`, `./types`) for how compiled modules are expected to be laid out.
- Types location: Project keeps shared types under `src/utils/types.ts` (-> `dist/utils/types.js`). Use these types when adding new interfaces.
- Page Object pattern: page classes/templates live in `pages/` and the generator produces POM files in `dist/lib` when compiled. When adding a new page model, add TypeScript definitions in `pages/` and update generator templates in `src/lib/templates` if present.
- Logging: Use the existing Winston configuration (search `winston` usage in `src/utils` or `src/helpers`) to ensure consistent logging levels and formats across orchestrator and generator modules.

## Integration points & external dependencies
- Playwright: imported via `playwright` in the orchestrator and worker modules; ensure Playwright browsers are installed in developer machines (`npx playwright install` may be required).
- Winston: for logs — configuration typically centralized in `src/utils/logging` (or similar). Follow the existing format for metadata fields.
- CLI: the `bin` mapping in `package.json` points to `dist/cli.js`; tests and automation run the built CLI, not the TS sources.

## Examples to reference in suggestions
- To find the orchestrator logic, look for `src/main/webScraperOrchestrator.ts` (compiled to `dist/main/webScraperOrchestrator.js`). Use it as the canonical place to wire Playwright sessions and high-level scraping flows.
- To change exported APIs, update `package.json` -> `exports` and add compiled files under `dist/` (example keys: `./`, `./orchestrator`, `./types`).
- For a sample CLI invocation, the built CLI is `dist/cli.js` and the package provides a `playwright-pom` binary pointing to it.

## What to avoid / common pitfalls
- Editing only `dist/` files: source of truth is `src/`. Always update `src/` and run `npm run build` so compiled artifacts and `exports` remain consistent.
- Assuming `npm run clean` is cross-platform: on Windows, `rm -rf` may not behave as on Unix; prefer adding `rimraf` if modifying scripts.
- Forgetting to run `npx playwright install` when Playwright browser binaries are required.

## Quick checklist for PRs from an AI agent
1. Update or add TypeScript sources under `src/` (never only `dist/`).
2. Run `npm run build` and verify the compiled files appear under `dist/` and `exports` map correctly.
3. If you add CLI commands, ensure `bin` and `files` in `package.json` include the compiled artifacts.
4. Keep logging consistent: reuse Winston config and metadata fields.

## When you need more context
- If any behavior depends on non-committed configuration or environment (browser installs, secrets, CI variables), ask the maintainer for the runtime setup details or CI logs — these are not discoverable from source alone.

If any of the file paths I referenced don't match what you see, tell me which files exist and I'll merge/adjust these instructions. Ready to iterate on anything you want phrased differently.
