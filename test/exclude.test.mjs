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

test('filterDiffByFiles filters files whose names Git quotes', () => {
  const quoted =
    'diff --git "a/docs/\\303\\251.md" "b/docs/\\303\\251.md"\n--- "a/docs/\\303\\251.md"\n+++ "b/docs/\\303\\251.md"\n@@ -1 +1 @@\n-a\n+b\n';
  const r = filterDiffByFiles(quoted + d('src/a.mjs'), { exclude: ['docs/**'] });
  assert.deepEqual(r.excluded, ['docs/é.md']);
  assert.ok(!r.diff.includes('303') && r.diff.includes('src/a.mjs'));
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

test('detectBreakingFilters suggests **/folder/** when matches are nested too', async () => {
  const { detectBreakingFilters } = await import('../src/exclude-detect.mjs');
  const both = detectBreakingFilters(['src/a.js', 'test/a.js', 'packages/core/test/b.js']);
  assert.ok(both.excludes.some((e) => e.pattern === '**/test/**'));
  assert.ok(!both.excludes.some((e) => e.pattern === 'test/**'));
  const top = detectBreakingFilters(['src/a.js', 'test/a.js']);
  assert.ok(top.excludes.some((e) => e.pattern === 'test/**'));
});

test('filterDiffByFiles keeps a rename when either side is analyzed', () => {
  const rename =
    'diff --git a/src/api.ts b/docs/api.ts\nsimilarity index 90%\nrename from src/api.ts\nrename to docs/api.ts\n';
  const filter = { exclude: ['docs/**'] };
  assert.equal(filterDiffByFiles(rename, filter).excluded.length, 0);
  const bothDocs = 'diff --git a/docs/a.ts b/docs/b.ts\nrename from docs/a.ts\nrename to docs/b.ts\n';
  assert.deepEqual(filterDiffByFiles(bothDocs, filter).excluded, ['docs/b.ts']);
});
