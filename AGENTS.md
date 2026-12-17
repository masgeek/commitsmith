# AGENTS.md

## Project

- `@masgeek/commitsmith` is an ESM Node CLI, not a library. `commitsmith.mjs` is a thin wrapper around `src/cli.mjs`; modes are in `src/modes/*`. No build step; the npm package ships `commitsmith.mjs` + `src/` only.
- `package.json` engines are authoritative: Node `^22.18 || >=24`; CI tests 22/24 (the README's "18+" is stale). pnpm is pinned in `packageManager` (`pnpm@12.23.0`).

## Commands

- `npm test` / `pnpm test`: `node scripts/check-syntax.mjs` (entrypoint + every `src/**/*.mjs`) then `node --test "test/**/*.test.mjs"`. Run one file with `node --test test/<name>.test.mjs`.
- Run `pnpm format` before pushing. `pnpm format:check` is a CI gate and is not part of `npm test`. `pnpm format:staged` is a Node helper, so it works on Windows too.
- `pnpm try:breaking` (`scripts/breaking-fixture.mjs`) builds a temp repo whose last commit is a real breaking change and runs `--breaking` on it with your configured model (`-- --case safe` for a harmless commit, `-- --no-run` to only build it). It makes real model calls and is not part of `npm test`.
- Rulesets scripts: `pnpm rulesets` (interactive), `pnpm rulesets:sync`, `pnpm rulesets:bulk`, `pnpm rulesets:ui`, and `pnpm rulesets:dev` (dev only: `scripts/dev-ui.mjs` restarts the UI when `src/` changes and the open page reloads itself; extra flags go after `--`, e.g. `pnpm rulesets:dev -- --port 4817`).
- CI order (`.github/workflows/ci-check.yml`, Node 22/24): frozen install -> format check -> tests -> `node commitsmith.mjs --help` -> package.json parse -> `pnpm audit --production` -> `pnpm pack --pack-destination /tmp`.
- `npm pack --dry-run` is the quick check for `files`/`bin`. The npm tarball excludes `action.yml`, `release/`, `docs/`, `scripts/`, and `test/`.

## Dispatch and modes

- `src/cli.mjs` dispatch order: help/version -> flag validation (`argErrors` + `validateFlags`) -> init variants/use -> **offline block** (`hook`, `--scan`, `--lint-message`, `--lint-commits`, `--bump`, `--fixup`, `--changelog`) -> `loadConfig`/doctor -> git repo -> `--release`/`--release-tags` -> prepare release-notes/check/breaking/pr/review -> provider check -> amend/reword/standup/review/pr/breaking/check/release-notes -> staging prompt -> commit mode.
- Keep the offline block free of `loadConfig()`, keychain, and provider access: hooks run it on every commit. `--check` is model-backed, not offline.
- Options are strict: `src/flag-validation.mjs` rejects unknown flags, flags used with the wrong mode, conflicting mode selectors, and stray positional words before dispatch. Never reintroduce "ignoring" warnings.
- `commitsmith rulesets ...` (`src/rulesets/`) is handled right after help/version, before flag validation, with its own option parser; it acts as the GitHub App bot by default (`src/rulesets/auth.mjs`: per-installation tokens, `GH_TOKEN` in the child env only; `--as-user` / automatic fallback use the gh login) and uses `gh` only (GraphQL for sync, so it stays inside the separate GraphQL quota; never scrape), and loads `node:sqlite` lazily. Dry run unless `--apply`; `pnpm rulesets:dev` (scripts/dev-ui.mjs, dev only) restarts the UI on source changes and the page reloads itself; same-name rulesets are PUT, others that overlap are reported, never changed. Any `protect-*` ruleset counts as ours (`isOurRuleset`); other names are "custom" and only deleted when named. Branches are free (`--branches`, UI picker; default develop/main, else the default branch); `sync` caches checks only for develop/main, others are read live. `rulesets workflows` suggests missing workflows offline (`src/rulesets/workflows.mjs`); `--apply` opens a PR through the contents/pulls APIs as the bot. The bot is preferred everywhere (`GITHUB_BOT.asDefault` is true when credentials exist unless `prAsBot` is false).
- Subcommands (`init`, `init github`, `init breaking`, `use`, `doctor`, `hook`, `help`) are only recognized as `args[0]`; put them first (`doctor --no-interactive`, not `--no-interactive doctor`).
- A changelog (`CHANGELOG`, `.md`/`.txt`/… in any folder; not `src/changelog.mjs`) is never committed with other files: single mode commits the others first, `--group`/`--split` keep it out of groups and commit it last, `--release` makes a separate `docs(changelog)` commit, `commitWithMessage` refuses mixes, and the pre-commit hook (`--scan`) rejects a staged mix. Generated changelog sections skip these bookkeeping commits (`isChangelogBookkeeping`).
- Interactive pickers live in `src/pickers.mjs` (`canPrompt` = terminal, not `-y`, not machine-readable output; every picker has a non-interactive default that is the old behaviour): `--changelog`, `--bump` (read-only only: with `--apply`/`--tag` it works on the checkout), `--release-tags` and `--pr` pick a branch; `--bump` and `--lint-commits` pick the range start; `--release` asks the version and whether to push/create the GitHub Release; `--release-tags` picks which tags; `--standup` the period; `hook install` which hooks. `--review`/`--breaking`/`--check` deliberately do not ask: their no-flag default (staged changes, last commit) is a real mode.
- `--changelog` builds against `main` (`chooseChangelogTarget`: explicit `--branch` wins; else local/origin `main`/`master`; `HEAD` if none) and asks which branch on a terminal (not with `--stdout`/`-y`), so the tags it reads are the release branch's, not the checkout's.
- `--changelog --combine` merges same type/scope commits about the same thing offline; `--changelog --ai` (lazy-imports `src/changelog-ai.mjs`, the only model call in the offline block, never run by hooks) asks the model to merge and reword each section, validates the answer (every commit accounted for, breaking sticky, bad answer or model error falls back to `--combine`), and without `--rebuild` only sends the unreleased section and releases missing from the file.
- Default = one commit; `--split` groups related files then falls back per file; `--group` has no per-file fallback and falls back to strict split on an unparseable response; missing/duplicate files become a trailing `chore` group.
- `--split-hunks` resets the index and applies each hunk with `git apply --cached`, so it mutates the index. `--dry-run` is rejected unless the mode is `--split-hunks` or `--pr` (both honor it), since `--amend`/`--release`/`--bump` would otherwise perform the real action.
- `--breaking` / `--review`: exit 1 on findings, 2 on unparseable model output. Generated messages get a second breaking pass (one model call each) unless already breaking (`💥`, `type!`, or footer) or disabled by `--no-breaking-detection` / `breakingDetection:false`.
- `--release-notes` writes bullets to stdout and header/progress to stderr; validates refs before the provider check. `--pr --create`/`-y` creates or updates a PR; `--pr --commit` does not.
- `--bump` uses the last tag reachable from the target, with no fallback (unlike `--release-notes`). `--changelog` merges an existing file (refreshes Unreleased, inserts missing releases, never rewrites existing releases) unless `--rebuild`.
- `--amend` rewrites only the message, refuses staged changes, and for published HEAD needs confirmation or `--force` with `-y`. Interactivity is gated by `isInteractive()`; never call clack from a non-interactive path; prefs (`state.json`) are separate from config.

## Config and conventions

- `loadConfig()` is async and memoized once per process. Precedence: env > config file > OS keychain (API key only) > default. A project config replaces the global file (cosmiconfig first hit), so `commitRules`, ticket keys, GitHub App keys, `styleExamples`, `inferScope`, `diffWarnings`, and breaking filters explicitly fall back to global.
- Never put `apiKey` in a project config. This repo gitignores `.commitsmithrc*`, so local rule/config edits are not tracked.
- New command/flag: update the `TOPICS` entry in `src/help.mjs` and, by convention, `FLAG_TOPICS`/`ALIASES`; `test/help.test.mjs` enforces topic completeness/links, a representative flag→topic map, and overview length, but not that every flag is mapped. Only positional commands support `<command> --help`; flag modes need `<flag> --help`.
- Header parsing must use `parseCommitHeader` (optional emoji, scope, `type!`). `normalizeRules()` never throws; `rules.mjs` must not import `config.mjs`. Offline lint uses `loadRulesFromFiles()` and must stay provider-free.
- All model calls must go through `callModel()` so `guardPrompt()` covers them. The secret guard is pattern-based, not a guarantee; test secrets must be assembled at runtime.
- Model responses are parsed from JSON (first `{` to last `}`); only a response with no parseable object falls back to its first line. A parsed empty subject fails generation.
- Breaking-file filter: include first, then exclude; `breakingExclude: []` clears the defaults. The first commit-message prompt still sees excluded files, and `--check` sends the full diff (the filter only suppresses its breaking verdict); `--review` opts out.
- Git calls use `execFileSync` with argument arrays; never interpolate paths or flags into shell strings. Hooks carry `HOOK_MARKER` and only touch files containing it; `--force` backs up a foreign hook as `<name>.commitsmith-backup`.
- `--as-bot` uses `COMMITSMITH_GH_TOKEN` or a GitHub App installation token; pass it to `gh` only via `GH_TOKEN` in the child env, never argv/disk/logs.
- `src/cli-args.mjs` mode flags (`shouldCommit`, `autoYes`, `splitMode`, `splitHunksMode`, `groupMode`, `dryRun`, `breakingDetectionEnabled`) are live ESM bindings mutated by `setRunOptions()`/`applyFileConfigToArgs`.

## Tests

- Unit tests cover pure parsing/rules/conventional/exclude/help/hooks/workflow helpers plus git temp-repo paths. Model calls, `gh`, and interactive clack flows are not end-to-end tested; green `npm test` does not prove the CLI works.

## CI and releases

- `ci-check.yml` runs on every push/PR. After CI succeeds on a push to `main`, `ci-check.yml`'s `release` job calls `bump-version.yml` (a reusable workflow, never `workflow_run`: that runs on the default branch `develop`, which is not a release branch, so the tag action skips tagging) and tags/releases with `masgeek/github-tag-action@release` (maintainer fork; rules live in its `release` branch, not this repo) using an App token, unprefixed annotated tags, `default_bump: false`, `release_branches: main` and `pre_release_branches: ''` (only `main` releases), and gitmoji/extended rules. Commit-message quality decides the version; fix with `--amend`/`--reword` before merging.
- `publish-npm.yml` runs on published releases: tests/smoke -> pins `package.json` to the tag in the checkout -> `npm stage publish --provenance --access public`. Keep this step on npm without `NODE_AUTH_TOKEN` (Trusted Publishing OIDC); a human must `npm stage approve` with 2FA. The first publish is manual.
- `next-release.yml` opens a `Release: <first line>` PR into `main` after CI succeeds on `develop`.
- `release/action.yml` is reusable for other projects; this repo releases through the tag action, not it. It parses `--bump --json` and `--changelog --unreleased --stdout --release-version <tag>`; re-run its decide/notes steps if those formats change. Root `action.yml` runs `--lint-commits` and optional `--breaking`; action inputs reach the shell only via `env:`.
- `docs/ci.md` is the user-facing CI reference; update it when a CI command, exit code, or action input changes.
