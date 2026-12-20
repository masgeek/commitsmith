/**
 * Strict command-line validation. Anything the selected command would otherwise
 * ignore — an unknown option, a mode-specific option used with another command,
 * a second command, or a stray argument — is reported as an error instead.
 *
 * `validateFlags()` is pure (it takes the argv array), so it can be unit tested
 * without spawning the CLI.
 */

const COMMIT_MODES = ['commit', 'split', 'split-hunks', 'group'];
/** Modes that generate a commit message (and therefore honour message options). */
const MESSAGE_MODES = [...COMMIT_MODES, 'amend', 'reword'];
/** Modes that actually read the breaking-file filters. */
const BREAKING_FILTER_MODES = [...MESSAGE_MODES, 'breaking', 'check'];

/** Long options that select a run mode. Only one of them may be used. */
const MODE_FLAGS = {
  '--split': 'split',
  '--split-hunks': 'split-hunks',
  '--group': 'group',
  '--amend': 'amend',
  '--fixup': 'fixup',
  '--reword': 'reword',
  '--check': 'check',
  '--breaking': 'breaking',
  '--review': 'review',
  '--scan': 'scan',
  '--lint-message': 'lint-message',
  '--lint-commits': 'lint-commits',
  '--bump': 'bump',
  '--changelog': 'changelog',
  '--release': 'release',
  '--release-tags': 'release-tags',
  '--release-notes': 'release-notes',
  '--pr': 'pr',
  '--standup': 'standup',
};

/** Subcommands that run instead of a flag-selected mode. */
const SUBCOMMANDS = {
  init: 'init',
  use: 'use',
  doctor: 'doctor',
  hook: 'hook',
};

/** Extra positional words accepted by a subcommand. */
const SUBCOMMAND_ARGUMENTS = {
  init: new Set(['github', 'breaking']),
  hook: new Set(['install', 'uninstall', 'status']),
};

const MODE_LABELS = {
  commit: 'the default commit mode',
  split: '--split',
  'split-hunks': '--split-hunks',
  group: '--group',
  amend: '--amend',
  fixup: '--fixup',
  reword: '--reword',
  check: '--check',
  breaking: '--breaking',
  review: '--review',
  scan: '--scan',
  'lint-message': '--lint-message',
  'lint-commits': '--lint-commits',
  bump: '--bump',
  changelog: '--changelog',
  release: '--release',
  'release-tags': '--release-tags',
  'release-notes': '--release-notes',
  pr: '--pr',
  standup: '--standup',
  init: 'init',
  use: 'use',
  doctor: 'doctor',
  hook: 'hook',
};

/** Options accepted by every command (they only change prompting or redaction). */
const GLOBAL_FLAGS = new Set([
  '--help',
  '-h',
  '--version',
  '-v',
  '--no-interactive',
  '--interactive',
  '--no-secret-guard',
]);

/** Options that consume the next argument as their value. */
const VALUE_FLAGS = new Set([
  '--from',
  '--branch',
  '--max-chars',
  '--store',
  '--lang',
  '--output',
  '--release-version',
  '--fail-on',
  '--base',
  '--since',
  '--author',
  '--lint-message',
  '--breaking-include',
  '--breaking-exclude',
]);

/** Options that only work with the listed modes. */
const FLAG_MODES = {
  '--commit': COMMIT_MODES,
  '-y': [...COMMIT_MODES, 'amend', 'fixup', 'reword', 'release', 'release-tags', 'pr'],
  '--dry-run': ['split-hunks', 'pr'],
  '--no-style': MESSAGE_MODES,
  '--no-scope-hint': MESSAGE_MODES,
  '--no-warnings': ['commit'],
  '--no-group-detection': ['split'],
  '--no-breaking-detection': MESSAGE_MODES,
  '--no-gitmoji': MESSAGE_MODES,
  '--breaking-include': BREAKING_FILTER_MODES,
  '--breaking-exclude': BREAKING_FILTER_MODES,
  '--from': ['check', 'breaking', 'bump', 'changelog', 'release', 'release-notes', 'reword', 'lint-commits', 'review'],
  '--branch': ['check', 'breaking', 'bump', 'changelog', 'release-notes', 'release-tags', 'lint-commits', 'review'],
  '--max-chars': ['release-notes'],
  '--store': ['release-notes'],
  '--lang': ['release-notes'],
  '--copy': ['release-notes', 'standup'],
  '--output': ['changelog', 'release', 'release-notes'],
  '--apply': ['bump'],
  '--tag': ['bump'],
  '--json': ['bump'],
  '--push': ['bump', 'release'],
  '--github': ['bump', 'release'],
  '--unreleased': ['changelog'],
  '--rebuild': ['changelog'],
  '--combine': ['changelog'],
  '--ai': ['changelog'],
  '--stdout': ['changelog'],
  '--release-version': ['changelog', 'release'],
  '--no-changelog': ['release'],
  '--draft': ['pr', 'release', 'release-tags', 'bump'],
  '--create': ['pr'],
  '--as-bot': ['pr', 'release', 'release-tags', 'bump'],
  '--base': ['pr'],
  '--no-link-issues': ['pr'],
  '--all': ['changelog', 'reword', 'release-tags'],
  '--all-branches': ['standup'],
  '--since': ['standup'],
  '--author': ['standup'],
  '--pre-push': ['hook'],
  '--force': ['hook', 'amend', 'reword'],
  '--autosquash': ['fixup'],
  '--fail-on': ['review'],
};

