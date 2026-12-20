import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pickTemplatePath, findPullRequestTemplate } from '../src/pr-template.mjs';
import { buildPullRequestPrompt } from '../src/prompts.mjs';
import { parsePullRequest, formatTemplatedPullRequestBody } from '../src/parsing.mjs';

test('pickTemplatePath: .github beats root beats docs, any case and extension', () => {
  assert.equal(
    pickTemplatePath(['README.md', 'docs/pull_request_template.md', 'pull_request_template.md']).path,
    'pull_request_template.md'
  );
  assert.equal(
    pickTemplatePath(['pull_request_template.md', '.github/PULL_REQUEST_TEMPLATE.md']).path,
    '.github/PULL_REQUEST_TEMPLATE.md'
  );
  assert.equal(pickTemplatePath(['docs/pull_request_template.txt']).path, 'docs/pull_request_template.txt');
  assert.equal(pickTemplatePath(['.github/pull_request_template']).path, '.github/pull_request_template');
});

test('pickTemplatePath: a single file wins over a folder; a folder yields the first file and the rest', () => {
  assert.equal(
    pickTemplatePath(['.github/PULL_REQUEST_TEMPLATE/b.md', 'docs/pull_request_template.md']).path,
    'docs/pull_request_template.md'
  );
  const folder = pickTemplatePath([
    '.github/PULL_REQUEST_TEMPLATE/feature.md',
    '.github/PULL_REQUEST_TEMPLATE/bug.md',
    '.github/PULL_REQUEST_TEMPLATE/notes.png',
  ]);
  assert.equal(folder.path, '.github/PULL_REQUEST_TEMPLATE/bug.md');
  assert.deepEqual(folder.others, ['.github/PULL_REQUEST_TEMPLATE/feature.md']);
});

test('pickTemplatePath: unrelated files and deeper folders are ignored', () => {
  assert.equal(
    pickTemplatePath(['src/pull_request_template.md', '.github/workflows/ci.yml', '.github/ISSUE_TEMPLATE/bug.md']),
    null
  );
  assert.equal(pickTemplatePath([]), null);
});

test('findPullRequestTemplate reads the checkout, then falls back to the base branch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-prt-'));
  const cwd = process.cwd();
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  try {
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@example.com');
    git('config', 'user.name', 't');
    git('config', 'commit.gpgsign', 'false');
    process.chdir(dir);
    assert.equal(findPullRequestTemplate(), null);

    fs.mkdirSync(path.join(dir, '.github'));
    fs.writeFileSync(path.join(dir, '.github', 'pull_request_template.md'), '## What\r\n\r\n- [ ] tests\r\n');
    git('add', '.');
    git('commit', '-q', '-m', 'add template');

    const found = findPullRequestTemplate();
    assert.equal(found.path, '.github/pull_request_template.md');
    assert.equal(found.content, '## What\n\n- [ ] tests');

    // Branch without the template: the base branch's copy is used.
    git('checkout', '-q', '-b', 'feature');
    git('rm', '-q', '-r', '.github');
    git('commit', '-q', '-m', 'drop template');
    assert.equal(findPullRequestTemplate(), null);
    assert.equal(findPullRequestTemplate('main').content, '## What\n\n- [ ] tests');
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildPullRequestPrompt: template switches the shape to a single body field', () => {
  const plain = buildPullRequestPrompt({ commitsText: 'c', diff: 'd' });
  assert.match(plain, /"summary"/);
  assert.doesNotMatch(plain, /TEMPLATE/);

  const withTemplate = buildPullRequestPrompt({ commitsText: 'c', diff: 'd', template: '## What\n- [ ] tests' });
  assert.match(withTemplate, /"body"/);
  assert.doesNotMatch(withTemplate, /"summary"/);
  assert.match(withTemplate, /<<<TEMPLATE\n## What\n- \[ \] tests\nTEMPLATE>>>/);
});

test('parsePullRequest keeps a body; formatTemplatedPullRequestBody adds breaking + footer once', () => {
  const pr = parsePullRequest(JSON.stringify({ title: 'feat: x', body: '## What\n\nstuff\n' }));
  assert.equal(pr.body, '## What\n\nstuff');
  assert.equal(parsePullRequest('{"title":"feat: x"}').body, '');

  const out = formatTemplatedPullRequestBody({ body: pr.body, breaking: ['API changed'], footer: 'Refs: ABC-1' });
  assert.equal(out, '## What\n\nstuff\n\n## ⚠️ Breaking changes\n\n- API changed\n\nRefs: ABC-1');

  const already = formatTemplatedPullRequestBody({ body: '## Breaking changes\n\nyes', breaking: ['API changed'] });
  assert.equal(already, '## Breaking changes\n\nyes');
});
