import { splitFileDiffs, extractPathsFromFileDiff } from './git.mjs';

/** Paths never sent to breaking-change detection unless the config says otherwise (CI workflows can't break API consumers). */
export const DEFAULT_BREAKING_EXCLUDE = Object.freeze([
  '.github/**',
  // docs
  '.md',
  '.mdx',
  '.txt',
  '.rst',
  '.adoc',
  // images, fonts, media, documents
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.svg',
  '.pdf',
  '.woff',
  '.woff2',
  '.ttf',
  '.mp4',
  // lockfiles, source maps, snapshots, logs
  '.lock',
  'pnpm-lock.yaml',
  'package-lock.json',
  '.map',
  '.snap',
  '.log',
]);

/** Accepts an array or a comma-separated string; returns trimmed, non-empty strings (null when the input is not a list). */
export function normalizeList(value) {
  if (value === undefined || value === null || value === '') return null;
  const items = Array.isArray(value) ? value : String(value).split(',');
  if (!items.every((i) => typeof i === 'string')) return null;
  return items.map((i) => i.trim()).filter(Boolean);
}

/**
 * One pattern → RegExp over forward-slash paths.
 *   ".mjs" / ".d.ts"   extension (leading dot, no slash or wildcard) → any file ending so
 *   "docs/"            directory prefix
 *   "*.md"             no slash → matched against the file name anywhere
 *   "src/**" / "a/*.js" glob: ** crosses folders, * and ? stay inside one
 */
export function patternToRegExp(pattern) {
  let p = String(pattern).trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (/^\.[^/*?]+$/.test(p)) p = `*${p}`;
  if (p.endsWith('/')) p += '**';
  const anchored = p.includes('/');
  let re = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '*') {
      if (p[i + 1] === '*') {
        i++;
        if (p[i + 1] === '/') {
          i++;
          re += '(?:.*/)?';
        } else re += '.*';
      } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(anchored ? `^${re}$` : `(?:^|/)${re}$`);
}

export function matchesAny(path, patterns) {
  const file = String(path).replace(/\\/g, '/');
  return patterns.some((p) => patternToRegExp(p).test(file));
}

/** Pure: is this path analyzed for breaking changes? Include (when non-empty) must match; exclude must not. */
export function isAnalyzed(path, { include = [], exclude = [] } = {}) {
  if (include.length > 0 && !matchesAny(path, include)) return false;
  return !matchesAny(path, exclude);
}

/** Drops filtered files from a unified diff. Returns { diff, excluded: paths[] }. Files with no parseable path are kept. */
export function filterDiffByFiles(diffText, filter) {
  const { include = [], exclude = [] } = filter ?? {};
  if (!diffText || (include.length === 0 && exclude.length === 0)) return { diff: diffText, excluded: [] };
  const kept = [];
  const excluded = [];
  for (const fileDiff of splitFileDiffs(diffText)) {
    const paths = extractPathsFromFileDiff(fileDiff);
    // A rename is kept when either side needs review (src/api.ts → docs/api.ts still breaks callers of the old path).
    const skip = paths && ![paths.oldPath, paths.newPath].some((p) => isAnalyzed(p, { include, exclude }));
    if (skip) excluded.push(paths.newPath);
    else kept.push(fileDiff);
  }
  return { diff: excluded.length === 0 ? diffText : kept.join(''), excluded };
}

/** Prompt note so the classification pass also ignores filtered paths (empty when nothing is filtered). */
export function filterPromptLine({ include = [], exclude = [] } = {}) {
  const parts = [];
  if (include.length > 0) parts.push(`only files matching ${include.join(', ')} can be breaking`);
  if (exclude.length > 0) parts.push(`ignore files matching ${exclude.join(', ')}`);
  return parts.length ? `- For the breaking-change judgement: ${parts.join('; ')}.` : '';
}
