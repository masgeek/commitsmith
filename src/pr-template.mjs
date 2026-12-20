import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveCommit } from './git.mjs';

const QUIET = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 20 };
const MAX_TEMPLATE_CHARS = 8000;
// GitHub looks in the repository root, docs/ and .github/ (any case, .md or .txt).
const DIRS = ['.github', '', 'docs'];
const FILE_RE = /^pull_request_template(\.md|\.txt)?$/i;
const FOLDER_RE = /^pull_request_template$/i;
const FOLDER_FILE_RE = /\.(md|txt)$/i;

/**
 * Picks the PR template from repo-relative paths (forward slashes). A single
 * template file wins over a PULL_REQUEST_TEMPLATE/ folder; folders hold several
 * templates, of which the first by name is used. Returns { path, others[] } or null.
 */
export function pickTemplatePath(paths) {
  const sorted = [...paths].sort((a, b) => a.localeCompare(b));
  for (const dir of DIRS) {
    const hit = sorted.find((p) => {
      const parts = p.split('/');
      return parts.slice(0, -1).join('/') === dir && FILE_RE.test(parts.at(-1));
    });
    if (hit) return { path: hit, others: [] };
  }
  for (const dir of DIRS) {
    const prefix = dir ? `${dir}/` : '';
    const inFolder = sorted.filter((p) => {
      if (!p.startsWith(prefix)) return false;
      const rest = p.slice(prefix.length).split('/');
      return rest.length === 2 && FOLDER_RE.test(rest[0]) && FOLDER_FILE_RE.test(rest[1]);
    });
    if (inFolder.length > 0) return { path: inFolder[0], others: inFolder.slice(1) };
  }
  return null;
}

function repoRoot() {
  try {
    return execFileSync('git', ['rev-parse', '--show-toplevel'], QUIET).trim() || null;
  } catch {
    return null;
  }
}

function listPaths(root, ref) {
  try {
    const args = ref ? ['ls-tree', '-r', '--name-only', ref] : ['ls-files'];
    return execFileSync('git', args, { ...QUIET, cwd: root })
      .split('\n')
      .filter(Boolean);
  } catch {
    return [];
  }
}

function readTemplate(root, ref, file) {
  try {
    return ref
      ? execFileSync('git', ['show', `${ref}:${file}`], { ...QUIET, cwd: root })
      : fs.readFileSync(path.join(root, file), 'utf8');
  } catch {
    return '';
  }
}

/**
 * Finds the repository's pull request template: the checkout first, then the
 * base branch (a template that only exists there is still what GitHub shows).
 * Returns { path, content, others[] } or null. Never throws.
 */
export function findPullRequestTemplate(baseRef = null) {
  const root = repoRoot();
  if (!root) return null;
  const refs = [null, baseRef && resolveCommit(baseRef) ? baseRef : null].filter((r, i) => i === 0 || r);
  for (const ref of refs) {
    const picked = pickTemplatePath(listPaths(root, ref));
    if (!picked) continue;
    const text = readTemplate(root, ref, picked.path).replace(/\r\n/g, '\n').trim();
    if (!text) continue;
    return {
      path: picked.path,
      others: picked.others,
      content: text.length > MAX_TEMPLATE_CHARS ? `${text.slice(0, MAX_TEMPLATE_CHARS)}\n…` : text,
    };
  }
  return null;
}
