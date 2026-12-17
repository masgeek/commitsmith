import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as clack from '@clack/prompts';
import { GLOBAL_CONFIG_PATH } from '../global-config.mjs';
import { DEFAULT_BREAKING_EXCLUDE, normalizeList } from '../exclude.mjs';
import { detectBreakingFilters } from '../exclude-detect.mjs';
import { mergeConfigFile } from './init-github.mjs';
import { cancelled } from '../wizard-ui.mjs';

/** Repo files as root-relative paths (what diff paths and the saved patterns match), wherever the command is run from. */
function trackedFiles() {
  try {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1024 * 1024 * 50,
    })
      .split('\0')
      .filter(Boolean);
  } catch {
    return null;
  }
}

/**
 * A starting-point `breakingContext` sentence from package.json: a `bin` means a CLI (only flags, config and output
 * are public), entry points (`main` / `exports` / `module` / `types`) mean a library. Null when it can't tell.
 */
export function suggestBreakingContext(pkg) {
  if (!pkg || typeof pkg !== 'object') return null;
  if (pkg.bin) {
    return 'A CLI, not a library: only CLI flags and commands, config keys, environment variables and output formats are public. Exports and function signatures inside the source are internal.';
  }
  if (pkg.exports || pkg.main || pkg.module || pkg.types || pkg.typings) {
    return 'A library: only what the package entry points export (functions, classes, types and their signatures) is public. Everything else in the source is internal.';
  }
  return null;
}

function readPackageJson() {
  try {
    const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
    return JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Guided setup for which files breaking-change detection looks at. It scans
 * this repository's files, shows the code/contract extensions and the
 * test/docs/build folders it found, and saves `breakingInclude` /
 * `breakingExclude` to the project's .commitsmithrc.json (shareable) or your
 * global config.
 */
export async function runInitBreakingMode() {
  clack.intro('commitsmith init breaking — choose which files are checked for breaking changes');

  const files = trackedFiles();
  if (!files) {
    clack.cancel('Not inside a git repository — run this from the project you want to configure.');
    return;
  }
  const { sourceExts, excludes } = detectBreakingFilters(files);

  clack.note(
    [
      `Scanned ${files.length} file(s).`,
      sourceExts.length > 0
        ? `Code / contract files: ${sourceExts
            .slice(0, 8)
            .map((e) => `${e.ext} (${e.count})`)
            .join(', ')}${sourceExts.length > 8 ? ', …' : ''}`
        : 'No recognizable source files found.',
      excludes.length > 0
        ? `Usually safe to skip: ${excludes.map((e) => e.pattern).join(', ')}`
        : 'No test/docs/build folders found.',
      '',
      'Files that are skipped still shape the commit message; they just cannot make it "breaking".',
    ].join('\n'),
    'What was found'
  );

  let include = [];
  if (sourceExts.length > 0) {
    const mode = await clack.select({
      message: 'Which file types can contain breaking changes?',
      options: [
        { value: 'all', label: 'Every file type (no include list)', hint: 'new languages are picked up automatically' },
        { value: 'pick', label: 'Only the types I pick', hint: 'recommended for polyglot repos' },
      ],
      initialValue: 'all',
    });
    if (cancelled(mode)) return;
    if (mode === 'pick') {
      const picked = await clack.multiselect({
        message: 'File types to analyze (space to toggle)',
        options: sourceExts.map((e) => ({ value: e.ext, label: e.ext, hint: `${e.count} file(s)` })),
        initialValues: sourceExts
          .filter((e) => !['.json', '.yaml', '.yml', '.toml', '.sh', '.ps1'].includes(e.ext))
          .map((e) => e.ext),
        required: true,
      });
      if (cancelled(picked)) return;
      include = picked;
    }
  }

  const keepDefaults = await clack.confirm({
    message: `Keep the built-in skip list? (${DEFAULT_BREAKING_EXCLUDE.slice(0, 6).join(' ')} … docs, images, lockfiles)`,
    initialValue: true,
  });
  if (cancelled(keepDefaults)) return;

  let picked = [];
  if (excludes.length > 0) {
    const sel = await clack.multiselect({
      message: 'Also skip these (found in this repo)',
      options: excludes.map((e) => ({ value: e.pattern, label: e.pattern, hint: `${e.reason}, ${e.count} file(s)` })),
      initialValues: excludes.map((e) => e.pattern),
      required: false,
    });
    if (cancelled(sel)) return;
    picked = sel;
  }

  const extra = await clack.text({
    message: 'Any other patterns to skip? (comma-separated globs or .extensions; blank for none)',
    placeholder: 'e.g. legacy/**, .snap',
    defaultValue: '',
  });
  if (cancelled(extra)) return;

  const exclude = [
    ...new Set([
      ...(keepDefaults ? DEFAULT_BREAKING_EXCLUDE : ['.github/**']),
      ...picked,
      ...(normalizeList(extra) ?? []),
    ]),
  ];

  // What counts as "public" steers the model: without it, a CLI's internal refactors read as breaking.
  const suggested = suggestBreakingContext(readPackageJson());
  const ctxMode = await clack.select({
    message: 'What is the public interface of this project? (stops internal refactors being flagged as breaking)',
    options: [
      ...(suggested ? [{ value: 'suggested', label: 'Use the suggestion', hint: suggested.slice(0, 60) + '…' }] : []),
      { value: 'own', label: 'Write my own' },
      { value: 'skip', label: 'Leave it unset', hint: 'keeps any existing value' },
    ],
    initialValue: suggested ? 'suggested' : 'skip',
  });
  if (cancelled(ctxMode)) return;
  let breakingContext = '';
  if (ctxMode === 'suggested') breakingContext = suggested;
  if (ctxMode === 'own') {
    const text = await clack.text({
      message: 'One or two sentences: what is public here, and what is internal?',
      placeholder: 'e.g. A REST API: only routes and response shapes are public; the services layer is internal.',
      initialValue: suggested ?? '',
    });
    if (cancelled(text)) return;
    breakingContext = String(text ?? '').trim();
  }

  const scope = await clack.select({
    message: 'Where should this be saved?',
    options: [
      {
        value: 'project',
        label: 'This project (./.commitsmithrc.json)',
        hint: 'shareable; a project config replaces your global one',
      },
      { value: 'global', label: 'Your user profile (global)', hint: GLOBAL_CONFIG_PATH },
    ],
    initialValue: 'project',
  });
  if (cancelled(scope)) return;

  const target = scope === 'global' ? GLOBAL_CONFIG_PATH : path.join(process.cwd(), '.commitsmithrc.json');
  const patch = { breakingInclude: include, breakingExclude: exclude, ...(breakingContext ? { breakingContext } : {}) };
  clack.note(JSON.stringify(patch, null, 2), `Will write to ${path.relative(process.cwd(), target) || target}`);
  const ok = await clack.confirm({ message: 'Save?', initialValue: true });
  if (cancelled(ok)) return;
  if (!ok) {
    clack.outro('Nothing was written.');
    return;
  }

  try {
    mergeConfigFile(target, patch);
  } catch (err) {
    clack.cancel(err.message);
    return;
  }
  if (scope === 'project' && !fs.existsSync(GLOBAL_CONFIG_PATH)) {
    clack.log.info(
      'No global config exists; the project file also needs a provider — run `commitsmith init` if you have not.'
    );
  }
  clack.outro('Saved. Try it: commitsmith --breaking');
}
