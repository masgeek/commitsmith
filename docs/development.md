# Development notes

Project structure, how this repository releases itself, and design choices. Back to the [README](../README.md).

## Why not OpenCommit?

[OpenCommit](https://github.com/di-sukharev/opencommit) is a fine, more
full-featured tool. `commitsmith` is a smaller, more opinionated alternative for
anyone who wants:

- **Structured JSON output from the model**, not prose-scraping — the
  commit type, scope, subject, bullet points, and breaking-change flag all
  come back as explicit fields, parsed directly, rather than extracted from
  free text with regexes/templates.
- **A provider-agnostic core from the start** — the same prompt and parsing
  pipeline runs identically against local Ollama, Ollama Cloud, OpenAI, or
  Anthropic; switching is one env var, not a different prompt module.
- **Commit-granularity control** OpenCommit doesn't offer — splitting by
  file, by diff hunk, or by detected logical grouping across files (see
  [Which mode should I use?](../README.md#which-mode-should-i-use)).
- **A `--check` mode** to audit commits made by hand against the same
  breaking-change/type classification, usable as a CI or hook gate.
- **`--release-notes`** to turn a tag-to-branch diff into user-facing release
  notes for app store listings, not just commit messages.
- **No prompt-module or config-loading machinery** to configure — `commitsmith`
  owns the full prompt → response → format pipeline directly.

## Why not TypeScript?

Deliberately plain JavaScript. Adding TypeScript would mean a build step
(`tsc`) and shipping compiled output instead of the source files directly —
more moving parts than it's worth. If the model-response parsing ever needs
stronger type-checking, JSDoc annotations (checkable via `tsc --checkJS`, no
build step) are the planned next step rather than a full TS rewrite.

## Project structure

```
commitsmith.mjs              executable entry point — just wires up src/cli.mjs
src/
  cli.mjs                 top-level dispatch (which mode to run)
  cli-args.mjs             parses process.argv into flags
  flag-validation.mjs      strict option validation (unknown flags, wrong-mode flags)
  pickers.mjs              interactive pickers: branch, range start, version, tags, hooks, stand-up period
  changelog-guard.mjs      a changelog is never committed with other files
  changelog-ai.mjs         `--changelog --ai`: model merge/reword, validated, with an offline fallback
  exclude.mjs, exclude-detect.mjs   which files feed breaking-change detection; `init breaking` detection
  config.mjs               env vars + config file → resolved settings (provider, model, host, ...)
  constants.mjs            gitmoji map, allowed commit types
  die.mjs                  fail-fast helper
  secrets.mjs              OS keychain read/write for an API key, per provider
  git.mjs                  all git plumbing (diffs, staged files, hunks, commit, last tag, tag-to-branch range diff)
  prompts.mjs               the three model prompts (single-diff, grouping, release notes)
  parsing.mjs               model JSON → commit message / file groups / release-note bullets
  generate.mjs              diff text → generated message (ties prompts/parsing/providers together)
  ui.mjs                    printHelp, the edit-in-$EDITOR confirmation prompt
  providers/
    stream.mjs               shared SSE/NDJSON streaming + timeout handling
    ollama.mjs, openai.mjs, anthropic.mjs   one per wire format (openai.mjs also serves Groq, OpenRouter, Gemini, Mistral, DeepSeek)
    index.mjs                 provider dispatch + model-fallback retry loop
    list-models.mjs           live "what models exist" lookup, used by `commitsmith init`
  modes/
    single.mjs, split.mjs, group.mjs, split-hunks.mjs, check.mjs, changelog.mjs, bump.mjs, release.mjs,
    release-notes.mjs, init.mjs, init-breaking.mjs, init-github.mjs, use.mjs, interactive-stage.mjs   one per CLI mode (plus the staging prompt)
  rulesets/
    cli.mjs                  `commitsmith rulesets` (sync, bulk, ui, exclude, profile)
    lib.mjs, db.mjs, ui.mjs  gh/GraphQL access + plan/apply/delete, node:sqlite cache, local web UI
    workflows.mjs, workflows-ai.mjs   suggest the workflows a repo lacks (offline, or judged by a model) and open a PR
scripts/
  check-syntax.mjs          node --check over the entry point and every src/**/*.mjs file
test/
  git.test.mjs, parsing.test.mjs   unit tests for pure diff/hunk and model-output parsing
```

No build step — Node runs the `.mjs` files directly, both from a local clone
and from the published npm package (`src/` is included in `files`).

## Release process

Versions are unprefixed (`1.0.0`, not `v1.0.0`) — `tag_prefix: ""` in
`.github/workflows/bump-version.yml` enforces this when it tags.

`.github/workflows/ci-check.yml` ("CI") runs on every push and PR (Node 22 &
24): `pnpm install --frozen-lockfile`, `pnpm format:check`, `pnpm test` (syntax
checks + unit tests), a `node commitsmith.mjs --help` smoke test,
`package.json` validation, `pnpm audit --production`, and `pnpm pack`.

When CI succeeds on a push to `main` (`ci-check.yml` calls it, so it runs on `main`), `.github/workflows/bump-version.yml` tags and releases with
[`masgeek/github-tag-action`](https://github.com/masgeek/github-tag-action) (`@release`),
the maintainer's fork of the tag action. It reads the commit messages itself — no AI:
gitmoji-prefixed conventional commits are understood, a breaking change (💥, `type!:` or a
`BREAKING CHANGE:` footer) means major, `feat` minor, `fix` and other code changes patch,
and `default_bump: false` skips the release when only docs/test/ci/style/chore landed. It
pushes an annotated, unprefixed tag and creates the GitHub Release with the changelog as
its body. (`commitsmith --bump` and the reusable `release/` action apply the same rules
locally or in other projects.) When the release is published,
`.github/workflows/publish-npm.yml` runs `pnpm test` plus the `--help` smoke
test, pins `package.json` to that tag in the CI checkout (so the committed
version doesn't have to match), then stages the publish with
`npm stage publish --provenance --access public` via npm Trusted Publishing
(OIDC) — no long-lived `NPM_TOKEN`. A maintainer must still run
`npm stage approve <stage-id>` (or approve on npmjs.com with 2FA); the
stage-only Trusted Publisher is deliberate.

Work on `develop` goes to `main` through `.github/workflows/next-release.yml`:
after CI succeeds on `develop`, it opens a PR titled `Release: <first line of
the commit message>` targeting `main`.

The CI commands, exit codes and ready-made workflows are documented in [CI guide](ci.md).

A manual alternative is `pnpm version patch` (or `minor`/`major`) followed by
`git push --follow-tags`, but the automated path above is the normal one.

> First-ever publish only: npm's Trusted Publisher config must point at an
> _existing_ package, so the very first release has to be published
> manually with a token before Trusted Publishing can be configured on
> npmjs.com for this package.
