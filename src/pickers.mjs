// Interactive pickers shared by the commands that take a branch, a range start, a version or a set of items.
// Every picker asks only on a real terminal (and not with -y or a machine-readable output flag); anywhere else
// the caller's existing default applies. Pure option builders are exported for tests.
import * as clack from '@clack/prompts';
import semver from 'semver';
import { listBranches, getCurrentBranch, listVersionTags, resolveCommit } from './git.mjs';
import { compareVersions, bumpVersion } from './conventional.mjs';
import { isInteractive } from './tty.mjs';
import { autoYes } from './cli-args.mjs';

/** True when prompting is appropriate: a terminal, not -y, and not producing machine-readable output. */
export const canPrompt = ({ json = false } = {}) => isInteractive() && !autoYes && !json;

/** Ends the prompt: true when the user cancelled (so the caller stops without doing anything). */
export function cancelledPrompt(value) {
  if (!clack.isCancel(value)) return false;
  clack.cancel('Cancelled. Nothing changed.');
  return true;
}

/** The release branch: main (or master), local first, else the remote's; null when there is none. */
export function defaultReleaseBranch(exists = resolveCommit) {
  return ['main', 'origin/main', 'master', 'origin/master'].find((ref) => exists(ref)) ?? null;
}

/** Branch names without remote duplicates: "origin/x" is dropped when a local "x" exists. */
export function dedupeBranches(names) {
  const local = new Set(names.filter((n) => !n.startsWith('origin/')));
  return names.filter((n) => !(n.startsWith('origin/') && local.has(n.slice(7))));
}

/**
 * Which branch to work against. An explicit ref wins; without a terminal it is `preferred` (the release
 * branch unless told otherwise), else HEAD; on a terminal the user picks, `preferred` preselected.
 * Returns null when cancelled.
 */
export async function chooseBranch({
  explicit = '',
  interactive = false,
  message = 'Which branch?',
  preferred,
  withHead = true,
  exists = resolveCommit,
} = {}) {
  if (explicit) return explicit;
  const main = preferred === undefined ? defaultReleaseBranch(exists) : preferred;
  if (!interactive) return main ?? 'HEAD';

  const options = [];
  if (main) options.push({ value: main, label: main, hint: 'recommended' });
  for (const b of dedupeBranches(listBranches(20))) if (b !== main) options.push({ value: b, label: b });
  if (withHead) options.push({ value: 'HEAD', label: `Current checkout (${getCurrentBranch() ?? 'HEAD'})` });
  const choice = await clack.select({ message, options, initialValue: main ?? options[0]?.value });
  return cancelledPrompt(choice) ? null : choice;
}

const CUSTOM = '\0custom';

/**
 * Where a range starts: the default (`defaultLabel`, returned as '' so the caller keeps its own logic),
 * one of the recent version tags reachable from `target`, or a ref typed by hand.
 * Returns the ref, '' for the default, or null when cancelled.
 */
export async function chooseFromRef({
  explicit = '',
  interactive = false,
  message = 'Start from which point?',
  defaultLabel = 'The default',
  target = 'HEAD',
} = {}) {
  if (explicit) return explicit;
  if (!interactive) return '';
  // Every version tag, not just those reachable from `target`: releases are tagged on main, which a develop
  // or feature checkout does not contain, so the newest tags would be missing.
  const tags = listVersionTags(target, { merged: false }).slice(0, 8);
  const choice = await clack.select({
    message,
    options: [
      { value: '', label: defaultLabel, hint: 'default' },
      ...tags.map((t) => ({ value: t.tag, label: t.tag, hint: t.date })),
      { value: CUSTOM, label: 'Type a branch, tag or commit…' },
    ],
    initialValue: '',
  });
  if (cancelledPrompt(choice)) return null;
  if (choice !== CUSTOM) return choice;
  const typed = await clack.text({
    message: 'Branch, tag or commit',
    validate: (v) => (v && resolveCommit(v.trim()) ? undefined : 'Not a valid ref in this repo.'),
  });
  return cancelledPrompt(typed) ? null : typed.trim();
}

