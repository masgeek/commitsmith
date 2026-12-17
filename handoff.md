# handoff.md — commitsmith: changelog/release tooling, pickers, providers, rulesets, README split (all merged to develop)

_Updated: 2026-12-16 11:45 · Session 1 · Status: IN PROGRESS · Branch/commit: develop @ 4398aad (clean, in sync with origin/develop)_
_History: keep 10 snapshots · committed_

## 01 THE GOAL

- `@masgeek/commitsmith` (D:\dev\js\oco-lite, GitHub `masgeek/commitsmith`) is an ESM Node CLI that writes conventional/gitmoji commits, PRs, changelogs and releases with a model (Ollama default). This session extended it in a long series of user-directed features and fixes, all now merged into `develop` via PRs #38–#57.
- Done criteria for any change: `pnpm test` green (170 tests), `pnpm format:check` clean, docs/help updated, committed on a branch, PR into `develop`.
- Locked constraints (from AGENTS.md + user): only `main` is a release branch; a changelog is always its own commit; `--changelog` builds against `main`; bot preferred for PR/release work; no scraping (official APIs, GraphQL batching for rulesets); never work in a Claude worktree; no `Co-Authored-By` trailer in commits and no "Generated with Claude Code" in PR bodies (user's global CLAUDE.md beats the harness attribution reminder).

## 02 CURRENT STATE

- Works (verified 2026-12-16): `pnpm test` → 170 pass / 0 fail; `pnpm format:check` clean; `develop` clean and equal to `origin/develop` (HEAD 4398aad = merge of PR #57, the README split). Latest GitHub release `4.3.0` (Latest, not pre-release), `Publish to npm` workflow for 4.3.0 = success. Tags 4.2.1 (09:15) and 4.3.0 (09:47) on 2026-12-14 appeared seconds after CI succeeded on `main` (#54, #56): evidence the `ci-check.yml` → `bump-version.yml` (`workflow_call`) release path works.
- Open PRs: #58 `renovate/napi-rs-keyring-2.x-lockfile` (CI **failing**, not investigated), #59 `renovate/devops-infra-action-pull-request-1.x` (CI green).
- NOT verified end to end (only unit tests / non-interactive smoke runs): all interactive prompts (`src/pickers.mjs`, `init`, `--release`), `rulesets delete --apply`, `rulesets workflows --apply` (real PR), the rulesets web UI clicked through, AI paths with a strong model (only `qwen2.5-coder:7b` tried), any request to Groq/OpenRouter/Gemini/Mistral/DeepSeek (no keys), the README's absolute `blob/main/docs/...` links (work only once on `main`; 4398aad reached `develop`, check main).
- Whether `npm stage publish` for 4.2.x/4.3.0 was approved (`npm stage approve`, human, 2FA) — UNVERIFIED; the workflow only stages.

## 03 FILES INVOLVED

### Source (new this session)

- src/pickers.mjs — `canPrompt`, `chooseBranch`, `chooseFromRef` (lists ALL version tags: `listVersionTags(target,{merged:false})`), `chooseReleaseVersion`, `releaseVersionOptions`, `chooseStandupWindow`, `chooseHooks`, `chooseMany`, `dedupeBranches`, `defaultReleaseBranch` — new
- src/changelog-guard.mjs — `isChangelogFile` (CHANGELOG + .md/.markdown/.mdx/.txt/.rst/.adoc; NOT src/changelog.mjs), `partitionChangelog`, `changelogMixProblem` — new
- src/changelog-ai.mjs — `buildChangelogAiPrompt`, `parseChangelogAi`, `aiImproveEntries` (AI_MAX_COMMITS=150) — new
- src/exclude.mjs, src/exclude-detect.mjs — breaking-change file filters; `init breaking` detection — new
- src/rulesets/{workflows.mjs, workflows-ai.mjs} — suggest/apply workflows (offline + AI), `createFilesPr` in lib.mjs — new

### Source (modified)

- src/conventional.mjs — `isChangelogBookkeeping`, `combineSimilar`, `similarDescriptions`, `relatedDescriptions`, `uniqueNotes`, `visibleForChangelog`; `formatChangelogSection({combine, entries})`; related commits render as sub-bullets (`entry()` with `parts`)
- src/modes/changelog.mjs — `chooseChangelogTarget`, `buildChangelogSectionsImproved`, `--combine/--ai`; async `runChangelogMode`
- src/modes/release.mjs — two commits (`chore(release): <tag>` + `docs(changelog): update changelog for <tag>`), prompts for version/push/GitHub release
- src/modes/{bump,scan,release-tags,pull-request,standup,hook,init}.mjs — pickers / preselection; init merges via `mergeConfigFile` (src/modes/init-github.mjs)
- src/git.mjs — `commitWithMessage(message, pathspec|array)` guarded; `listVersionTags(ref,{merged})`
- src/config.mjs — `OPENAI_COMPATIBLE` set (openai, groq, openrouter, gemini, mistral, deepseek), `DEFAULT_HOSTS/MODELS`; src/providers/{index,list-models}.mjs, src/provider-options.mjs
- src/cli-args.mjs, src/flag-validation.mjs, src/help.mjs (new flags `--combine`, `--ai`; prompts notes on bump/release/release-tags/pr/standup/hook/lint-commits/init)

### Tests / Config / Docs

- test/guards.test.mjs (most new tests), test/exclude.test.mjs, test/rulesets.test.mjs
- .github/workflows/{ci-check.yml (new `release` job), bump-version.yml (`workflow_call` + dispatch, `release_branches: main`, `pre_release_branches: ''`)}, .prettierrc.json, .prettierignore, .gitattributes (`* text=auto eol=lf`)
- README.md (191 lines, was 1293) + docs/{installation,providers-and-config,commits,checking-and-review,releases,git-workflow,rulesets,development,troubleshooting,ci}.md; AGENTS.md current
- Commands: `fnm exec --using=default pnpm test` / `pnpm format:check` (Git Bash on Windows; plain `npm`/`commitsmith` not on PATH in the bash tool)

## 04 WHAT CHANGED

### Session 1 — 2026-12-11…16 (everything below merged to develop)

- Breaking-change filters: `breakingInclude/Exclude` config + `--breaking-include/-exclude` flags + env; defaults exclude docs/images/lockfiles etc.; `commitsmith init breaking` wizard auto-detects extensions/folders from the repo (scan from repo root, `-z` file lists). Review fixes on PRs #38/#40/#42: Git-quoted paths (`unquoteGitPath`), rename handling (`extractPathsFromFileDiff` splits `a/P b/P` at its exact middle), all-excluded `--breaking` exits 0 without provider, `getUnstagedFiles` uses `-z`.
- Prettier added (`pnpm format`, `format:check`, `format:staged`), CI gate; `.gitattributes` for CRLF (PR #43).
- Rulesets (`src/rulesets/`, PR #46): `delete`, `list`, auto profile names (`autoProfileName`), load non-ours rulesets (`readAllRulesets`), any branch (`--branches`, UI picker, all branches cached in `sync`), workflows suggest/`--apply`/`--write`/`--ai`, bot preferred (`GITHUB_BOT.asDefault`), 6 Greptile findings fixed.
- Changelog: skip bookkeeping commits; `--combine` (same type+scope, similar or related wording → sub-bullets, each with own sha; breaking never nested); `--ai` (validated, falls back to combine); builds against `main`, asks branch on a TTY; changelog always committed separately (single/group/split/release + `--scan` hook guard).
- Providers: Groq then OpenRouter/Gemini/Mistral/DeepSeek via shared OpenAI-compatible client.
- `init`: scope asked first, existing values preselected, merges into existing config instead of overwriting, can reuse saved API key.
- Release pipeline: fixed GitHub Releases marked pre-release; release now runs from `ci-check.yml` job on `main`.
- Pickers (`src/pickers.mjs`) for bump, release, lint-commits, release-tags, pr, standup, hook install; range picker tag list fixed to show all tags.
- Docs: README split into 9 guides + installation (npm/pnpm/yarn, global/local, npx, clone) kept in README.

### Temporary hacks to clean up

- `.commitsmithrc.json` in this repo (gitignored) sets Groq host + `openai/gpt-oss-20b`, overriding defaults — not code, local only.
- Local temp patch scripts live under `$TEMP` (p*.mjs); nothing in the repo.

## 05 WHAT FAILED + WHY ⚠️ DO NOT REPEAT

- **Approach:** `release_branches: 'main'` (or 'main,develop' reasoning) with the old `workflow_run` trigger. **Result:** no tag (or releases flagged pre-release). **Why:** `workflow_run` always runs on the default branch `develop`; tag action's default `pre_release_branches` is `develop` → every GitHub Release was a pre-release; with `release_branches: main` and no pre-release branches the action says "neither a release nor a pre-release branch" and skips tagging. **Status:** DEAD END — RULED OUT (session 1). Fix = call `bump-version.yml` from `ci-check.yml` on push to `main`.
- **Approach:** `git reset --hard origin/develop` to drop a mis-placed commit. **Result:** blocked by the auto-mode classifier (destructive). **Status:** DEAD END — use a new commit/branch instead; never script around the block.
- **Approach:** one chained Bash command doing sed + prettier + tests + commit + push. **Result:** blocked once by the classifier; user had to grant that exact command. **Status:** avoid chaining commit+push; commit and push in clear separate calls.
- **Approach:** treating any `changelog.*` filename as a changelog. **Result:** `src/changelog.mjs` (code) matched. **Fix:** docs extensions only. DEAD END.
- **Approach:** `--merged=<checkout>` for the picker's tag list. **Result:** a develop checkout only showed ≤2.0.1 (tags live on main). **Fix:** list all version tags. DEAD END.
- **Approach:** AI workflow suggestions on `qwen2.5-coder:7b`. **Result:** proposed a redundant `ci.yml` without `permissions`; validation dropped it ("Nothing to suggest"). **Status:** guardrails work; model quality limited, not a code bug.
- **Approach:** offline `--combine` by near-duplicate wording only. **Result:** related tray/logging commits stayed separate. **Fix:** `relatedDescriptions` (≥2 shared words or one ≥7 chars) → sub-bullets.
- **Approach:** `node -e`/inline strings for patches containing backslashes or backticks. **Result:** escapes stripped. **Status:** use a quoted heredoc (`<<'PATCHEOF'`) writing a temp `.mjs` that does `s.replace(a, () => b)`.
- **Approach:** `git show origin/develop:path` in Git Bash. **Result:** MSYS path conversion mangled the arg. **Status:** prefix `MSYS_NO_PATHCONV=1`.
- Hypothesis disproven: "npm publish did not fire" — it fired for 4.2.0/4.3.0; the workflow only _stages_ (`npm stage publish`), a human must `npm stage approve`. A hand-pushed tag never publishes (trigger = published GitHub Release).
- Hypothesis disproven: changelog format `* scope: text (sha)` came from this tool — it comes from the older installed commitsmith (global is v1.0.0-alpha.1) or the tag action's release notes; current code writes `- **scope:** text (sha)`.

## KEY DECISIONS

- Only `main` releases; release job lives in `ci-check.yml` and calls `bump-version.yml` (`workflow_call`) — rejected: `release_branches: main,develop` (user said only main), `workflow_run` (wrong ref). (session 1)
- Changelog separate commit enforced at five layers (single mode, group/split, release, `commitWithMessage`, pre-commit `--scan`). (session 1)
- Groq etc. reuse `callOpenAiOnce` via `OPENAI_COMPATIBLE` — rejected: separate clients; Azure/Bedrock/Vertex/Cohere deferred (different auth/wire). (session 1)
- Keep the rulesets UI one-time token (answers "do we need it?": yes, UI can apply/delete with bot credentials; localhost alone does not stop other local programs/text/plain cross-origin POST). Cookie variant offered, user has NOT answered. (session 1)
- `--review/--breaking/--check` deliberately get no pickers (their no-flag default is a real mode); `--bump --apply/--tag` never ask for a branch (they mutate the checkout). (session 1)
- README links to docs are absolute `https://github.com/masgeek/commitsmith/blob/main/docs/...` (docs/ not in npm tarball). (session 1)
- `chooseFromRef` lists every version tag, not just reachable ones. (session 1)

## EVIDENCE & DATA

- `pnpm test`: 170 tests, 170 pass, 0 fail; format check clean (2026-12-16).
- README 1293 → 191 lines; 9 guides: installation 107, providers-and-config 166, commits 159, checking-and-review 210, releases 215, git-workflow 85, rulesets 52, development 117, troubleshooting 47 lines. Link checker: "all links ok".
- `--changelog --combine` on this repo's unreleased section: 53 → 46 bullet entries.
- Releases: 4.3.0 Latest (2026-12-14 09:47Z), 4.2.1 (09:15Z), 4.2.0 (08:50Z, was pre-release before user edited); earlier 4.0.0/4.1.0 flagged pre-release by the bug.
- Tag action source (masgeek/github-tag-action, branch `release`): `isPrerelease = !isReleaseBranch && !isPullRequest && isPreReleaseBranch`; non-release/non-prerelease branch → "Skipping the tag creation".

## USER FEEDBACK & PREFERENCES

- Terse, typo-heavy requests; expects action, concise answers (Concise output style was active).
- "work off a branch" — never commit on `develop`; use feature branches (later sessions of work all went through PRs).
- "commit contextually" — commit logically grouped changes; gitmoji conventional messages ≤72 chars (`--lint-commits` flagged a 75-char subject, fcd4776).
- "only main is the release branch"; "always build changelog against the main branch, or better yet ask the user interactively".
- "any new init overwrites the whole global config, this should not be the case"; "read the existing values and have them selected by default".
- "put them in bullets" (related combined commits as sub-bullets).
- "installation should be in the readme with npm or pnpm, add local and global install commands"; README "seems too large" → split.
- "prefer using bot for PR creation in workflows and any other tasks".
- Asked "do for all" when offered pickers for more commands.
- Global CLAUDE.md: no Co-Authored-By trailer, no "Generated with Claude Code" in PRs, never use Claude worktrees.

## 06 NEXT STEP

1. Investigate failing renovate PR #58 (`@napi-rs/keyring` 2.1.3 lockfile): `gh pr checks 58 --repo masgeek/commitsmith` then read the failing step log; fix or ask the user.
2. Confirm `main` contains the README split (links point at `blob/main/docs/...`): `git fetch; git log origin/main --oneline -3`. If not, the next `develop` → `main` release PR carries it.
3. Ask the user whether `npm stage approve` was done for 4.3.0 (check `npm view @masgeek/commitsmith version` via `fnm exec --using=default npm …`).
4. Ask whether to replace the rulesets UI URL token with an HttpOnly same-site cookie (unanswered).
5. Offer to update the globally installed `commitsmith` (v1.0.0-alpha.1) so the user sees current behaviour; try the pickers in a real terminal.

## RISKS & OPEN QUESTIONS

- Interactive prompts and `--apply` paths are untested outside unit tests; first real use may surface bugs.
- `package.json` version is still `1.0.0-alpha.1` (CI pins it to the tag only for publishing).
- Greptile/CodeRabbit: CodeRabbit skips (repo <10 stars); Greptile reviews PRs and may raise new threads — reply and resolve per Auto-fix protocol if enabled.
- Questions for the user: renovate #58; token→cookie; whether `--breaking`/`--review`/`--check` should get pickers after all.

## QUICK START

    # Read first: AGENTS.md, src/pickers.mjs, src/modes/changelog.mjs, .github/workflows/ci-check.yml, docs/releases.md
    # Verify: cd D:\dev\js\oco-lite; fnm exec --using=default pnpm test; fnm exec --using=default pnpm format:check
    # Next action: gh pr checks 58 --repo masgeek/commitsmith

## RESUME INSTRUCTIONS

1. Read this file fully.
2. Check the files in 03; flag any drift from this handoff.
3. Do NOT retry anything in 05 unless the user says so.
4. Read the key files, then 2–3 adjacent files not listed (configs, shared utils): this file covers what the last session focused on, not everything that matters.
5. Continue from 06, step 1, after the user's go-ahead.
