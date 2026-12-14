# Generating commits

Message format, split / group / hunk modes, dry runs and interactive prompts. Back to the [README](../README.md).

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

## Smarter prompts and size warnings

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
- **`--release-notes`:** see [Release notes](releases.md#release-notes).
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
