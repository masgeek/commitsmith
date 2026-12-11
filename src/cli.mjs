import {
  args,
  helpRequested,
  helpCommand,
  versionRequested,
  initMode,
  initGithubMode,
  initBreakingMode,
  useMode,
  splitHunksMode,
  groupMode,
  splitMode,
  checkMode,
  breakingMode,
  prMode,
  scanMode,
  bumpMode,
  changelogMode,
  hookMode,
  amendMode,
  reviewMode,
  doctorMode,
  releaseMode,
  releaseTagsMode,
  fixupMode,
  rewordMode,
  standupMode,
  lintCommitsMode,
  lintMessageFile,
  releaseNotesMode,
  argErrors,
  bareInvocation,
  applyFileConfigToArgs,
} from './cli-args.mjs';
import { validateFlags } from './flag-validation.mjs';
import { loadConfig } from './config.mjs';
import { printVersion } from './ui.mjs';
import { printHelp } from './help.mjs';
import { assertGitRepo, getStagedFiles } from './git.mjs';
import { die } from './die.mjs';
import { isInteractive } from './tty.mjs';
import { assertProviderReachable } from './providers/index.mjs';
import { runInitMode } from './modes/init.mjs';
import { runInitGithubMode } from './modes/init-github.mjs';
import { runInitBreakingMode } from './modes/init-breaking.mjs';
import { runUseMode } from './modes/use.mjs';
import { runSplitHunksMode } from './modes/split-hunks.mjs';
import { runGroupMode } from './modes/group.mjs';
import { runSplitMode } from './modes/split.mjs';
import { runSingleMode } from './modes/single.mjs';
import { runBreakingMode, prepareBreakingInput } from './modes/breaking.mjs';
import { runPullRequestMode, preparePullRequest } from './modes/pull-request.mjs';
import { runCheckMode, prepareCheckRange } from './modes/check.mjs';
import { prepareReleaseNotes, runReleaseNotesMode } from './modes/release-notes.mjs';
import { runScanMode, runLintMessageMode, runLintCommitsMode } from './modes/scan.mjs';
import { runReleaseMode } from './modes/release.mjs';
import { runReleaseTagsMode } from './modes/release-tags.mjs';
import { runFixupMode } from './modes/fixup.mjs';
import { runRewordMode } from './modes/reword.mjs';
import { runStandupMode } from './modes/standup.mjs';
import { runBumpMode } from './modes/bump.mjs';
import { runChangelogMode } from './modes/changelog.mjs';
import { runHookMode } from './modes/hook.mjs';
import { runAmendMode } from './modes/amend.mjs';
import { runReviewMode, prepareReviewInput } from './modes/review.mjs';
import { runDoctorMode } from './modes/doctor.mjs';
import { maybeInteractiveStage, maybeInteractivePickRunOptions } from './modes/interactive-stage.mjs';

export async function run() {
  if (helpRequested || helpCommand) return printHelp(args);
  if (versionRequested) return printVersion();

  // Repository-protection tooling has its own options and needs no model, config or git repo.
  if (args[0] === 'rulesets') return (await import('./rulesets/cli.mjs')).runRulesetsMode(args.slice(1));

  // Refuse anything the selected command would otherwise ignore: unknown
  // options, options meant for another mode, conflicting modes, stray words.
  const problems = [...argErrors.map((e) => e.message), ...validateFlags(args)];
  if (problems.length > 0) die([...new Set(problems)].join('\n'));

  if (initBreakingMode) return runInitBreakingMode();
  if (initGithubMode) return runInitGithubMode();
  if (initMode) return runInitMode();
  if (useMode) return runUseMode();

  // Offline modes: no model, no provider, and — importantly for git hooks that
  // run on every commit — no config or keychain lookup at all.
  if (hookMode || scanMode || lintMessageFile || lintCommitsMode || bumpMode || changelogMode || fixupMode) {
    assertGitRepo();
    if (hookMode) return runHookMode();
    if (scanMode) return runScanMode();
    if (lintMessageFile) return runLintMessageMode(lintMessageFile);
    if (lintCommitsMode) return runLintCommitsMode();
    if (bumpMode) return runBumpMode();
    if (fixupMode) return runFixupMode();
    return runChangelogMode();
  }

  const { fileConfig } = await loadConfig();
  applyFileConfigToArgs(fileConfig);

  if (doctorMode) return runDoctorMode(); // works outside a git repo too

  assertGitRepo();
  if (releaseMode) return runReleaseMode(); // git + optional gh; no model
  if (releaseTagsMode) return runReleaseTagsMode(); // git + gh; no model
  // Validate refs before the (network) provider check so bad input fails fast.
  const releaseNotesInput = releaseNotesMode ? await prepareReleaseNotes({ interactive: isInteractive() }) : null;
  const checkRange = checkMode ? prepareCheckRange() : null;
  const breakingInput = breakingMode ? await prepareBreakingInput() : null;
  const prInput = prMode ? await preparePullRequest() : null;
  const reviewInput = reviewMode ? await prepareReviewInput() : null;
  // Everything changed is excluded from breaking-change detection: report success without needing a provider.
  if (breakingInput && !breakingInput.diff.trim()) return runBreakingMode(breakingInput);
  await assertProviderReachable();

  if (amendMode) return runAmendMode();
  if (rewordMode) return runRewordMode();
  if (standupMode) return runStandupMode();
  if (reviewInput) return runReviewMode(reviewInput);
  if (prInput) return runPullRequestMode(prInput, { interactive: isInteractive() });
  if (breakingInput) return runBreakingMode(breakingInput);
  if (checkMode) return runCheckMode(checkRange);
  if (releaseNotesInput) return runReleaseNotesMode(releaseNotesInput, { interactive: isInteractive() });

  if (getStagedFiles().length === 0) {
    // No prompts without a real terminal (pipes, CI, --no-interactive): fail like before.
    if (!isInteractive()) die('No staged changes found. Run `git add <files>` first.');
    const wasBare = bareInvocation;
    const staged = await maybeInteractiveStage();
    if (!staged) die('No staged changes found. Run `git add <files>` first.');
    if (wasBare) {
      const picked = await maybeInteractivePickRunOptions();
      if (!picked) return;
    }
  }

  // These are live ESM bindings, so they already reflect any change made by
  // maybeInteractivePickRunOptions() above via cli-args.mjs's setRunOptions().
  if (splitHunksMode) await runSplitHunksMode();
  else if (groupMode) await runGroupMode();
  else if (splitMode) await runSplitMode();
  else await runSingleMode();
}
