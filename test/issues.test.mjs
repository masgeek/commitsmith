import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findIssueRefs, issueLines, findIssueSection, missingIssueLines } from '../src/issues.mjs';
import { buildPullRequestPrompt } from '../src/prompts.mjs';
import { validateFlags } from '../src/flag-validation.mjs';

const c = (subject, body = '') => ({ subject, body });

test('findIssueRefs: closing keywords close, other mentions and the branch only reference', () => {
  const got = findIssueRefs({
    branch: 'feature/42-add-thing',
    commits: [c('✨ feat: add thing', 'Fixes #7\n\nSee also #9'), c('fix: other', 'closes: #3 and resolved #5')],
  });
  assert.deepEqual(got, { closes: [3, 5, 7], refs: [9, 42] });
  assert.deepEqual(issueLines(got), ['Closes #3', 'Closes #5', 'Closes #7', 'Refs #9', 'Refs #42']);
});

test('findIssueRefs: branch patterns, squash-PR suffixes, and nothing found', () => {
  assert.deepEqual(findIssueRefs({ branch: 'fix/issue-12-crash' }).refs, [12]);
  assert.deepEqual(findIssueRefs({ branch: 'gh-8' }).refs, [8]);
  assert.deepEqual(findIssueRefs({ branch: '15-docs' }).refs, [15]);
  assert.deepEqual(findIssueRefs({ branch: 'release/2026' }).refs, []);
  // "(#60)" is a PR number; a closed issue is not repeated as a reference.
  assert.deepEqual(findIssueRefs({ commits: [c('fix: x (#60)', 'Closes #4\n#4')] }), { closes: [4], refs: [] });
  assert.deepEqual(findIssueRefs({ branch: 'feat/pr-template', commits: [c('feat: x')] }), { closes: [], refs: [] });
});

test('findIssueSection finds headings and prompt lines, ignores unrelated headings', () => {
  assert.equal(findIssueSection('## What\n\n## Related issues\n\n'), 'Related issues');
  assert.equal(findIssueSection('## What\n\nCloses #\n'), 'Closes #');
  assert.equal(findIssueSection('- Fixes # (issue number)'), '- Fixes # (issue number)');
  assert.equal(findIssueSection('## Issues\n'), 'Issues');
  assert.equal(findIssueSection('## Linked tickets'), 'Linked tickets');
  assert.equal(findIssueSection('## Summary\n\n## Known issues with this approach\n\n## Test plan'), null);
});

test('missingIssueLines reports only the issues the body does not mention', () => {
  const lines = ['Closes #7', 'Refs #9'];
  assert.deepEqual(missingIssueLines('## Issues\n\nCloses #7', lines), ['Refs #9']);
  assert.deepEqual(missingIssueLines('', lines), lines);
  assert.deepEqual(missingIssueLines('see #70 and org/repo#9', lines), lines);
});

test('buildPullRequestPrompt names the issue section only for a template that has one', () => {
  const base = { commitsText: 'c', diff: 'd', issues: ['Closes #7'] };
  const withSection = buildPullRequestPrompt({ ...base, template: '## Issues', issueSection: 'Issues' });
  assert.match(withSection, /Closes #7/);
  assert.match(withSection, /issue section \("Issues"\)/);
  assert.doesNotMatch(buildPullRequestPrompt({ ...base, template: '## What' }), /Closes #7/);
  assert.doesNotMatch(buildPullRequestPrompt(base), /Closes #7/);
});

test('--no-link-issues is only valid with --pr', () => {
  assert.deepEqual(validateFlags(['--pr', '--no-link-issues']), []);
  assert.notDeepEqual(validateFlags(['--no-link-issues']), []);
});
