import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFileDiffIntoHunks, extractPathFromFileDiff } from '../src/git.mjs';

test('extractPathFromFileDiff reads the "b/" path from a diff header', () => {
  const diff = 'diff --git a/src/old.mjs b/src/new.mjs\nindex 123..456 100644\n--- a/src/old.mjs\n+++ b/src/new.mjs\n';
  assert.equal(extractPathFromFileDiff(diff), 'src/new.mjs');
});

test('extractPathFromFileDiff decodes quoted headers (non-ASCII, tab, quote)', () => {
  const header = (p) => `diff --git "a/${p}" "b/${p}"\n--- "a/${p}"\n+++ "b/${p}"\n`;
  assert.equal(extractPathFromFileDiff(header('docs/\\303\\251.md')), 'docs/é.md');
  assert.equal(extractPathFromFileDiff(header('a\\tb.md')), 'a\tb.md');
  assert.equal(extractPathFromFileDiff(header('say \\"hi\\".md')), 'say "hi".md');
  // a rename where only one side needed quoting
  assert.equal(extractPathFromFileDiff('diff --git a/old.md "b/\\303\\251.md"\n'), 'é.md');
});

test('extractPathFromFileDiff returns null when there is no diff header', () => {
  assert.equal(extractPathFromFileDiff('not a diff'), null);
});

test('parseFileDiffIntoHunks returns null for a binary/mode-only diff (no @@ hunk)', () => {
  const diff = 'diff --git a/image.png b/image.png\nBinary files a/image.png and b/image.png differ\n';
  assert.equal(parseFileDiffIntoHunks(diff), null);
});

test('parseFileDiffIntoHunks splits a single-hunk diff into header + one hunk', () => {
  const diff = [
    'diff --git a/file.txt b/file.txt',
    'index 123..456 100644',
    '--- a/file.txt',
    '+++ b/file.txt',
    '@@ -1,2 +1,2 @@',
    '-old line',
    '+new line',
    ' context',
  ].join('\n');

  const result = parseFileDiffIntoHunks(diff);
  assert.ok(result);
  assert.equal(result.hunks.length, 1);
  assert.match(result.header, /^diff --git/);
  assert.match(result.hunks[0], /^@@ -1,2 \+1,2 @@/);
});

test('parseFileDiffIntoHunks splits a multi-hunk diff into separate hunks', () => {
  const diff = [
    'diff --git a/file.txt b/file.txt',
    'index 123..456 100644',
    '--- a/file.txt',
    '+++ b/file.txt',
    '@@ -1,2 +1,2 @@',
    '-old line one',
    '+new line one',
    '@@ -10,2 +10,2 @@',
    '-old line two',
    '+new line two',
  ].join('\n');

  const result = parseFileDiffIntoHunks(diff);
  assert.equal(result.hunks.length, 2);
  assert.match(result.hunks[0], /old line one/);
  assert.match(result.hunks[1], /old line two/);
});

// ---- release-notes git helpers (run against a throwaway temp repo) ----
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveCommit, getLastTag, getBaseTag, getReleaseCommits, getReleaseNotesDiff } from '../src/git.mjs';

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'oco-rn-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  const commit = (file, content, msg) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), content);
    git('add', '-A');
    git('commit', '-q', '-m', msg);
  };
  return { dir, git, commit };
}

