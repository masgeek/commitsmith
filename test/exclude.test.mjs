import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isAnalyzed,
  filterDiffByFiles,
  patternToRegExp,
  normalizeList,
  DEFAULT_BREAKING_EXCLUDE,
} from '../src/exclude.mjs';

const d = (p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1 +1 @@\n-a\n+b\n`;

test('default excludes GitHub Actions files only', () => {
  const f = { exclude: [...DEFAULT_BREAKING_EXCLUDE] };
  assert.equal(isAnalyzed('.github/workflows/ci.yml', f), false);
  assert.equal(isAnalyzed('src/a.mjs', f), true);
  assert.equal(isAnalyzed('action.yml', f), true);
  assert.equal(isAnalyzed('package.json', f), true);
  for (const p of ['README.md', 'docs/a.txt', 'logo.png', 'pnpm-lock.yaml', 'yarn.lock', 'a.js.map']) {
    assert.equal(isAnalyzed(p, f), false, p);
  }
});

test('patterns: extension, basename glob, folder, doublestar', () => {
  assert.ok(patternToRegExp('.mjs').test('src/x/a.mjs'));
  assert.ok(!patternToRegExp('.mjs').test('a.mjsx'));
  assert.ok(patternToRegExp('*.md').test('docs/deep/readme.md'));
  assert.ok(patternToRegExp('docs/').test('docs/a/b.txt'));
  assert.ok(!patternToRegExp('docs/').test('src/docs/a.txt'));
  assert.ok(patternToRegExp('**/*.test.*').test('test/a.test.mjs'));
  assert.ok(patternToRegExp('src/*.js').test('src/a.js'));
  assert.ok(!patternToRegExp('src/*.js').test('src/x/a.js'));
});

test('include limits to listed extensions, exclude then removes', () => {
  const f = { include: ['.mjs', '.ts'], exclude: ['test/**'] };
  assert.equal(isAnalyzed('src/a.mjs', f), true);
  assert.equal(isAnalyzed('README.md', f), false);
  assert.equal(isAnalyzed('test/a.mjs', f), false);
});

test('filterDiffByFiles drops filtered files and reports them', () => {
  const diff = d('.github/workflows/x.yml') + d('src/a.mjs');
  const r = filterDiffByFiles(diff, { exclude: ['.github/**'] });
  assert.deepEqual(r.excluded, ['.github/workflows/x.yml']);
  assert.ok(r.diff.includes('src/a.mjs') && !r.diff.includes('.github'));
  assert.equal(filterDiffByFiles(diff, {}).diff, diff);
  assert.equal(filterDiffByFiles(d('.github/a.yml'), { exclude: ['.github/**'] }).diff.trim(), '');
});

test('normalizeList accepts arrays and comma strings', () => {
  assert.deepEqual(normalizeList('.a, .b'), ['.a', '.b']);
  assert.deepEqual(normalizeList(['x']), ['x']);
  assert.equal(normalizeList(''), null);
  assert.equal(normalizeList([1]), null);
});

test('detectBreakingFilters finds source extensions and skippable folders', async () => {
  const { detectBreakingFilters } = await import('../src/exclude-detect.mjs');
  const files = [
    'src/a.mjs',
    'src/b.mjs',
    'lib/c.ts',
    'README.md',
    'test/a.test.mjs',
    'docs/x.html',
    'dist/o.js',
    'pkg/x.spec.ts',
    'logo.png',
  ];
  const r = detectBreakingFilters(files);
  assert.equal(r.sourceExts[0].ext, '.mjs');
  assert.ok(!r.sourceExts.some((e) => e.ext === '.md' || e.ext === '.png'));
  const patterns = r.excludes.map((e) => e.pattern);
  for (const p of ['test/**', 'docs/**', 'dist/**', '**/*.test.*', '**/*.spec.*']) assert.ok(patterns.includes(p), p);
});
