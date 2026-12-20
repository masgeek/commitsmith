# Pull requests and stand-ups

`--pr` and `--standup`. Back to the [README](../README.md).

## `--standup`

```bash
commitsmith --standup                              # since the last working day
commitsmith --standup --since "1 week ago" --all-branches --copy
commitsmith --standup --author all                 # the whole team
```

A short **Done / In progress** update in plain language from your commits (Monday looks
back to Friday) plus the files you have uncommitted. `--since` takes anything git
understands (`yesterday`, `3 days ago`, `2026-01-15`). The update goes to stdout, the
header to stderr.

## `--pr` (pull requests)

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
- **Pull request template.** If the repo has one, the description is that template
  filled in (headings kept, checklists ticked only when the diff supports it)
  instead of the built-in layout; breaking changes are still added as their own
  section and a ticket adds its `Refs:` line. It looks for `pull_request_template.md`
  (or `.txt`, any case) in `.github/`, the repo root, then `docs/`, in the
  checkout first and then on the base branch; a `PULL_REQUEST_TEMPLATE/` folder
  is used (first file by name) when there is no single file.
- **Linked issues.** Issue numbers are picked up from the commits and the branch
  name: `fixes #12` / `closes #12` / `resolves #12` in a commit becomes
  `Closes #12` (the only form that closes an issue on merge); a number in the
  branch name (`feature/12-…`, `issue-12`, `gh-12`) or a plain `#12` in a commit
  becomes `Refs #12`. A trailing `(#60)` on a subject is treated as a PR number
  and ignored. With a template, `--pr` looks for an issue section (a heading
  like "Related issues", or a line like `Closes #`) and tells you whether it
  found one; the lines go there when it does, otherwise at the end of the
  description. Pass `--no-link-issues` to skip all of this.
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