test('release-notes git helpers: tags, commits and filtered diff', async () => {
  const { dir, git, commit } = makeRepo();
  const prevCwd = process.cwd();
  try {
    commit('a.txt', '1', 'feat: first');
    git('tag', 'v1');
    commit('b.txt', 'x', 'feat: add b');
    commit('pnpm-lock.yaml', 'lock', 'chore: lock');
    commit('test/a.test.mjs', 't', 'test: add test');
    commit('.github/ci.yml', 'ci', 'ci: add ci');
    process.chdir(dir);

    assert.equal(resolveCommit('v1')?.length, 40);
    assert.equal(resolveCommit('nope'), null);
    assert.equal(resolveCommit('--output=x'), null);

    assert.equal(getLastTag('HEAD'), 'v1');
    assert.equal(getBaseTag('HEAD'), 'v1');

    const commits = getReleaseCommits('v1', 'HEAD');
    assert.deepEqual(
      commits.map((c) => c.subject),
      ['ci: add ci', 'test: add test', 'chore: lock', 'feat: add b']
    );

    const diff = getReleaseNotesDiff('v1', 'HEAD');
    assert.match(diff, /b\.txt/);
    assert.doesNotMatch(diff, /pnpm-lock|a\.test\.mjs|ci\.yml/);

    // HEAD exactly on a tag → falls back to the previous tag (none here → null)
    git('tag', 'v2');
    assert.equal(getBaseTag('HEAD'), 'v1');
    assert.equal(getBaseTag('v1'), null);

    // isTag: tags only, not branches/SHAs; getLastTag('<tag>^') finds the previous release
    const { isTag } = await import('../src/git.mjs');
    assert.equal(isTag('v2'), true);
    assert.equal(isTag('nope'), false);
    assert.equal(isTag('HEAD'), false);
    assert.equal(getLastTag('v2^'), 'v1');
  } finally {
    process.chdir(prevCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('listCommitShas / getCommitMessage / getCommitDiff read a commit range', async () => {
  const { listCommitShas, getCommitMessage, getCommitDiff } = await import('../src/git.mjs');
  const { dir, git, commit } = makeRepo();
  const prevCwd = process.cwd();
  try {
    commit('a.txt', '1', 'feat: first');
    git('tag', 'base');
    commit('b.txt', 'x', 'feat: add b');
    commit('c.txt', 'y', 'fix: add c');
    process.chdir(dir);

    const shas = listCommitShas('base', 'HEAD');
    assert.equal(shas.length, 2);
    assert.equal(getCommitMessage(shas[0]), 'feat: add b'); // oldest first
    assert.equal(getCommitMessage(shas[1]), 'fix: add c');
    assert.match(getCommitDiff(shas[0]), /b\.txt/);
    assert.doesNotMatch(getCommitDiff(shas[0]), /c\.txt/);
  } finally {
    process.chdir(prevCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('getCurrentBranch / getDefaultBranch / getBranchDiff in a throwaway repo', async () => {
  const { getCurrentBranch, getDefaultBranch, getBranchDiff } = await import('../src/git.mjs');
  const { dir, git, commit } = makeRepo();
  const prevCwd = process.cwd();
  try {
    git('checkout', '-q', '-b', 'main');
    commit('a.txt', '1', 'feat: first');
    git('checkout', '-q', '-b', 'feat/x');
    commit('b.txt', 'x', 'feat: add b');
    commit('pnpm-lock.yaml', 'lock', 'chore: lock');
    process.chdir(dir);

    assert.equal(getCurrentBranch(), 'feat/x');
    assert.equal(getDefaultBranch(), 'main'); // no origin/HEAD → falls back to a local main
    const diff = getBranchDiff('main', 'HEAD');
    assert.match(diff, /b\.txt/);
    assert.doesNotMatch(diff, /pnpm-lock/);
  } finally {
    process.chdir(prevCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('changelog from real tags: unreleased first, then every tag newest to oldest with its own commits', async () => {
  const { listVersionTags, getCommitsDetailed } = await import('../src/git.mjs');
  const { buildChangelogSections } = await import('../src/modes/changelog.mjs');
  const { dir, git, commit } = makeRepo();
  const prevCwd = process.cwd();
  try {
    commit('a.txt', '1', '✨ feat: first');
    git('tag', '-a', '1.0.0', '-m', '1.0.0');
    commit('b.txt', '2', '🐛 fix: second');
    git('tag', 'v1.1.0'); // lightweight, "v" prefix
    git('tag', 'nightly'); // not semver: ignored
    commit('c.txt', '3', '✨ feat(api): third');
    commit('d.txt', '4', '🔧 chore: fourth');
    process.chdir(dir);

    const tags = listVersionTags('HEAD');
    assert.deepEqual(
      tags.map((t) => t.tag),
      ['v1.1.0', '1.0.0']
    );
    assert.match(tags[0].date, /^\d{4}-\d{2}-\d{2}$/);

    const sections = buildChangelogSections({
      tags,
      commitsFor: (base, tag) => getCommitsDetailed(base, tag ?? 'HEAD'),
      today: '2026-11-26',
    });
    assert.deepEqual(
      sections.map((s) => s.version),
      [null, '1.1.0', '1.0.0']
    );
    assert.match(sections[0].markdown, /^## \[Unreleased\]/);
    assert.match(sections[0].markdown, /third/);
    assert.doesNotMatch(sections[0].markdown, /fourth/); // chore hidden by default
    assert.match(sections[1].markdown, /second/);
    assert.doesNotMatch(sections[1].markdown, /first|third/);
    assert.match(sections[2].markdown, /first/);

    // --from limits history to what came after that ref (here: only changes after 1.0.0)
    const fromSections = buildChangelogSections({
      tags,
      from: '1.0.0',
      commitsFor: (base, tag) => getCommitsDetailed(base, tag ?? 'HEAD'),
      today: '2026-11-26',
    });
    assert.deepEqual(
      fromSections.map((s) => s.version),
      [null, '1.1.0']
    );
    assert.doesNotMatch(fromSections.map((s) => s.markdown).join('\n'), /first/);

    // with no tags at all, everything is unreleased
    const none = buildChangelogSections({
      tags: [],
      commitsFor: (base, tag) => getCommitsDetailed(base, tag ?? 'HEAD'),
      today: 'd',
    });
    assert.equal(none.length, 1);
    assert.match(none[0].markdown, /first/);
  } finally {
    process.chdir(prevCwd);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('extractPathsFromFileDiff returns both sides of a rename', async () => {
  const { extractPathsFromFileDiff } = await import('../src/git.mjs');
  assert.deepEqual(extractPathsFromFileDiff('diff --git a/src/a.ts b/docs/a.ts\n'), {
    oldPath: 'src/a.ts',
    newPath: 'docs/a.ts',
  });
  assert.equal(extractPathsFromFileDiff('nope'), null);
});

test('extractPathsFromFileDiff handles " b/" inside a file name and rename records', async () => {
  const { extractPathsFromFileDiff } = await import('../src/git.mjs');
  assert.deepEqual(extractPathsFromFileDiff('diff --git a/docs/part b/guide.md b/docs/part b/guide.md\n--- a/x\n'), {
    oldPath: 'docs/part b/guide.md',
    newPath: 'docs/part b/guide.md',
  });
  const rename =
    'diff --git a/src/a b/x.ts b/docs/a b/x.ts\nsimilarity index 90%\nrename from src/a b/x.ts\nrename to docs/a b/x.ts\n';
  assert.deepEqual(extractPathsFromFileDiff(rename), { oldPath: 'src/a b/x.ts', newPath: 'docs/a b/x.ts' });
});