const KNOWN_FLAGS = new Set([...Object.keys(MODE_FLAGS), ...Object.keys(FLAG_MODES), ...GLOBAL_FLAGS]);

/** "a, b or c" */
function formatList(items) {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`;
}

/** Splits argv into option names, positional words, and immediate errors. */
function scan(argv) {
  const flags = [];
  const positionals = [];
  const errors = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];

    if (token === '--') {
      positionals.push(token); // end-of-options is not supported; treat it as a stray argument
      continue;
    }

    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      const name = eq === -1 ? token : token.slice(0, eq);
      const inlineValue = eq === -1 ? undefined : token.slice(eq + 1);
      flags.push(name);

      if (!KNOWN_FLAGS.has(name)) errors.push(`Unknown option ${name}.`);
      else if (inlineValue !== undefined && !VALUE_FLAGS.has(name)) errors.push(`${name} does not take a value.`);

      if (eq === -1 && VALUE_FLAGS.has(name)) {
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) i++;
      }
      continue;
    }

    if (token.startsWith('-') && token !== '-') {
      if (!KNOWN_FLAGS.has(token)) errors.push(`Unknown option ${token}.`);
      flags.push(token);
      continue;
    }

    positionals.push(token);
  }

  return { flags, positionals, errors };
}

/** All problems with `argv`; an empty array means it can run as written. */
export function validateFlags(argv) {
  // Help and version short-circuit dispatch, so they win over anything else.
  if (argv.some((a) => a === '--help' || a === '-h' || a === '--version' || a === '-v')) return [];
  if (argv[0] === 'help') return [];

  const { flags, positionals, errors } = scan(argv);
  const present = new Set(flags);

  const subcommand = !argv[0]?.startsWith('-') ? SUBCOMMANDS[argv[0]] : undefined;
  const modes = [...new Set([...flags.filter((f) => Object.hasOwn(MODE_FLAGS, f)).map((f) => MODE_FLAGS[f])])];
  if (subcommand) modes.push(subcommand);

  if (modes.length > 1) {
    errors.push(`Conflicting commands: ${formatList(modes.map((m) => MODE_LABELS[m]))}. Pick one.`);
    return [...new Set(errors)];
  }
  const mode = modes[0] ?? 'commit';

  for (const name of present) {
    if (GLOBAL_FLAGS.has(name) || Object.hasOwn(MODE_FLAGS, name)) continue;
    const allowed = FLAG_MODES[name];
    if (allowed && !allowed.includes(mode))
      errors.push(`${name} only applies with ${formatList(allowed.map((m) => MODE_LABELS[m]))}.`);
  }

  // Combinations where one flag would silently do nothing.
  const has = (name) => present.has(name);
  if (has('--interactive') && has('--no-interactive'))
    errors.push('--interactive and --no-interactive cannot be combined.');
  if (has('--json') && ['--apply', '--tag', '--push', '--github'].some(has))
    errors.push('--json cannot be combined with --apply, --tag, --push or --github.');
  if (has('--stdout') && has('--output')) errors.push('--stdout and --output cannot be combined.');
  if (has('--dry-run') && (has('--commit') || has('-y') || has('--create')))
    errors.push('--dry-run cannot be combined with --commit, -y or --create.');
  if ((mode === 'release' || mode === 'bump') && !has('--github')) {
    if (has('--draft')) errors.push(`--draft needs --github with ${MODE_LABELS[mode]}.`);
    if (has('--as-bot')) errors.push(`--as-bot needs --github with ${MODE_LABELS[mode]}.`);
  }
  if (subcommand === 'hook' && argv[1] !== 'install') {
    if (has('--pre-push')) errors.push('--pre-push only applies to `hook install`.');
    if (has('--force')) errors.push('--force only applies to `hook install`.');
  }

  // Positional words: only subcommands take them, and only the ones they document.
  const extra = SUBCOMMAND_ARGUMENTS[subcommand] ?? new Set();
  positionals.forEach((word, index) => {
    if (!subcommand || index > 1 || (index === 1 && !extra.has(word))) errors.push(`Unexpected argument '${word}'.`);
  });

  return [...new Set(errors)];
}
