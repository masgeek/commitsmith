# Checking, reviewing and fixing commits

`--check`, commit rules, `--review`, `--breaking`, the secret guard, hooks, `--amend`, `--fixup` and `--reword`. Back to the [README](../README.md).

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
lets you pick what to analyze and skip, asks what the project's public interface is
(suggesting a `breakingContext` from `package.json`), and saves `breakingInclude` /
`breakingExclude` / `breakingContext` to the project's `.commitsmithrc.json` (or your global config).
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

### Cutting false alarms

Small models tend to call refactors "breaking". Two things keep that in check:

- **`breakingContext`** (or `COMMITSMITH_BREAKING_CONTEXT`; `commitsmith init breaking` asks for it): one or two sentences saying what is
  public in this project. Everything else is treated as internal and never breaking. For a CLI:
  `{ "breakingContext": "A CLI: only flags, config keys, env vars and output formats are public; exports under src/ are internal." }`
- **Evidence check:** the review must quote a line the diff removed or changed for each finding. A
  finding that quotes nothing real is dropped, and a review with no surviving finding is not
  breaking. (Applies to `--breaking` and the pass on generated messages.)

A stronger model helps too; the checks above work with any model.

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
