import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateFlags } from '../src/flag-validation.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = resolve(root, 'commitsmith.mjs');
const cliArgs = pathToFileURL(resolve(root, 'src/cli-args.mjs')).href;

function runCli(args) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8' });
}

/** Imports cli-args.mjs with a chosen argv (its module-level parsing is argv-driven). */
function argErrorsFor(args) {
  const dir = mkdtempSync(join(tmpdir(), 'commitsmith-args-'));
  const file = join(dir, 'probe.mjs');
  writeFileSync(
    file,
    `import { argErrors } from ${JSON.stringify(cliArgs)};\nconsole.log(JSON.stringify(argErrors));\n`
  );
  try {
    const res = spawnSync(process.execPath, [file, ...args], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('known flags are accepted with the modes that consume them', () => {
  for (const args of [
    ['--scan'],
    ['--split-hunks', '--dry-run'],
    ['--pr', '--draft', '--create', '--base', 'main'],
    ['--release', '--github', '--draft', '--as-bot', '--push'],
    ['--bump', '--tag', '--push', '--github', '--draft'],
    ['--changelog', '--from', 'main', '--stdout', '--all'],
    ['--reword', '--from', 'main', '--all', '--force', '-y'],
    ['--breaking', '--from', 'main', '--branch', 'HEAD', '--breaking-include', '.js'],
    ['--check', '--from', 'main', '--branch', 'HEAD'],
    ['--standup', '--since', 'yesterday', '--author', 'me', '--all-branches', '--copy'],
    ['hook', 'install', '--pre-push', '--force'],
    ['init', 'github'],
    ['doctor'],
  ]) {
    assert.deepEqual(validateFlags(args), [], args.join(' '));
  }
});

test('unknown options and stray arguments are errors', () => {
  assert.match(validateFlags(['--scan', '--bogus'])[0], /Unknown option --bogus\./);
  assert.match(validateFlags(['--scan=yes'])[0], /--scan does not take a value\./);
  assert.match(validateFlags(['--scan', 'surprise'])[0], /Unexpected argument 'surprise'\./);
  assert.match(validateFlags(['init', 'surprise'])[0], /Unexpected argument 'surprise'\./);
  assert.match(validateFlags(['--split', '--group'])[0], /Conflicting commands:/);
});

test('a flag meant for another mode is an error, not an ignored warning', () => {
  assert.match(validateFlags(['--scan', '--store', 'play'])[0], /--store only applies with --release-notes\./);
  assert.match(validateFlags(['--scan', '--from', 'main'])[0], /--from only applies with/);
  assert.match(validateFlags(['--base', 'main'])[0], /--base only applies with --pr\./);
  assert.match(validateFlags(['--amend', '--dry-run'])[0], /--dry-run only applies with --split-hunks or --pr\./);
  assert.match(validateFlags(['--release', '--draft'])[0], /--draft needs --github with --release\./);
  assert.match(validateFlags(['--bump', '--json', '--apply'])[0], /--json cannot be combined/);
  assert.match(validateFlags(['--changelog', '--stdout', '--output', 'x'])[0], /--stdout and --output/);
  assert.match(validateFlags(['--pr', '--interactive', '--no-interactive'])[0], /--interactive and --no-interactive/);
  assert.match(validateFlags(['--pr', '-y', '--dry-run'])[0], /--dry-run cannot be combined/);
  assert.match(validateFlags(['--pr', '--create', '--dry-run'])[0], /--dry-run cannot be combined/);
  assert.match(validateFlags(['hook', 'status', '--pre-push'])[0], /--pre-push only applies to `hook install`\./);
});

test('help and version short-circuit validation', () => {
  assert.deepEqual(validateFlags(['--help', '--bogus']), []);
  assert.deepEqual(validateFlags(['--version', '--bogus']), []);
});

test('malformed values are always fatal, whichever mode is selected', () => {
  assert.equal(argErrorsFor(['--scan', '--store', 'bogus'])[0].flag, '--store');
  assert.equal(argErrorsFor(['--scan', '--max-chars', 'nope'])[0].flag, '--max-chars');
  assert.equal(argErrorsFor(['--scan', '--base'])[0].flag, '--base');
  assert.equal(argErrorsFor(['--release-notes', '--store', 'bogus'])[0].flag, '--store');
  assert.equal(argErrorsFor(['--review', '--fail-on', 'nope'])[0].flag, '--fail-on');
});

test('the CLI dies before running a mode when a flag is rejected', () => {
  const res = runCli(['--scan', '--store', 'play']);
  assert.equal(res.status, 1);
  assert.match(res.stderr + res.stdout, /--store only applies with --release-notes/);
});
