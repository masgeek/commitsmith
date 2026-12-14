import { loadConfig } from '../config.mjs';
import { getStagedDiff, getStagedFiles, truncateDiff, commitWithMessage } from '../git.mjs';
import { partitionChangelog } from '../changelog-guard.mjs';
import { buildGroupingPrompt } from '../prompts.mjs';
import { parseGroupingResult } from '../parsing.mjs';
import { callModel } from '../providers/index.mjs';
import { confirmWithEdit } from '../ui.mjs';
import {
  generateMessageForDiffText,
  addBreakingFooterIfNeeded,
  addTicketFooter,
  getEffectiveRules,
} from '../generate.mjs';
import { shouldCommit, autoYes, breakingDetectionEnabled } from '../cli-args.mjs';
import { isInteractive } from '../tty.mjs';
import { printGroups, reviewGroups } from './group-review.mjs';
import { die } from '../die.mjs';
import { runSingleMode } from './single.mjs';
import { runStrictSplitMode } from './split.mjs';

/**
 * Sends all staged files' diffs to the model in one request and asks it to
 * cluster files that implement the same logical change into groups, so a
 * related edit spread across several files becomes one commit instead of
 * several. Each group gets its own breaking-change assessment.
 *
 * Returns true if a valid grouping was found and handled (printed, and
 * committed if --commit/-y was passed), or false if the model's response
 * didn't parse into a valid grouping — the caller decides the fallback.
 */
export async function runGroupedCommitFlow(allFiles) {
  // A changelog is never grouped with other files: it is committed on its own afterwards.
  const { changelog: changelogFiles, rest: files } = partitionChangelog(allFiles);
  if (files.length === 0) {
    await commitChangelogSeparately(changelogFiles);
    return true;
  }
  const { GROUP_MAX_DIFF_PER_FILE } = await loadConfig();
  const rules = await getEffectiveRules();
  const fileEntries = files.map((path) => ({
    path,
    diff: truncateDiff(getStagedDiff(path), GROUP_MAX_DIFF_PER_FILE),
  }));

  let raw;
  try {
    raw = await callModel(buildGroupingPrompt(fileEntries, rules), `grouping for ${files.length} staged files`);
  } catch (err) {
    die(err.message);
  }

  let groups = parseGroupingResult(raw, files, breakingDetectionEnabled, rules);
  if (!groups) return false;

  // The grouping prompt judges breaking changes only in passing; give each
  // not-yet-flagged group the focused review so its footer isn't missed.
  for (const g of groups) {
    // Also runs for groups the model already marked breaking: a group of excluded-only files has that cleared.
    const reviewed = await addBreakingFooterIfNeeded(g.message, getStagedDiff(g.files), g.files.join(', '));
    g.message = reviewed.message;
    g.breaking = reviewed.breaking;
    g.message = await addTicketFooter(g.message); // "Refs: ABC-123" from the branch name
  }

  console.log(`\nDetected ${groups.length} logical group(s):\n`);
  printGroups(groups);

  // Let the user move files / merge groups before anything is committed.
  if (shouldCommit && !autoYes && isInteractive()) groups = await reviewGroups(groups);

  if (!shouldCommit) return true;

  for (const g of groups) {
    const { proceed, message: finalMessage } = await confirmWithEdit(
      `Commit group [${g.files.join(', ')}] with the above message?`,
      g.message,
      { regenerate: (feedback) => generateMessageForDiffText(getStagedDiff(g.files), g.files.join(', '), feedback) }
    );
    if (!proceed) {
      console.log(`Skipped group [${g.files.join(', ')}]. Files remain staged.`);
      continue;
    }
    commitWithMessage(finalMessage, g.files);
  }
  await commitChangelogSeparately(changelogFiles);
  console.log('\nDone.');
  return true;
}

/** The changelog's own commit (its message is generated and confirmed like any other). */
async function commitChangelogSeparately(changelogFiles) {
  if (changelogFiles.length === 0 || !shouldCommit) return;
  const label = changelogFiles.join(', ');
  const message = await generateMessageForDiffText(getStagedDiff(changelogFiles), label);
  const { proceed, message: finalMessage } = await confirmWithEdit(
    `Commit ${label} on its own with this message?`,
    message,
    {
      regenerate: (feedback) => generateMessageForDiffText(getStagedDiff(changelogFiles), label, feedback),
    }
  );
  if (!proceed) return console.log(`Skipped ${label}. It remains staged.`);
  commitWithMessage(finalMessage, changelogFiles);
}

/** Explicit alias of the --split default: always attempts grouping (never a strict-split fallback). */
export async function runGroupMode() {
  const files = getStagedFiles();
  if (files.length === 0) die('No staged files found.');

  if (files.length === 1) {
    console.log('Only one staged file — nothing to group, falling back to single-file mode.');
    return runSingleMode();
  }

  const grouped = await runGroupedCommitFlow(files);
  if (!grouped) {
    console.warn('Could not parse a valid grouping from the model. Falling back to one commit per file.');
    return runStrictSplitMode(files);
  }
}
