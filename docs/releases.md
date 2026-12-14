# Versions, changelog and releases

`--bump`, `--changelog`, `--release`, `--release-tags`, release notes and the CI lint action. Back to the [README](../README.md).

## Version bump (`--bump`) and changelog (`--changelog`)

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

## One-command release (`--release`)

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

## Releases from tags (`--release-tags`)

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

## CI: `--lint-commits` and the GitHub Action

> **Full guide:** [CI guide](ci.md) — every CI command with its exit codes, PR-check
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

### Release action (`masgeek/commitsmith/release`)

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
(This repository itself releases through the tag action — see [Release process](development.md#release-process).)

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