/** Version choices for a release: the suggestion first, then the other bumps, without duplicates. */
export function releaseVersionOptions(current, suggested, level = '') {
  const seen = new Set();
  const out = [];
  const add = (version, label, hint) => {
    if (!version || seen.has(version) || compareVersions(version, current) <= 0) return;
    seen.add(version);
    out.push({ value: version, label: `${version}  ${label}`, hint });
  };
  add(suggested, level && level !== 'none' ? `(${level})` : '(suggested)', 'suggested from the commits');
  for (const l of ['patch', 'minor', 'major']) add(bumpVersion(current, l), `(${l})`);
  return out;
}

/** Asks which version to release. Returns the version, or null when cancelled. */
export async function chooseReleaseVersion({ current, suggested, level }) {
  const options = releaseVersionOptions(current, suggested, level);
  const choice = await clack.select({
    message: `Release which version? (now ${current})`,
    options: [...options, { value: CUSTOM, label: 'Another version…' }],
    initialValue: options[0]?.value ?? CUSTOM,
  });
  if (cancelledPrompt(choice)) return null;
  if (choice !== CUSTOM) return choice;
  const typed = await clack.text({
    message: 'Version',
    validate: (v) => {
      const s = semver.valid(String(v).trim().replace(/^v/, ''));
      if (!s) return 'Not a valid semantic version.';
      return compareVersions(s, current) > 0 ? undefined : `Must be newer than ${current}.`;
    },
  });
  return cancelledPrompt(typed) ? null : semver.valid(typed.trim().replace(/^v/, ''));
}

/** Look-back windows for --standup; '' means the caller's own default (the last working day). */
export const STANDUP_WINDOWS = [
  { value: '', label: 'Since the last working day', hint: 'default' },
  { value: '7 days ago', label: 'The last 7 days' },
  { value: '14 days ago', label: 'The last 14 days' },
];

/** Asks how far back a stand-up should look. Returns a git date string, '' for the default, null if cancelled. */
export async function chooseStandupWindow() {
  const choice = await clack.select({
    message: 'Report on which period?',
    options: [...STANDUP_WINDOWS, { value: CUSTOM, label: 'Another date…', hint: 'e.g. 2026-01-15 or "3 days ago"' }],
    initialValue: '',
  });
  if (cancelledPrompt(choice)) return null;
  if (choice !== CUSTOM) return choice;
  const typed = await clack.text({ message: 'Since when?', validate: (v) => (v?.trim() ? undefined : 'Required.') });
  return cancelledPrompt(typed) ? null : typed.trim();
}

/** The hooks `hook install` offers, with the offline ones preselected. */
export const HOOK_CHOICES = [
  {
    value: 'pre-commit',
    label: 'pre-commit',
    hint: 'scans for secrets, and refuses a changelog mixed with other files',
  },
  { value: 'commit-msg', label: 'commit-msg', hint: 'checks the message format (offline)' },
  { value: 'pre-push', label: 'pre-push', hint: 'blocks unflagged breaking changes (calls your model)' },
];

/** Asks which hooks to install. Returns the names, or null when cancelled. */
export async function chooseHooks() {
  const picked = await clack.multiselect({
    message: 'Which git hooks should be installed?',
    options: HOOK_CHOICES,
    initialValues: ['pre-commit', 'commit-msg'],
    required: true,
  });
  return cancelledPrompt(picked) ? null : picked;
}

/** Asks which of the listed items (tags, ...) to act on, all preselected. Returns the chosen values or null. */
export async function chooseMany({ message, items }) {
  const picked = await clack.multiselect({
    message,
    options: items.map((i) => ({ value: i.value, label: i.label, hint: i.hint })),
    initialValues: items.map((i) => i.value),
    required: true,
  });
  return cancelledPrompt(picked) ? null : picked;
}
