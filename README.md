# commitsmith

Minimal git commit message generator powered by a local [Ollama](https://ollama.com)
model, Ollama Cloud, OpenAI, Anthropic, or any OpenAI-compatible endpoint.

`commitsmith` talks to its model provider directly with a strict, structured
prompt — full control over the output format, no third-party prompt
templates or config-loading machinery in the way.

---

## Features

- Gitmoji-prefixed [Conventional Commits](https://www.conventionalcommits.org/)-style
  messages with a bulleted summary of concrete changes (see [Commit message
  format](#commit-message-format))
- Structured JSON model output (reliable to parse — no prose-scraping)
- **Breaking change detection** — flips the leading gitmoji to 💥 and
  annotates the relevant bullet inline
- Four granularities:
  - one message for all staged changes
  - `--split` — auto-detects edits spread across multiple files that belong
    to the same logical change and merges them into one commit; everything
    else still gets one commit per file (pass `--no-group-detection` for the
    old strict one-commit-per-file behavior)
  - one commit **per logical diff hunk** (`--split-hunks`)
  - `--group` — the same relatedness detection as `--split`, without the
    single-file fallback
- **Multiple providers** — local Ollama (default), Ollama Cloud, OpenAI, Anthropic, Groq,
  OpenRouter, Google Gemini, Mistral, DeepSeek, or any other OpenAI-compatible endpoint
  (Together, a self-hosted vLLM/LM Studio server, etc.) — see [Providers](#providers)
- `--check` — re-classifies the last commit's diff and warns if the message
  someone wrote by hand looks inconsistent (wrong type, missed breaking-change
  flag); exits non-zero, so it doubles as a CI/hook gate
- **Workflow helpers** — `--release` (bump + changelog + tag + push + GitHub Release),
  `--fixup` (attach staged changes to the commit they belong to), `--reword` (fix bad
  messages across a branch), `--standup`, a `--lint-commits` CI check with a ready-made
  GitHub Action, plus repo-style learning, scope inference and size warnings
  (see [One-command release](#one-command-release---release))
- `--release-notes` — prints user-facing release-note bullets for the changes
  since the last git tag (or `--from <ref>`), compared against HEAD or a
  specified `--branch <ref>` — for pasting into store listings (Play Store,
  App Store, etc.); see [Release notes](#release-notes)
- **A tidy changelog** — `--changelog` is built against `main`, never lists changelog or release
  bookkeeping commits, can merge related commits (`--combine`) or have a model tidy each section
  (`--ai`), and a changelog is always committed on its own — see
  [Version bump and changelog](#version-bump---bump-and-changelog---changelog)
- **Breaking-change filters** — choose which file types and folders are analyzed for breaking
  changes (`commitsmith init breaking`)
- **Branch and tag protection** — `commitsmith rulesets` applies, lists and deletes GitHub
  rulesets and suggests the workflows a repo lacks (see
  [Branch and tag protection](#branch-and-tag-protection-commitsmith-rulesets))
- Streaming generation with live progress, and automatic fallback across
  `COMMITSMITH_FALLBACK_MODELS` if the primary model fails or times out
- Pre-flight checks (git repo detection, provider reachability)
- Request timeout handling — no hangs on a stuck call

---

## Requirements

- Node.js **^22.18.0 || >=24.0.0** (see `engines` in `package.json`; uses native `fetch`)
- Git
- One of:
  - [Ollama](https://ollama.com) running locally with a pulled model (default provider):
    ```bash
    ollama pull qwen2.5-coder:7b
    ```
  - An [Ollama Cloud](https://ollama.com), [OpenAI](https://platform.openai.com),
    [Anthropic](https://console.anthropic.com), or [Groq](https://console.groq.com) API key — see [Providers](#providers)

---

## Providers

Set via `COMMITSMITH_PROVIDER` (env var or `provider` in a config file — see
[Configuration](#configuration)). Default: `ollama`.

| Provider                                   | `COMMITSMITH_PROVIDER` | API key required            | Default host                                              |
| ------------------------------------------ | ---------------------- | --------------------------- | --------------------------------------------------------- |
| Local Ollama                               | `ollama`               | no                          | `http://localhost:11434`                                  |
| Ollama Cloud                               | `ollama-cloud`         | yes (`COMMITSMITH_API_KEY`) | `https://ollama.com`                                      |
| OpenAI (or any OpenAI-compatible endpoint) | `openai`               | yes                         | `https://api.openai.com/v1`                               |
| Anthropic                                  | `anthropic`            | yes                         | `https://api.anthropic.com`                               |
| Groq                                       | `groq`                 | yes                         | `https://api.groq.com/openai/v1`                          |
| OpenRouter                                 | `openrouter`           | yes                         | `https://openrouter.ai/api/v1`                            |
| Google Gemini                              | `gemini`               | yes                         | `https://generativelanguage.googleapis.com/v1beta/openai` |
| Mistral                                    | `mistral`              | yes                         | `https://api.mistral.ai/v1`                               |
| DeepSeek                                   | `deepseek`             | yes                         | `https://api.deepseek.com`                                |

```bash
# Local Ollama (default) — nothing to set
commitsmith

# Ollama Cloud — https://ollama.com/settings/keys
COMMITSMITH_PROVIDER=ollama-cloud COMMITSMITH_API_KEY=... COMMITSMITH_MODEL=qwen3-coder:480b-cloud commitsmith

# OpenAI
COMMITSMITH_PROVIDER=openai COMMITSMITH_API_KEY=sk-... COMMITSMITH_MODEL=gpt-4o-mini commitsmith

# Anthropic
COMMITSMITH_PROVIDER=anthropic COMMITSMITH_API_KEY=sk-ant-... COMMITSMITH_MODEL=claude-haiku-5-5 commitsmith

# Groq — https://console.groq.com/keys (default model llama-3.3-70b-versatile)
COMMITSMITH_PROVIDER=groq COMMITSMITH_API_KEY=gsk_... commitsmith

# OpenRouter (model ids like openai/gpt-4o-mini), Gemini, Mistral, DeepSeek — same shape:
COMMITSMITH_PROVIDER=openrouter COMMITSMITH_API_KEY=sk-or-... COMMITSMITH_MODEL=anthropic/claude-3.5-haiku commitsmith
COMMITSMITH_PROVIDER=gemini COMMITSMITH_API_KEY=... commitsmith      # gemini-2.0-flash
COMMITSMITH_PROVIDER=mistral COMMITSMITH_API_KEY=... commitsmith     # mistral-small-latest
COMMITSMITH_PROVIDER=deepseek COMMITSMITH_API_KEY=... commitsmith    # deepseek-chat

# Any other OpenAI-compatible endpoint (Together, OpenRouter, a self-hosted
# vLLM/LM Studio server, etc.) — point COMMITSMITH_PROVIDER=openai at it:
COMMITSMITH_PROVIDER=openai COMMITSMITH_HOST=https://api.together.xyz/v1 COMMITSMITH_API_KEY=... COMMITSMITH_MODEL=<model> commitsmith
```

`--split`/`--group` relatedness detection, `--check`, and `--release-notes` use
the same provider and model as everything else — no separate configuration needed.

---

## Installation

### Option A — Install from npm (recommended)

```bash
npm install -g @masgeek/commitsmith
# or
pnpm add -g @masgeek/commitsmith
```

Verify:

```bash
commitsmith --help
```

The same binary is also installed as `csmith` and `csm`, so any example in this
README works with the shorter names (e.g. `csm --split -y`).

### Option B — Local clone, installed globally via pnpm

```powershell
cd D:\Dev\js\commitsmith
pnpm add -g file:.
```

> `pnpm add -g .` (bare dot) fails on some pnpm/Windows setups with
> `ERR_PNPM_PACKAGE_MANAGER_ADD_RESOLVE_LATEST` (pnpm treats `.` as a
> registry package name instead of a local path). Use the explicit `file:`
> prefix as shown above. If that still fails, pack and install the
> tarball instead:
>
> ```powershell
> pnpm pack
> pnpm add -g ./commitsmith-1.0.0.tgz
> ```

This is a real install (not a live symlink) — after editing
`commitsmith.mjs`, re-run `pnpm add -g file:.` to pick up changes.

To remove either install method:

```bash
npm uninstall -g @masgeek/commitsmith
# or
pnpm remove -g commitsmith
```

### Option C — Install directly from GitHub (no npm publish needed)

Useful for trying an unpublished change, or if you don't want to wait for
a version bump on npm:

```bash
npm install -g github:masgeek/commitsmith
# or a specific branch/tag/commit:
npm install -g github:masgeek/commitsmith#main
npm install -g github:masgeek/commitsmith#1.2.0

# pnpm equivalent:
pnpm add -g github:masgeek/commitsmith
```

This clones and installs straight from the repo — no `.tgz`, no local
path juggling. Works the same as the npm-registry install once done;
`commitsmith` lands on your PATH either way.

### Option D — Git alias (no packaging)

```powershell
git config --global alias.aicommit '!node D:/Dev/js/commitsmith/commitsmith.mjs --commit'
git config --global alias.aicommit-split '!node D:/Dev/js/commitsmith/commitsmith.mjs --split --commit'
git config --global alias.aicommit-hunks '!node D:/Dev/js/commitsmith/commitsmith.mjs --split-hunks --commit'
git config --global alias.aicommit-group '!node D:/Dev/js/commitsmith/commitsmith.mjs --group --commit'
```

Then from any repo: `git aicommit`, `git aicommit-split`, `git aicommit-hunks`, `git aicommit-group`.

### Option E — Per-project npm script

Add to `package.json`:

```json
{
  "scripts": {
    "commit": "commitsmith",
    "commit:go": "commitsmith --commit",
    "commit:split": "commitsmith --split --commit",
    "commit:hunks": "commitsmith --split-hunks --commit",
    "commit:group": "commitsmith --group --commit",
    "commit:check": "commitsmith --check",
    "release-notes": "commitsmith --release-notes"
  }
}
```

(assumes the npm package is installed; use `node commitsmith.mjs` instead if running from a local clone)

This repo's own `package.json` ships these same scripts (`npm run commit`,
`commit:go`, `commit:split`, `commit:hunks`, `commit:group`, `commit:check`,
`release-notes`) for working on `commitsmith` itself, plus `npm test`, which
syntax-checks `commitsmith.mjs` and every module under `src/` (see
[Project structure](#project-structure)).

---

## Commit message format

```
<gitmoji> <type>(<scope>): <subject>

* <change 1>
* <change 2> [BREAKING CHANGE: only present if applicable]
```

Example:

```
♻️ refactor(RbacSeeder): extract permission logic into helper methods

* extracted permission seeding into seedPermissions()
* extracted ID resolution into resolvePermissionId()
* added return type hints
```

### Gitmoji mapping

| Gitmoji | Type                           | Meaning                             |
| ------- | ------------------------------ | ----------------------------------- |
| ✨      | `feat`                         | new features                        |
| 🐛      | `fix`                          | bug fixes                           |
| 📝      | `docs`                         | documentation                       |
| 🎨      | `style`                        | formatting                          |
| ♻️      | `refactor`                     | code refactoring                    |
| ⚡      | `perf`                         | performance                         |
| ✅      | `test`                         | tests                               |
| 🛠️      | `build`                        | build system                        |
| 👷      | `ci`                           | CI/CD                               |
| 🔧      | `chore`                        | maintenance                         |
| 🔒      | `security`                     | security updates                    |
| ♿      | `accessibility`                | accessibility improvements          |
| 🗑️      | `removal`                      | feature or code removal             |
| 💥      | _(overrides the type's emoji)_ | commit flagged as a breaking change |

When a commit is flagged breaking, 💥 replaces the type's normal gitmoji as
the leading emoji, and the specific bullet responsible is annotated inline
with `[BREAKING CHANGE: <reason>]`. This applies in every generation mode —
default, `--split`, `--split-hunks`, and `--group`. `--check` reuses the same
classification to audit an existing commit message instead of generating one.

---

## Usage

```bash
commitsmith init                    # interactive setup — choose a provider/model, write a config file

git add <files>

commitsmith                        # print a message for all staged changes (no commit)
commitsmith --commit                # generate, confirm, then commit
commitsmith -y                      # generate and commit, no confirmation

commitsmith --split                 # auto-detect related files, merge them; one message per file otherwise
commitsmith --split --commit        # same, confirm and commit each resulting commit
commitsmith --split -y              # same, no confirmation prompts
commitsmith --split --no-group-detection -y  # strict one commit per staged file, no relatedness detection

commitsmith --split-hunks --commit  # one commit per logical diff hunk
commitsmith --split-hunks -y        # same, no confirmation prompts

commitsmith --group --commit        # cluster related staged files, one commit per group (no per-file fallback)
commitsmith --group -y              # same, no confirmation prompts

commitsmith --split-hunks --dry-run # preview hunks + messages, no staging or commits
commitsmith --check                 # re-classify HEAD's diff, warn if its message looks inconsistent
commitsmith --check --from v1.0.0   # scan every commit since a ref (pre-release gate for unflagged breaking changes)

commitsmith --release-notes         # print user-facing notes since the last tag, compared against HEAD
commitsmith --release-notes --from v1.0.0   # use a specific base ref instead of the last tag
commitsmith --release-notes --branch main   # compare the base ref against a branch instead of HEAD
commitsmith --release-notes --store play --lang fr,sw --output notes.md   # 500-char limit, extra languages, save to a file

commitsmith --no-interactive        # never prompt (automatic when piped or CI is set); --interactive forces prompts on a TTY

commitsmith --no-breaking-detection # skip breaking-change classification
commitsmith --help                  # short overview: one line per command
commitsmith help <command>          # full page for one command, e.g. commitsmith help pr
commitsmith <command> --help        # same: commitsmith init github --help, commitsmith --review --help
```

At any confirmation prompt (`[y/N/e]`), answer `e` to open the generated message
in `$GIT_EDITOR`/`$EDITOR` (falls back to `notepad`/`vi`) before committing.

### Which mode should I use?

| Mode                           | Granularity                                                                                   | Use when                                                                                                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| default                        | one commit for everything staged                                                              | quick, single logical change across files                                                                                                                                                              |
| `--split`                      | merges related files into one commit each, one commit per file for everything else            | several files staged together, some of which belong to the same feature/fix and some don't (e.g. a migration + model + seeder for one feature, plus an unrelated typo fix elsewhere) — the common case |
| `--split --no-group-detection` | strict one commit per file                                                                    | you specifically want no relatedness detection, e.g. for a quick skim-and-commit workflow                                                                                                              |
| `--split-hunks`                | one commit per diff hunk                                                                      | one file with several distinct, unrelated edits (e.g. multiple refactors in one seeder/class)                                                                                                          |
| `--group`                      | one commit per detected group of related files, no per-file fallback for a single staged file | same relatedness detection as `--split`, when you want to be explicit about expecting groups                                                                                                           |
| `--check`                      | read-only — classifies HEAD's existing diff                                                   | verifying (by hand, in CI, or in a hook) that someone's handwritten commit message didn't miss a breaking-change flag or use the wrong type                                                            |
| `--release-notes`              | read-only — summarizes the diff from a tag/base to HEAD or `--branch <ref>`                   | writing user-facing release notes for an app store listing or a release announcement                                                                                                                   |

---

## `--split` / `--group` relatedness detection — how it works and its limits

1. Sends **all** staged files' diffs to the model in a single request, each
   truncated to `COMMITSMITH_GROUP_MAX_DIFF_PER_FILE` characters
2. The model returns a JSON list of groups, each with its own file list,
   type, scope, subject, bullet-point changes, and breaking-change flag —
   files are clustered together only when they implement the same logical
   change. Each group's breaking-change flag is assessed independently, so a
   breaking rename split across two files is still flagged 💥 even though
   the change touches multiple files.
3. Every staged file is guaranteed to end up in exactly one commit:
   - if the model misses or duplicates a file, leftover files are swept
     into a trailing `🔧 chore: update remaining files` group rather than
     silently dropped
   - if the model's response doesn't parse into a valid grouping at all,
     `--split` automatically falls back to a strict one-commit-per-file
     split, and `--group` does the same
4. For `--split`, if only one file is staged there's nothing to detect
   relatedness among, so it skips straight to a one-commit-per-file split
   (trivially, a single commit). `--group` falls back to the default
   single-commit mode instead in that case.
5. Pass `--no-group-detection` to `--split` to skip this step entirely and
   always get the strict one-commit-per-file behavior from before this
   feature existed.

**Caveats:**

- Sends every staged file's diff in one request, so it's more sensitive to
  `COMMITSMITH_TIMEOUT_MS` and model context length on large changesets than
  the other modes. Lower `COMMITSMITH_GROUP_MAX_DIFF_PER_FILE` if you're
  staging many files at once.
- Grouping quality depends on the model actually recognizing the
  relationship between files (e.g. a migration and the model it backs) —
  weaker models may under- or over-group. Review the printed groups before
  confirming each commit.

---

## `--split-hunks` — how it works and its limits

1. Unstages everything (`git reset`)
2. Parses each file's staged diff into individual `@@` hunks
3. Re-stages one hunk at a time via `git apply --cached` — the same
   underlying mechanism `git add -p` uses
4. Generates a message scoped to just that hunk and commits it before
   moving to the next

**Caveats:**

- New, deleted, and binary files can't be meaningfully split — they're
  committed whole, as a single commit, automatically.
- If a hunk's patch fails to apply cleanly during the sequential process
  (rare — usually adjacent/overlapping context conflicts), that file falls
  back to committing all its remaining changes as one commit. A warning is
  printed; nothing is lost.
- If the script is interrupted mid-run, you may end up with some hunks
  committed and the rest left **unstaged** in your working tree. Just
  `git add` and re-run.

Test on a low-stakes branch or file before trusting it on real work, or use
`--dry-run` (below) to preview without touching the index at all.

### `--dry-run`

`commitsmith --split-hunks --dry-run` previews the detected hunks and their
generated messages without running `git reset`, `git apply --cached`, or any
commit — your staged changes are left exactly as they were. With `--pr` it
previews the title and description without opening or updating the pull
request. Only supported with `--split-hunks` and `--pr`; passing it with any
other mode, or combining it with `--commit`, `--create` or `-y`, is rejected
before anything runs.

---

## `--check`

`commitsmith --check` re-sends HEAD's existing diff to the model and compares
its classification against the commit message that was actually written —
useful for catching commits made by hand (bypassing `commitsmith`) that forgot a
💥/`BREAKING CHANGE` flag or used a mismatched type. Read-only: it never
touches the index or rewrites history, and it exits non-zero when it finds an
issue, so it works as a CI check or a post-commit/pre-push hook gate.

`commitsmith --check --from <ref> [--branch <ref>]` does the same for **every
non-merge commit** in `<ref>..HEAD` (or `..<branch>`) — a pre-release gate that
lists each commit as ✅ or ⚠ and exits non-zero if any breaking change went
unflagged. It makes one model call per commit and checks at most the newest 50
(narrow `--from` to cover more).

```bash
commitsmith --check --from 1.0.0   # everything since the 1.0.0 tag
```

### Commit rules, gitmoji and ticket links

Project conventions go in your config (`commitRules`, `ticketLinks`, …):

```json
{
  "commitRules": {
    "scopes": ["cli", "api", "docs"],
    "requireScope": true,
    "allowedTypes": ["feat", "fix", "docs", "chore"],
    "maxSubjectLength": 60,
    "gitmoji": false
  },
  "ticketPattern": "PROJ_(\\d+)",
  "ticketFooter": "Closes"
}
```

- **Rules** are told to the model, applied to its answer (a scope or type outside
  your lists is replaced — scope dropped, type becomes `chore` when allowed), and
  enforced by `--lint-message` (the commit-msg hook) and `--check`. The hook reads
  them straight from the config files, so it stays offline and fast. Bad values are
  ignored with a warning (see `commitsmith doctor`), never an error.
- **`gitmoji: false`** (or `--no-gitmoji` for one run) produces `type(scope): subject`
  without the emoji; a breaking change is then `type(scope)!:` plus the
  `BREAKING CHANGE:` footer. Messages with or without an emoji are understood
  everywhere (check, bump, changelog, review menu).
- **Ticket links:** a branch like `feature/ABC-123-login` adds `Refs: ABC-123` to every
  generated commit message and PR description; `feat/123-login`, `issue-123` and
  `gh-123` give `Refs: #123`. Uppercase Jira/Linear-style keys only by default, so
  `feat/login-2` is never mistaken for a ticket. `ticketPattern` (a regex; its first
  capture group wins) overrides detection, `ticketFooter` changes the word
  (`Closes`, `Fixes`, …; also `COMMITSMITH_TICKET_FOOTER`), and `ticketLinks: false`
  turns it off. A ticket the message already mentions isn't added twice.

These keys fall back to your global config when a project `.commitsmithrc.json`
exists, like the GitHub App settings.

### `commitsmith doctor`

One command that checks the whole setup and prints ✔ / ⚠ / ✖ per item: Node
version, provider, config file, API key, provider reachability, whether your model
exists, `gh` login, the GitHub App (verified against GitHub and the repo), secret
guard mode, commit-rule warnings, the current branch's ticket, installed hooks,
and whether `commitsmith` is on your `PATH`. Exits `1` if anything is broken.

### `--amend`

`commitsmith --amend` regenerates the message of the last commit from its own diff,
shows the usual review menu (edit, change type, regenerate, …) and rewrites only the
message. It refuses when changes are staged (an amend would fold them in). If HEAD is
already on a remote branch it warns that amending needs a force-push, and with `-y`
requires `--force` as well. Rules, the breaking-change footer and the ticket footer
all apply.

### `--review`

`commitsmith --review` asks the model for a code review of your staged (else
unstaged) changes, or of a range with `--from <ref> [--branch <ref>]`: real problems
ranked high / medium / low with file, line, why and a suggested fix — not style nits —
plus behavior that has no test coverage. It is read-only. Exit code is `0` by default;
`--fail-on high|medium|low` makes it `1` when a finding reaches that level (handy in
CI); `2` means part of the answer couldn't be parsed. Large diffs are reviewed per
file (first 30). Likely secrets are redacted before anything is sent.

### Secret guard (`--scan`)

Diffs are sent to a model, so every request is passed through a secret guard
first (`COMMITSMITH_SECRET_GUARD`, or `secretGuard` in config):

| Mode               | Behavior                                                                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redact` (default) | Likely secrets become `[REDACTED:…]` in what the model sees, and a warning is printed. The secret is **still in your changes** — don't commit it. |
| `block`            | Refuses to send anything that contains a likely secret.                                                                                           |
| `off`              | No filtering (also `--no-secret-guard` for one run).                                                                                              |

It recognizes AWS, GitHub, Slack, Google, OpenAI, Anthropic and Stripe keys, JWTs,
private-key blocks, `password`/`api_key`/`token = "…"` assignments (placeholders
like `your_password` are ignored), and sensitive files — `.env*` (not
`.env.example`), `*.pem`, `*.key`, `*.p12`, SSH keys — whose contents are replaced
entirely. It is pattern-based, so treat it as a safety net rather than a guarantee.

`commitsmith --scan` runs the same detection offline on your staged (else
unstaged) changes, prints `file:line  type  sample` (never the full secret) and
exits `1` if anything is found.

### Version bump (`--bump`) and changelog (`--changelog`)

Both work offline from your git history; neither calls a model.

```bash
commitsmith --bump                 # current 1.0.4, suggested minor → 1.1.0, and why
commitsmith --bump --apply         # write the version into package.json (not committed)
commitsmith --bump --tag           # create a local annotated tag (not pushed)
commitsmith --bump --tag --push    # create the tag and push it to origin (tag only, never forced)
commitsmith --bump --tag --push --github   # …and publish the GitHub Release for it (needs gh)

commitsmith --changelog            # create or refresh CHANGELOG.md: unreleased + every tag
commitsmith --changelog --release-version 1.1.0   # cut a release: [Unreleased] becomes [1.1.0]
commitsmith --changelog --unreleased              # refresh only the unreleased section
commitsmith --changelog --stdout                  # print instead of writing a file
commitsmith --changelog --output docs/HISTORY.md  # write another file
```

**Bump rules** (commits since the last tag, or `--from <ref>`): a breaking change (💥 header,
`type!:` or a `BREAKING CHANGE:` footer) means **major**, `feat`/`accessibility`/`removal`
**minor**, `fix`/`perf`/`security`/`refactor`/`build` (and unrecognized commits) **patch**;
only docs/test/ci/style/chore commits mean **none**. Tags keep the prefix of the last tag
(`v` or none).

**The changelog** tracks every semver tag reachable from `HEAD` (`1.2.3` or `v1.2.3`):

```markdown
# Changelog

## [Unreleased] ← commits since the newest tag

## [1.0.4] - 2026-11-26 ← commits between 1.0.3 and 1.0.4, dated by the tag

## [1.0.3] - 2026-11-26

## [1.0.0] - 2026-11-26 ← oldest tag: everything up to it
```

Each section lists breaking changes first (with their footers), then commits by type;
`ci`/`test`/`style`/`chore` are hidden unless `--all`.

- **It is built against `main`** (or `master`; `origin/main` when there is no local one), not whatever you have checked out. On a terminal you are asked which branch to use, `main` preselected; `--stdout` and `-y` skip the question, `--branch <ref>` picks one explicitly, and a repo without `main` uses `HEAD`.
- **It writes `CHANGELOG.md`** in the current directory by default (`--output <file>` picks
  another file, `--stdout` prints instead). The file is created if it is missing. If it
  exists it is _merged_, not overwritten: `[Unreleased]` is refreshed, releases that are missing are inserted in version
  order, and releases already in the file are left exactly as you wrote them. `--rebuild`
  regenerates the whole file instead.
- **Bookkeeping commits are left out.** `chore(release): <tag>`, anything scoped `changelog` and
  subjects like "update CHANGELOG.md" describe the file itself, so they never appear in a
  section (even with `--all`).
- **`--combine`** merges commits of the same type and scope that are about the same thing into
  one entry listing every hash; related commits worded differently become sub-bullets under
  their scope. Breaking changes are never nested. Offline.
- **`--ai`** has your configured model merge commits that are one change and reword each entry for
  readers (implies `--combine`). The model can only regroup and reword: every commit stays
  accounted for, a breaking change stays breaking, and an unusable answer, a model error or a
  section over 150 commits falls back to `--combine` with a warning. Without `--rebuild` only the
  unreleased section and releases missing from the file are sent. The commit subjects go to your
  model provider through the secret guard (a local Ollama keeps them on your machine).
- **A changelog is always its own commit.** When it is staged with other files, those are committed
  first and the changelog separately; `--group`/`--split` keep it out of every group;
  `commitsmith` refuses to commit it together with other files, and the pre-commit hook rejects a
  staged mix (bypass once with `--no-verify`).
- **`--release-version <v>`** labels the unreleased changes as `<v>` with today’s date
  (replacing `[Unreleased]` in an existing file) — run it when you cut a release, before tagging.
- **`--from <ref>`** limits the history to what came after that ref; `--branch <ref>` ends it
  there instead of at `HEAD`.
- With no version tags at all, the whole history is shown as unreleased.

### One-command release (`--release`)

```bash
commitsmith --release                        # preview the plan
commitsmith --release -y --push --github     # cut and publish
commitsmith --release -y --release-version 2.0.0 --no-changelog
```

Chains what `--bump` and `--changelog` do: picks the next version from the commits since
the last tag (or takes `--release-version`), writes it into `package.json`, adds a
`[<version>]` section to `CHANGELOG.md`, commits the version as `chore(release): <tag>` and the
changelog on its own as `docs(changelog): update changelog for <tag>`, and creates an
annotated tag (same prefix style as the last tag). On a terminal it asks which version to release
(the suggestion first, then patch / minor / major, or your own) and whether to push and create the
GitHub Release; the flags answer those questions up front. `--push` pushes the branch and the tag
(never forced); `--github` then creates the GitHub Release with that version's changelog
section as its body (`--draft` for a draft, `--as-bot` to use your GitHub App; versions
with a prerelease part are marked as pre-releases). It is a **preview** until you confirm
in a terminal or pass `-y`, and it refuses to start with uncommitted changes. No model is
called. If your repository already tags releases in CI on every merge, use `--bump` or
`--changelog` instead so the two don't collide.

### Releases from tags (`--release-tags`)

```bash
commitsmith --bump --tag --push      # tag from the commits and push the tag
commitsmith --release-tags -y        # publish a GitHub Release for the newest tag
commitsmith --release-tags --all     # preview a backfill: every tag without a release
```

Publishes GitHub Releases (via `gh`) for tags that have none. Each body is that tag's
changelog section, breaking changes first — built from git history, no model. By default
only the newest tag is published, and only if it has no release; `--all` backfills every
tag without one, oldest first, marking just the newest non-pre-release as "latest". Only
tags already on `origin` qualify (the release is created with `--verify-tag`); `--draft`
and `--as-bot` work as for `--release`. A preview until you confirm or pass `-y`.

### `--fixup` and `--reword`

```bash
git add src/git.mjs
commitsmith --fixup                 # which earlier commit do these lines belong to?
commitsmith --fixup --autosquash -y # …and fold it in right away

commitsmith --reword                # preview: regenerate the messages that break your rules
commitsmith --reword -y             # rewrite them
```

`--fixup` runs `git blame` on the lines your staged change touches, ranks the commits that
own them, and records a `fixup!` commit for the one you pick (`-y` takes the top one).
Only commits that are neither pushed nor tagged are candidates; brand-new files can't be
attributed. `--autosquash` then folds the fixup in with a non-interactive rebase. No model.

`--reword` regenerates, from each commit's own diff, the messages on this branch
(`<default branch>..HEAD`, or `--from <ref>`) that fail your commit rules — every commit
with `--all`. File contents never change: commits are re-created on the same trees with
the same authors and dates, `Co-authored-by`/`Refs`-style trailers are kept, and the old
tip is saved as `refs/commitsmith/backup/<branch>-<time>` (the exact undo command is
printed). It needs a straight line of commits (merge commits stop it), drops commit
signatures, and refuses commits that are already on a remote unless you pass `--force`.

### Smarter prompts and size warnings

- **Style learning** — the model is shown your last few conventional commit subjects and
  asked to match their tone and scope naming (`styleExamples`, default 8; `0` or
  `--no-style` turns it off).
- **Scope inference** — when every changed file points at the same scope — a workspace
  package (`pnpm-workspace.yaml` / `package.json` `workspaces`), a folder under `src/`, or a
  single file's name — that scope is suggested to the model and filled in if it leaves the
  scope empty. It respects `commitRules.scopes` (`inferScope: false` or `--no-scope-hint` turns it off).
- **Size warnings** — a single commit of a very large change, one that spans many unrelated
  areas, includes generated output (`dist/`, `*.min.js`), changes a lockfile without its
  manifest, or stages binary files prints a heads-up suggesting `--group` or `--split`
  (`diffWarnings: false` or `--no-warnings` silences it).

### `--standup`

```bash
commitsmith --standup                              # since the last working day
commitsmith --standup --since "1 week ago" --all-branches --copy
commitsmith --standup --author all                 # the whole team
```

A short **Done / In progress** update in plain language from your commits (Monday looks
back to Friday) plus the files you have uncommitted. `--since` takes anything git
understands (`yesterday`, `3 days ago`, `2026-01-15`). The update goes to stdout, the
header to stderr.

### CI: `--lint-commits` and the GitHub Action

> **Full guide:** [docs/ci.md](docs/ci.md) — every CI command with its exit codes, PR-check
> and release workflows (tag action, release action, plain commands), and model settings in CI.

`commitsmith --lint-commits [--from <ref>]` checks every non-merge commit message in
`<ref>..HEAD` (default: default branch..HEAD) against your commit rules — offline, no model —
and exits `1` on failures. The repository ships a composite action wrapping it:

```yaml
# .github/workflows/commits.yml
name: Commits
on: pull_request
jobs:
  commitsmith:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: masgeek/commitsmith@main
        # optional AI breaking-change review of the whole PR:
        # with:
        #   breaking: warn            # off (default) | warn | fail
        #   provider: anthropic
        #   api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

Rules come from the repository's `.commitsmithrc.json` (`commitRules`). Other inputs:
`base` (defaults to the pull request's base commit), `lint-commits`, `version`,
`node-version`, `model`.

#### Release action (`masgeek/commitsmith/release`)

A second, independent action releases any project from its conventional commits — it
decides the version (`--bump`), writes the notes (`--changelog`), pushes the tag and
creates the GitHub Release. Offline, no model, no other tag/release actions needed:

```yaml
# .github/workflows/release.yml
name: Release
on:
  push:
    branches: [main]
permissions:
  contents: write
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: masgeek/commitsmith/release@main # pin a tag or SHA in real projects
```

| Input                        | Default        |                                                                                                                                                                                 |
| ---------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `token`                      | `github.token` | Pushes the tag and creates the release. Releases made with the default token don't trigger other workflows — pass a GitHub App or PAT token if a publish workflow should start. |
| `dry-run`                    | `false`        | Work out the version and notes (outputs, job summary) but tag and release nothing.                                                                                              |
| `draft`                      | `false`        | Create the release as a draft.                                                                                                                                                  |
| `title-prefix`               | `Version `     | Release title = prefix + tag.                                                                                                                                                   |
| `version`                    | `latest`       | commitsmith version to run (npm version or dist-tag).                                                                                                                           |
| `cli`                        | —              | Run this command instead of the npm package, e.g. `node commitsmith.mjs`.                                                                                                       |
| `setup-node`, `node-version` | `true`, `22`   | Install Node first (set `setup-node: false` if the job already did).                                                                                                            |

Outputs: `released`, `tag`, `level` (`major`/`minor`/`patch`/`none`), `breaking`, `notes-file`
— so later steps can react, e.g. `if: steps.release.outputs.released == 'true'`. The action
fetches full history and tags itself. Nothing is released when only docs, tests, CI,
style or chore commits landed. Tags keep the prefix of the previous tag (`v` or none).
(This repository itself releases through the tag action — see [Release process](#release-process).)

### Git hooks

```bash
commitsmith hook install              # asks which hooks on a terminal; pre-commit + commit-msg otherwise
commitsmith hook install --pre-push   # also gate pushes (calls your model)
commitsmith hook status
commitsmith hook uninstall            # removes only hooks commitsmith wrote
```

- **pre-commit** runs `--scan` (blocks likely secrets, and a changelog staged together with other
  files), **commit-msg** runs
  `--lint-message` (`[emoji ]type(scope): subject`, known type, ≤ 72 chars; merge,
  revert and fixup messages are exempt) — both offline and fast, with no config or
  keychain lookup.
- **pre-push** runs `--check --from @{u}`: the push fails if a commit hides an
  unflagged breaking change.
- Hooks do nothing if `commitsmith` isn't on your `PATH`. A hook you wrote yourself
  is never overwritten unless you pass `--force` (it is then backed up as
  `<hook>.commitsmith-backup` and restored on uninstall). Bypass once with
  `--no-verify`. They respect `core.hooksPath`.

### `--pr` (pull requests)

`commitsmith --pr` writes a pull request title and description for the current
branch from its commits and diff against the base branch, then — only when you
ask — pushes the branch and opens the PR through the [GitHub CLI](https://cli.github.com)
(`gh`, logged in via `gh auth login`).

```bash
commitsmith --pr                     # preview the title + description (nothing pushed or created)
commitsmith --pr --create            # push the branch if needed and open the PR (-y does the same)
commitsmith --pr --create --draft    # open it as a draft
commitsmith --pr --base develop      # compare against / target another base (default: origin's default branch)
```

- The description has **Summary**, **Breaking changes** and **Test plan** (unchecked
  boxes) sections. Breaking changes are lifted from the commits'
  `BREAKING CHANGE:` footers, not guessed again, and the title gets a leading 💥.
- In a terminal you get a menu: create, create as draft, edit the title, edit the
  description in `$EDITOR`, regenerate (optionally with an instruction), copy, or
  cancel. Without a terminal, `--pr` only previews unless you pass `--create`.
- It never force-pushes and refuses to run on the base branch or a branch with no
  commits ahead.
- If a PR is **already open** for the branch (checked before anything is
  generated), it is updated instead of duplicated: the menu offers "Update pull
  request #N", `--create`/`-y` update it directly, new commits are pushed first,
  and its title and description are replaced (draft state is kept).
- Preview goes to stdout, status to stderr; `--create` prints the PR URL.

**Open it as a bot (`--as-bot`).** By default `gh` acts as your own login. With
`--as-bot` (or `COMMITSMITH_PR_AS_BOT=1` / `"prAsBot": true` in config) the PR
is created and updated as a bot identity instead — handy when branch protection
needs a reviewer other than the author. The branch push still uses your own git
credentials.

**Guided setup (recommended): `commitsmith init github`.** It prints the steps
to create the GitHub App (permissions: Pull requests read/write, Contents
read-only; webhook off), install it on your repo and generate its private key
(`.pem` file), then asks for the App ID and the key file (drag it into the
terminal). It checks the pair against GitHub — including that the App is
installed on the current repo — and saves the settings the way `init` does for
AI providers:

- `githubAppKeyPath` always goes in your **global** config (it's machine-specific),
  and you can have the key file copied into commitsmith's config folder
  (`github-app.pem`, owner-only permissions where the OS supports it) instead of
  leaving it where it downloaded.
- `githubAppId`, optional `githubAppInstallationId` and `prAsBot` go in your global
  config, or in the project's `.commitsmithrc.json` (no secrets or paths, safe to
  commit). Existing keys in those files are kept, not overwritten.
- The private key's contents are never written into any config file.

The key path is found even when a project config exists: bot settings fall back
to the global config file. Or skip the wizard and provide one of:

| Credentials                                                                               | Variables                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A bot account's token (e.g. a fine-grained PAT with **Pull requests: write** on the repo) | `COMMITSMITH_GH_TOKEN`                                                                                                                                       |
| A GitHub App installed on the repo (needs **Pull requests: write**, **Contents: read**)   | `COMMITSMITH_GH_APP_ID` (App ID or client ID), `COMMITSMITH_GH_APP_KEY_PATH` (path to the `.pem` private key); optional `COMMITSMITH_GH_APP_INSTALLATION_ID` |

For an App, `commitsmith` signs a short-lived JWT with the key and exchanges it
for an installation token (valid about an hour) each run; the installation is
looked up from the `origin` remote unless you give its ID. The token is kept in
memory only and handed to `gh` through its environment — never written to disk,
printed, or put on a command line. Store the `.pem` somewhere private (generate
one under the App's settings; GitHub never shows an existing key again). The
App ID, key path and installation ID can also go in your config as
`githubAppId`, `githubAppKeyPath`, `githubAppInstallationId`; a token must stay in
the environment.

### `--breaking` (dry run)

`commitsmith --breaking` answers "does this change break anything?" **before**
you commit. It sends the staged changes (or, if nothing is staged, the
unstaged working-tree changes) to the model with a prompt focused only on
breaking changes — removed or renamed CLI flags, env vars, config keys,
exported functions, routes, schemas, or changed defaults — and prints each
finding with its impact plus a ready-to-paste `BREAKING CHANGE:` footer. It
never writes a commit message or touches the index or history.

```bash
commitsmith --breaking                  # staged (else unstaged) changes
commitsmith --breaking --from 1.0.0     # everything since a tag, compared against HEAD
commitsmith --breaking --from 1.0.0 --branch main
```

The same review runs automatically when commit messages are generated: if the
message wasn't already flagged, a second, focused breaking-change pass looks at
the diff (per group in `--group`/`--split`), and a hit gets the 💥 header plus
the `BREAKING CHANGE:` footer. That costs one extra model call per message;
`--no-breaking-detection` (or `breakingDetection: false`) turns both off.

#### Choosing which files are analyzed

Run `commitsmith init breaking` for a guided setup: it scans the repository,
lists the code/contract file types and the test/docs/build folders it finds,
lets you pick what to analyze and skip, and saves `breakingInclude` /
`breakingExclude` to the project's `.commitsmithrc.json` (or your global config).
Or set them by hand:

By default every changed file is analyzed except `.github/**` (workflows can't
break API consumers) and non-code files: docs (`.md .mdx .txt .rst .adoc`),
images/fonts/media (`.png .jpg .jpeg .gif .webp .ico .svg .pdf .woff .woff2 .ttf .mp4`),
and lockfiles, source maps, snapshots and logs (`.lock`, `pnpm-lock.yaml`,
`package-lock.json`, `.map`, `.snap`, `.log`). Narrow it with an include list (extensions or globs)
and/or an exclude list; include runs first, then exclude:

```bash
commitsmith --breaking --breaking-include .mjs,.ts --breaking-exclude "**/*.test.*"
```

```json
{ "breakingInclude": [".mjs", ".ts", "src/**"], "breakingExclude": [".github/**", "test/**", "*.md"] }
```

Patterns: `.ext` = extension, `*.md` = file name anywhere, `docs/` = folder,
`**` crosses folders. Flags (repeatable or comma-separated) override
`COMMITSMITH_BREAKING_INCLUDE` / `COMMITSMITH_BREAKING_EXCLUDE`, which override
the config keys. **Setting `breakingExclude` replaces the whole default list**
— repeat the entries you want to keep (the list is `DEFAULT_BREAKING_EXCLUDE` in `src/exclude.mjs`). Applies to `--breaking`, the pass on generated
messages and `--check`; not to `--review`.

Exit code: `1` when breaking changes are found, `2` if part of the answer
couldn't be parsed (so a gate never passes silently), `0` otherwise — handy as
a pre-release or CI gate. Lockfiles, tests and `.github/` are ignored for
ranges. Large diffs are analyzed per file (first 30 files).

---

## Interactive mode

When stdin and stdout are a real terminal, `commitsmith` offers prompts; it never
prompts when piped, when `CI` is set, or with `--no-interactive` (`--interactive`
overrides `CI` on a TTY). Without a terminal, "commit with confirmation" declines
and tells you to pass `-y`.

- **Commit review menu** (every mode, when committing without `-y`): commit, edit
  in `$EDITOR`, change the type / breaking flag, regenerate, regenerate with an
  instruction, or skip.
- **`--split-hunks`:** tick which hunks to commit (the rest stay unstaged), then
  one commit per hunk, one for all, or a custom grouping.
- **`--group` / `--split`:** review the model's groups — move a file to another or a
  new group, or merge two groups; changed groups get fresh messages.
- **Bare `commitsmith`:** the mode and commit-behavior prompts default to what you
  picked last time (stored in `state.json` in the global config directory).
- **`--release-notes`:** see [Release notes](#release-notes).
- **Branches, ranges and choices.** Where a flag would otherwise set it, these commands ask (never
  with `-y`, `--stdout` or `--json`; the flag skips the question; without a terminal the old default
  applies):
  - the branch: `--changelog` (`main` preselected), `--bump`, `--release-tags`, and the base of `--pr`
  - where a range starts (the default, a recent tag, or a typed ref): `--bump`, `--lint-commits`.
    The list holds every version tag, since releases are tagged on `main`
  - `--release`: the version, and whether to push and create the GitHub Release
  - `--release-tags`: which tags to publish; `--standup`: the period; `hook install`: which hooks
  - `--bump --apply`/`--tag` always act on your checkout, so they do not ask for a branch.
    `--review`, `--breaking` and `--check` do not ask: their no-flag default is a real mode.

---

## Release notes

`commitsmith --release-notes` finds the most recent git tag reachable from the
target (HEAD, or `--branch`), then asks the model for short **user-facing**
release-note bullets — plain language, no file paths or function names — that
you can paste into the Play Store / App Store consoles. It is read-only: no
staging, commits, or history changes.

- **Input:** the release's commit subjects/bodies (primary) plus the diff with
  lockfiles, tests and `.github/` filtered out (supplementary, truncated to
  `COMMITSMITH_MAX_DIFF`). The diff is a merge-base (three-dot) diff, so only what
  the target added is summarized.
- `--from <ref>` overrides the base ref (e.g. `--from v1.0.0`, or when the repo
  has no tags). If the target sits exactly on a tag, the previous tag is used.
- `--branch <ref>` changes the target from HEAD to that branch; the default base
  tag is the one reachable from it. Combine both: `--from v1.0.0 --branch main`.
  `--from=<ref>` syntax works too.
- `--max-chars <n>` drops the least notable trailing bullets until the output
  fits (Play Store limit: 500). `--copy` also copies the bullets to the clipboard.
- `COMMITSMITH_RELEASE_NOTES_CONTEXT` / config key `releaseNotesContext` describes
  the product (e.g. `"a mobile banking app"`) so the notes use the right voice.
- Refs are validated before any network call. Only the bullets go to stdout;
  the header and progress go to stderr, so `> notes.txt` captures just the notes.
- `--store play|app-store|github` is a preset for `--max-chars` (500 / 4000 / none).
  `--lang fr,sw` also translates the approved bullets (output is grouped as
  `[en]`, `[fr]`, …). `--output <file>` saves the result.
- **In a terminal** (no `--no-interactive`), it walks you through: pick the range
  (recent tags/branches) → pick the destination preset → review the bullets
  (untick, edit, regenerate, shorter, more detailed, or with your own
  instruction) → extra languages → print / copy / save. Store, languages and
  mode choices are remembered in `state.json` next to your global config.
- If there is nothing between the refs, it reports that and exits with an error.

```bash
commitsmith --release-notes --from v1.2.3 --branch main --max-chars 500 --copy
```

---

## Configuration

Environment variables take precedence over a config file, which takes
precedence over built-in defaults.

### `commitsmith init`

The fastest way to set up a project: an interactive wizard that asks for a
provider, host, and (for cloud providers) an API key, then **fetches that
provider's actual available models live** and lets you pick one from a list
instead of guessing a name — falling back to free-text entry if the fetch
fails (e.g. Ollama isn't running, or the key is wrong). Also asks for a
breaking-change preference, optional fallback models, and **where to save**:

- **This project only** (`./.commitsmithrc.json`) — never stores an API key;
  meant to be committed and shared with your team.
- **Your user profile (global)** — writes to the OS-standard per-user config
  directory (see [Config file](#config-file)), used as a fallback by any
  project that has no config of its own. Here you can optionally also store
  the API key itself, since this file is private to you — asked explicitly,
  off by default.

```bash
commitsmith init
```

Safe to run before Ollama is reachable, outside a git repo, and right after
installing. It asks where to save first, then offers what is already configured there as the
default for every question (provider, host, model, breaking detection, fallback models, and a
saved API key it can reuse). Re-running it updates only those provider settings and keeps every
other key (commit rules, GitHub App, breaking filters, ...); it asks before touching an existing
file and never replaces one that is not valid JSON.

| Variable                              | Default                          | Description                                                                                                                                          |
| ------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMMITSMITH_PROVIDER`                | `ollama`                         | `ollama` \| `ollama-cloud` \| `openai` \| `anthropic` \| `groq` \| `openrouter` \| `gemini` \| `mistral` \| `deepseek` — see [Providers](#providers) |
| `COMMITSMITH_API_KEY`                 | _(none)_                         | required for every provider except local `ollama`                                                                                                    |
| `COMMITSMITH_MODEL`                   | provider-dependent               | model to use (see [Providers](#providers) for each provider's default)                                                                               |
| `COMMITSMITH_HOST`                    | provider's standard API base URL | override to point `openai` at a compatible endpoint, or any provider at a proxy                                                                      |
| `COMMITSMITH_MAX_DIFF`                | `6000`                           | Max characters of diff sent per request (larger diffs are truncated)                                                                                 |
| `COMMITSMITH_TIMEOUT_MS`              | `60000`                          | Per-request inactivity timeout, in milliseconds (resets on every streamed chunk)                                                                     |
| `COMMITSMITH_GROUP_MAX_DIFF_PER_FILE` | `1200`                           | Max characters of _each file's_ diff sent during `--split`/`--group` relatedness detection (all staged files are sent together in one request)       |
| `COMMITSMITH_RELEASE_NOTES_CONTEXT`   | _(none)_                         | short product description injected into the `--release-notes` prompt (config key `releaseNotesContext`)                                              |
| `COMMITSMITH_FALLBACK_MODELS`         | _(none)_                         | comma-separated models to try, in order, on the same provider, if the primary model fails or times out                                               |

### Config file

Looked up via [cosmiconfig](https://github.com/cosmiconfig/cosmiconfig) under
the name `commitsmith`, with `searchStrategy: 'global'` — meaning it checks, in order:

1. `.commitsmithrc`, `.commitsmithrc.json`, `.commitsmithrc.yaml`, `.commitsmithrc.js`,
   `commitsmith.config.js`, or an `"commitsmith"` key in `package.json`, in the
   current directory and every parent directory up to your home directory
   (a **project config** — the first one found wins)
2. If none of those exist, the OS-standard per-user config directory as a
   **global fallback** — `%APPDATA%\commitsmith\Config` on Windows,
   `~/Library/Preferences/commitsmith` on macOS, `~/.config/commitsmith` on Linux
   (checking `config.json`, `config.yaml`, `config.js`, etc. there)

`commitsmith init` can write to either location — run it and pick "This project
only" or "Your user profile (global)".

```json
{
  "commitsmith": {
    "provider": "ollama",
    "model": "qwen2.5-coder:7b",
    "maxDiff": 6000,
    "timeoutMs": 60000,
    "groupMaxDiffPerFile": 1200,
    "fallbackModels": ["qwen2.5-coder:1.5b"],
    "breakingDetection": true,
    "breakingInclude": [],
    "breakingExclude": [".github/**"],
    "styleExamples": 8,
    "inferScope": true,
    "diffWarnings": true
  }
}
```

(The `"commitsmith"` wrapper key is only for `package.json`; a standalone
`.commitsmithrc.json` or the global `config.json` holds those fields directly,
with no wrapper — that's what `commitsmith init` writes.)

Keys mirror the env vars above (camelCase, without the `COMMITSMITH_` prefix).

**Secrets**: a **project** config should never contain an `apiKey` — it's
meant to be shared/committed, and `commitsmith init` never offers to put one
there. For the **global** config, `init` offers three ways to handle a
cloud provider's API key, in order of preference:

1. **OS keychain (recommended)** — Windows Credential Manager, macOS
   Keychain, or Linux Secret Service, via [`@napi-rs/keyring`](https://github.com/napi-rs/node-rs).
   Nothing is written to any file; `commitsmith` looks it up by provider name
   at startup. Falls back to plain text automatically if the OS has no
   reachable keychain backend (e.g. headless Linux/CI without a Secret
   Service daemon running).
2. **Plain text in the global config file** — simplest, but readable by
   anything with file access. The file is restricted to owner-only
   read/write where the OS supports it (not meaningfully enforced on
   Windows, so keep it private yourself there).
3. **Don't save it** — set `COMMITSMITH_API_KEY` yourself instead.

Resolution order at runtime is env var → config file's plaintext `apiKey` →
OS keychain. `COMMITSMITH_API_KEY` always wins when set, regardless of what's
stored elsewhere.

Set env vars persistently on Windows (per-user):

```powershell
[System.Environment]::SetEnvironmentVariable('COMMITSMITH_MODEL', 'qwen2.5-coder:7b', 'User')
```

(requires a fresh terminal to take effect)

---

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
  [Which mode should I use?](#which-mode-should-i-use)).
- **A `--check` mode** to audit commits made by hand against the same
  breaking-change/type classification, usable as a CI or hook gate.
- **`--release-notes`** to turn a tag-to-branch diff into user-facing release
  notes for app store listings, not just commit messages.
- **No prompt-module or config-loading machinery** to configure — `commitsmith`
  owns the full prompt → response → format pipeline directly.

---

## Why not TypeScript?

Deliberately plain JavaScript. Adding TypeScript would mean a build step
(`tsc`) and shipping compiled output instead of the source files directly —
more moving parts than it's worth. If the model-response parsing ever needs
stronger type-checking, JSDoc annotations (checkable via `tsc --checkJS`, no
build step) are the planned next step rather than a full TS rewrite.

---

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

---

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

The CI commands, exit codes and ready-made workflows are documented in [docs/ci.md](docs/ci.md).

A manual alternative is `pnpm version patch` (or `minor`/`major`) followed by
`git push --follow-tags`, but the automated path above is the normal one.

> First-ever publish only: npm's Trusted Publisher config must point at an
> _existing_ package, so the very first release has to be published
> manually with a token before Trusted Publishing can be configured on
> npmjs.com for this package.

---

## Branch and tag protection (`commitsmith rulesets`)

A global install (`npm i -g @masgeek/commitsmith`) includes `commitsmith rulesets`, which generates GitHub rulesets from the check names a repo actually reports, so it works for any language or workflow naming. It uses only the official GitHub API, works from any directory when you name the repo, and **acts as your GitHub App bot by default** (the one `commitsmith init github` sets up): each installation has its own rate limit, separate from your personal one. With no App configured it falls back to your `gh` login (`--as-user` forces that, `--as-bot` requires the bot).

```bash
commitsmith rulesets auth           # check the App (installations, permissions) and gh login; offers to fix them
commitsmith rulesets [owner/repo]   # interactive, one repo (default: current repo)
commitsmith rulesets sync           # cache your admin repos, branches and check names
commitsmith rulesets bulk           # pick repos + a profile, review the plan, apply
commitsmith rulesets ui             # local web UI on 127.0.0.1:4817
commitsmith rulesets profile --checks "check (22),check (24)"   # saves it; the name (check-22+check-24) is generated
commitsmith rulesets workflows [owner/repo]     # evaluate the repo and suggest missing workflows (--write <dir> saves them)
commitsmith rulesets list [owner/repo]          # every ruleset on a repo, including ones not created by this tool
commitsmith rulesets delete [owner/repo]        # remove protect-develop/main/tags (dry run until --apply)
```

- The App needs repository permissions Administration: write, Checks: read and Metadata: read (Commit statuses: read is optional) and must be installed on each owner you manage. `rulesets auth` shows the installations, flags missing permissions, links to the install and permissions pages, and offers to run `commitsmith init github` or `gh auth login` when something is not set up. Tokens stay in memory and reach `gh` only through `GH_TOKEN` in the child environment. `COMMITSMITH_GH_TOKEN` (a bot account token) also works.
- `--ai` (and the UI's "Suggest with AI" button) asks your configured model which checks are worth requiring. It reads the repo's workflow files and the check names GitHub reported, and prefers deterministic build/test/lint checks that run on pull requests over release, deploy, post-merge or review-bot jobs. It can only choose names GitHub actually reported, so it cannot require a check that never runs. It also lists the tag or release workflows and says whether tags need protection (status checks cannot be required on tags; the bot bypass keeps release automation working). Suggestions are the picker defaults, and with `--yes` they are applied as is. Workflow files and check names are sent to your model provider, through the secret guard; use a local Ollama to keep them on your machine. Reading workflow files needs the App's Contents: read permission; without it the model works from check names alone.
- Produces `protect-develop`, `protect-main` (no deletion or force push; PR required with 1 approval, resolved
  conversations and merge commits only; chosen status checks, up to date) and `protect-tags` (tags immutable).
  Bypass: the bot app (`--bot-app-id`, default 1328520) always, repo Admins on pull requests only
  (`--no-admin-bypass` removes that).
- Checks come from recent check runs on each branch. Pick none and the status-check rule is dropped; a check
  that never runs is never required. Branches that do not exist are skipped.
- `sync` uses only the official GitHub API through `gh`: one GraphQL query lists your repos and another fetches 20 repos at a time (branches plus check names), so 300 repos cost roughly 20 requests against the separate GraphQL quota instead of thousands of REST calls. It stops cleanly and prints the reset time if a limit is hit. `--max-age <minutes>` skips recently synced repos, `--force` overrides, `--concurrency` sets parallel batches (default 3). The UI sync skips repos fresher than 10 minutes.
- `sync --repos active` (default) caches only non-archived repos and drops archived ones from the cache;
  `--repos all` includes archived repos. The UI has the same Active/All selector next to Sync, plus a Show: active/all/archived view filter (the CLI equivalent is `bulk --repos active|all|archived`).
- `sync --since 6m` (also `30d`, `2w`, `1y` or a date like `2026-06-01`) keeps only repos with a push in that window (GitHub's last-push time, any branch, so PR-only or issue-only activity does not count). Cached repos that fall outside it are dropped. The UI has a matching "Pushed in …" selector.
- `sync` caches **public repos only** by default, because rulesets on private repositories need a paid GitHub plan (Pro, Team or Enterprise; organizations depend on the organization's plan). `--visibility all` or `private` changes that, and the UI has a Public/Private selector. A public-only sync also drops private repos from the cache.
- Filter repos with `sync --exclude "org/*,repo" --include "me/*" --skip-forks`, or save permanent exclusions
  with `exclude add "org/*"` (`exclude rm`, `exclude` to list). Patterns are globs over `owner/name`; a bare
  name matches any owner. Excluded repos are dropped from the cache. The UI has the same exclusion list, and
  each repo links to its GitHub page and rulesets page. Opening a repo pre-ticks the checks that are already applied (from the local database at once, then verified against GitHub), `View rulesets` opens a dialog with every ruleset on the repo (applies-to refs, each rule in plain language, bypass actors, raw JSON), and each plan row has a `Details` button that shows what Apply would set. The CLI shows the currently applied checks as the picker default, and `--yes` without `--checks` keeps them.
- **Profile names are automatic.** `profile --checks "a,b"` and the UI's "Save as profile" derive the name from the checks (`check (22)` + `check (24)` becomes `check-22+check-24`; long lists are shortened with a count and short hash). Saving the same checks again reuses the existing profile, a name taken by different checks gets `-2`, and `--name` (or typing a name in the UI) still overrides it.
- **Workflow suggestions.** `rulesets workflows [owner/repo]` (and the UI's `Suggest workflows` button) reads the repo's root files, `.github` and existing workflows, detects the stack (Node with its package manager and scripts, Python, Go, Rust, Maven/Gradle, PHP, Ruby, .NET) and lists what is missing: CI for that stack, CodeQL, a commit-message check, automatic releases from conventional commits, a Docker build check for repos with a Dockerfile, and dependabot. A suggestion is skipped when a workflow already covers it, and each one names the status checks it would add, so after it has run you can require them with the rulesets. The analysis is offline and deterministic. `--branches a,b` (or the branch ticks in the UI) chooses which branches the workflows run on; the default is the default branch plus develop and main when they exist, and releases always come from one branch. Nothing is written to GitHub until you ask: `--apply` opens a pull request adding the selected workflows (`--only ci-node,codeql` limits which, `--yes` skips the prompts), created through the contents and pull request APIs on a new `chore/add-workflows` branch and never touching an existing file. `--write <dir>` saves the templates locally instead (existing files are kept unless `--force`). The interactive run points you here when a branch reports no checks. Review the templates before merging.
- **AI evaluation.** `rulesets workflows --ai` (and the UI's `Evaluate with AI` button) lets your configured model judge the codebase: it receives the repo's file list (shallow-first, vendored folders skipped), a few manifests (`package.json`, `pyproject.toml`, `go.mod`, `Dockerfile`, ...), the existing workflows and the offline suggestions, then adds workflows the code needs and drops offline suggestions that do not fit. Repo content is treated as untrusted data and every workflow the model writes is validated before it is offered: a safe file name that does not exist yet, a top-level read-only `permissions` block, no `pull_request_target`, no `secrets.*`, no `curl | sh`, and only pinned actions from a short allowlist of official owners (`actions`, `github`, `docker`, ...). Rejected ones are listed with the reason. AI workflows are marked `[AI]`, and a pull request that includes one says so. The file list, manifests and workflows are sent to your model provider (through the secret guard); use a local Ollama to keep them on your machine.
- **Branches are tracked during sync.** The same batched GraphQL query that reads check names also lists each repo's branches (up to 100), so `bulk` shows them (`develop,main +3 other`) and the UI offers them without extra work; opening a repo in the UI refreshes its list from GitHub. Check names are still cached only for develop and main.
- **Branch selection.** Rulesets are not limited to develop and main: `--branches` (or the picker in the UI, which lists every branch) protects any branch, creating `protect-<branch>`. With no choice the default is develop and main, or the repo's default branch when neither exists. Checks for branches other than develop and main are read live from GitHub, because `sync` only caches those two. Every `protect-*` ruleset counts as this tool's own, so `delete` without `--name` removes them all.
- **The bot is preferred.** `rulesets` acts as your GitHub App bot whenever one is configured, including for the workflow pull request, so the PR can trigger workflows (pull requests made with the default `GITHUB_TOKEN` do not). The bot needs Contents, Pull requests and Workflows write access for that (`rulesets auth` lists what is missing); otherwise it falls back to your gh login, or use `--as-user`. The main CLI does the same: `--pr --create`, `--release --github` and `--release-tags` now use the bot automatically when credentials are configured (an App id and key, or `COMMITSMITH_GH_TOKEN`); set `prAsBot: false` or `COMMITSMITH_PR_AS_BOT=0` to opt out.
- **Existing rulesets are loaded too.** Whenever a repo is opened in the UI, or read by the interactive, `bulk` or `list` commands, every ruleset on it is loaded from GitHub and cached, not only `protect-*`. The others are marked as not managed by this tool: the UI shows a `+N other` chip and lists them, the CLI prints them, and they are never changed (only reported as overlaps, or deleted if you name them).
- **Deleting rulesets:** `rulesets delete [owner/repo]` removes `protect-develop`, `protect-main` and `protect-tags` from a repo (default: the current one). `--name a,b` deletes rulesets with those names instead, which may be any ruleset on the repo; `--all-repos` covers every cached repo that has our rulesets. It lists what would be deleted and stops there until `--apply`, then asks once for confirmation (`--yes` skips it). Other rulesets are never touched unless you name them. In the UI, `Delete rulesets…` on a repo lists its rulesets (ours pre-ticked, others unticked and marked), asks for a second confirmation, and the server re-checks that each id still exists on that repo. Deletion cannot be undone; the local database is refreshed from GitHub afterwards.
- Everything is a dry run until `--apply`. The plan shows POST/PUT/NOOP per ruleset; differently named rulesets
  covering the same refs are reported and left alone (the UI can replace one on request).
- The cache is a SQLite file at `rulesets.db` in the commitsmith config directory (the same place as `state.json`) (`--db` or `RULESETS_DB` to
  change). The UI binds to localhost only and requires a per-run token.
- JSON is written to `.github/rulesets/` (`--out`) so it can also be imported through the GitHub UI.

See `commitsmith help rulesets` for every option.

---

## Troubleshooting

**"Cannot reach Ollama at http://localhost:11434"**
Ollama isn't running. Start it with `ollama serve`, or set `COMMITSMITH_HOST`
if it's running elsewhere, or `COMMITSMITH_PROVIDER=openai`/`anthropic`/`ollama-cloud`
to use a cloud provider instead.

**"COMMITSMITH_API_KEY ... is required for provider ..."**
Set `COMMITSMITH_API_KEY` for any provider other than local `ollama` (OpenAI,
Anthropic, and Ollama Cloud all require one).

**401 Unauthorized despite having configured a key via `commitsmith init`**
Check whether `COMMITSMITH_API_KEY` is already set in your shell — the env var
always takes precedence over a key stored in the OS keychain or a config
file, so a stale/leftover value there silently overrides anything you just
configured. `echo $COMMITSMITH_API_KEY` (bash/zsh) or `echo $env:COMMITSMITH_API_KEY`
(PowerShell) to check, and unset it if it's not what you meant to use.

**Message still splits into multiple commits for one file**
Use `--split-hunks` instead of the default mode — it separates by logical
diff hunk rather than relying on the model to compress everything into one
message.

**Request timed out**
Increase `COMMITSMITH_TIMEOUT_MS`, reduce `COMMITSMITH_MAX_DIFF`, switch to a
smaller/faster model via `COMMITSMITH_MODEL`, or set `COMMITSMITH_FALLBACK_MODELS`
to retry with a backup model automatically.

**`git commit failed`**
Usually a pre-commit hook or lint-staged failure unrelated to `commitsmith` —
check the git output printed above the error; it's passed through via
`stdio: 'inherit'`.

**"No release-notes base ref found"**
The working repo has no git tags yet. Give `--release-notes` an explicit base,
e.g. `--from v1.0.0` or `--from HEAD~10`.

**"No changes between ... and ..."**
The two refs have no commits or diff between them (pick an older `--from` base
or a different `--branch`).

**"--from: ... is not a valid ref"**
The ref doesn't exist in this repo (typo, or the tag wasn't fetched: `git fetch --tags`).

---

## License

MIT — see [`LICENSE`](./LICENSE).
