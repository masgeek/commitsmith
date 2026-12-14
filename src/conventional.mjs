import semver from 'semver';
import { ALLOWED_TYPES, BREAKING_GITMOJI } from './constants.mjs';

// ---------------------------------------------------------------------------
// Commit header parsing
// ---------------------------------------------------------------------------

const HEADER = /^(\w+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/;

/**
 * Parses "[emoji ]type(scope)!: description" (the emoji is optional).
 * Returns { emoji, type, scope, bang, description } or null.
 */
export function parseCommitHeader(subject) {
  const s = String(subject ?? '').trim();
  let m = s.match(HEADER);
  let emoji = '';
  if (!m) {
    const withEmoji = s.match(/^(\S+)\s+(.*)$/);
    if (withEmoji) {
      m = withEmoji[2].match(HEADER);
      if (m) emoji = withEmoji[1];
    }
  }
  if (!m) return null;
  return { emoji, type: m[1], scope: m[2] ?? '', bang: Boolean(m[3]), description: m[4].trim() };
}

/** "BREAKING CHANGE: …" footer lines of a commit body. */
export function breakingNotesOf(body = '') {
  return [...String(body).matchAll(/^BREAKING[ -]CHANGE:\s*(.+)$/gim)].map((m) => m[1].trim());
}

/** Breaking = 💥 header, `type!:`, or a BREAKING CHANGE footer. */
export function isBreakingCommit({ subject = '', body = '' }) {
  return (
    Boolean(parseCommitHeader(subject)?.bang) ||
    subject.trimStart().startsWith(BREAKING_GITMOJI) ||
    breakingNotesOf(body).length > 0
  );
}

/** Normalizes a { sha, subject, body } commit for bump/changelog use. Unknown or unparsable types become "other". */
export function classifyCommit(commit) {
  const header = parseCommitHeader(commit.subject);
  const type = header && ALLOWED_TYPES.has(header.type) ? header.type : 'other';
  return {
    sha: commit.sha ?? '',
    type,
    scope: header?.scope ?? '',
    description: header ? header.description : String(commit.subject ?? '').trim(),
    breaking: isBreakingCommit(commit),
    notes: breakingNotesOf(commit.body),
  };
}

// ---------------------------------------------------------------------------
// Semver bump
// ---------------------------------------------------------------------------

const LEVEL_RANK = { none: 0, patch: 1, minor: 2, major: 3 };
const MINOR_TYPES = new Set(['feat', 'accessibility', 'removal']);
const PATCH_TYPES = new Set(['fix', 'perf', 'security', 'refactor', 'build', 'other']);

/** Bump level a single classified commit calls for. */
export function bumpLevelOf(classified) {
  if (classified.breaking) return 'major';
  if (MINOR_TYPES.has(classified.type)) return 'minor';
  if (PATCH_TYPES.has(classified.type)) return 'patch';
  return 'none'; // docs, style, test, ci, chore
}

/**
 * Highest bump level across commits ({ sha, subject, body }[]) plus the
 * commits that drove it: major for breaking changes, minor for features,
 * patch for fixes and other code changes, none when only docs/test/ci/chore.
 */
export function computeBump(commits) {
  let level = 'none';
  const classified = commits.map((c) => ({ ...classifyCommit(c), level: 'none' }));
  for (const c of classified) {
    c.level = bumpLevelOf(c);
    if (LEVEL_RANK[c.level] > LEVEL_RANK[level]) level = c.level;
  }
  return { level, reasons: level === 'none' ? [] : classified.filter((c) => c.level === level) };
}

/**
 * Splits a tag such as "v1.2.3", "1.2.3" or "1.0.0-beta.1" into { prefix, version } using
 * semver's parser, or null when it isn't a valid semantic version.
 */
export function parseVersionTag(tag) {
  const s = String(tag ?? '').trim();
  const v = semver.parse(s);
  return v ? { prefix: s.startsWith('v') ? 'v' : '', version: v.version } : null;
}

/**
 * Applies a bump level (major | minor | patch) with semver.inc; any other level
 * returns the version unchanged. Null for an invalid version. A prerelease
 * graduates the way semver defines it (1.2.3-beta.1 + patch → 1.2.3).
 */
export function bumpVersion(version, level) {
  const v = semver.valid(version);
  if (!v) return null;
  return ['major', 'minor', 'patch'].includes(level) ? semver.inc(v, level) : v;
}

// ---------------------------------------------------------------------------
// Changelog
// ---------------------------------------------------------------------------

const SECTIONS = [
  ['feat', '✨ Features'],
  ['fix', '🐛 Bug fixes'],
  ['perf', '⚡ Performance'],
  ['security', '🔒 Security'],
  ['accessibility', '♿ Accessibility'],
  ['removal', '🗑️ Removed'],
  ['refactor', '♻️ Refactoring'],
  ['docs', '📝 Documentation'],
  ['build', '🛠️ Build'],
  ['ci', '👷 CI'],
  ['test', '✅ Tests'],
  ['style', '🎨 Style'],
  ['chore', '🔧 Chores'],
  ['other', 'Other changes'],
];
const HIDDEN_BY_DEFAULT = new Set(['ci', 'test', 'style', 'chore']);

const refsOf = (shas) => (shas.length > 0 ? ` (${shas.map((s) => s.slice(0, 7)).join(', ')})` : '');

const entry = (c, withSha = true) => {
  // Related commits of one scope: the scope on one line, each change as its own sub-bullet.
  if (c.parts?.length > 1) {
    return [`- **${c.scope}:**`, ...c.parts.map((p) => `  - ${p.description}${withSha ? refsOf(p.shas) : ''}`)].join(
      '\n'
    );
  }
  const shas = c.shas?.length ? c.shas : c.sha ? [c.sha] : [];
  const refs = withSha && shas.length > 0 ? ` (${shas.map((s) => s.slice(0, 7)).join(', ')})` : '';
  return `- ${c.scope ? `**${c.scope}:** ` : ''}${c.description}${refs}`;
};

/** The entries a section would list: not hidden by default (unless `all`) — breaking ones always. */
export function visibleForChangelog(items, all = false) {
  return items.filter((c) => all || c.breaking || !HIDDEN_BY_DEFAULT.has(c.type));
}

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'add', 'adds', 'fix', 'fixes', 'update', 'use']);
const words = (text) =>
  new Set(
    String(text)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
  );

/** Breaking-change notes without repeats (ignoring case, spacing and a trailing period). */
export function uniqueNotes(notes) {
  const seen = new Set();
  return notes.filter((n) => {
    const k = String(n).toLowerCase().replace(/\s+/g, ' ').replace(/[.]+$/, '').trim();
    return k && !seen.has(k) && seen.add(k);
  });
}

/** Whether two descriptions are about the same thing (shared words, ignoring filler). */
export function similarDescriptions(a, b) {
  const x = words(a);
  const y = words(b);
  if (x.size === 0 || y.size === 0) return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  if (shared < Math.min(2, x.size, y.size)) return false;
  return shared / Math.min(x.size, y.size) >= 0.75 || shared / (x.size + y.size - shared) >= 0.6;
}

/** Same scope and type, different wording, but the same topic: two shared words, or one long one ("settings"). */
export function relatedDescriptions(a, b) {
  const y = words(b);
  const shared = [...words(a)].filter((w) => y.has(w));
  return shared.length >= 2 || shared.some((w) => w.length >= 7);
}

/**
 * Merges entries of the same type and scope whose descriptions are about the same thing into one
 * entry that lists every commit. Order is kept (first occurrence wins); breaking is sticky.
 */
export function combineSimilar(items) {
  const out = [];
  for (const c of items) {
    const shas = c.shas?.length ? c.shas : c.sha ? [c.sha] : [];
    const same = (o) =>
      o.type === c.type && o.scope.toLowerCase() === c.scope.toLowerCase() && o.breaking === c.breaking;
    const duplicate = out.find((o) => same(o) && similarDescriptions(o.description, c.description));
    // Related but worded differently (one scope, one topic): keep both phrases on one line.
    const related = duplicate
      ? null
      : out.find(
          (o) =>
            same(o) &&
            c.scope &&
            !c.breaking &&
            relatedDescriptions(o.description, c.description) &&
            o.description.length + c.description.length < 200
        );
    const into = duplicate ?? related;
    if (!into) {
      out.push({ ...c, shas: [...shas], notes: [...(c.notes ?? [])] });
      continue;
    }
    if (related) {
      into.parts ??= [{ description: into.description, shas: [...into.shas] }];
      into.parts.push({ description: c.description, shas: [...shas] });
    } else if (into.parts) {
      const part = into.parts.find((p) => similarDescriptions(p.description, c.description)) ?? into.parts[0];
      for (const sha of shas) if (!part.shas.includes(sha)) part.shas.push(sha);
    } else if (c.description.length > into.description.length) {
      into.description = c.description;
    }
    for (const sha of shas) if (!into.shas.includes(sha)) into.shas.push(sha);
    into.notes = uniqueNotes([...into.notes, ...(c.notes ?? [])]);
  }
  return out;
}

/**
 * Markdown changelog section for a release: breaking changes first (with their
 * footers), then commits grouped by type. ci/test/style/chore are hidden
 * unless `all`. `version` null renders "[Unreleased]".
 */
/**
 * Commits that only maintain the changelog or cut a release (`chore(release): v1.2.0`,
 * `docs(changelog): update`, "update CHANGELOG.md"). They describe the file itself, not a
 * change to the project, so they never appear in generated sections, even with --all.
 */
export function isChangelogBookkeeping(classified) {
  if (classified.breaking) return false;
  if (classified.scope === 'release' && classified.type === 'chore') return true;
  if (/^changelog$/i.test(classified.scope)) return true;
  return /^(?:update|refresh|regenerate|rebuild|sync|add|generate)\s+(?:the\s+)?(?:change\s?log|changelog\.md)\b/i.test(
    classified.description
  );
}

export function formatChangelogSection({ version, date, commits, all = false, combine = false, entries = null }) {
  // `entries` are ready-made (already combined or rewritten by the model); otherwise classify the commits.
  let classified = entries ?? commits.map(classifyCommit).filter((c) => !isChangelogBookkeeping(c));
  if (combine && !entries) classified = combineSimilar(classified);
  const lines = [version ? `## [${version}] - ${date}` : '## [Unreleased]'];

  const breaking = classified.filter((c) => c.breaking);
  if (breaking.length > 0) {
    lines.push('', '### ⚠️ BREAKING CHANGES', '');
    for (const c of breaking)
      lines.push(c.notes.length > 0 ? `${entry(c, false)} — ${c.notes.join('; ')}` : entry(c, false));
  }

  let shown = breaking.length;
  for (const [type, title] of SECTIONS) {
    if (!all && HIDDEN_BY_DEFAULT.has(type)) continue;
    const group = classified.filter((c) => c.type === type);
    if (group.length === 0) continue;
    lines.push('', `### ${title}`, '', ...group.map((c) => entry(c)));
    shown += group.length;
  }
  if (shown === 0) lines.push('', '_No notable changes._');
  return lines.join('\n');
}

/** semver.compare: negative when a < b. Anything that is not a valid version compares as equal. */
export function compareVersions(a, b) {
  return semver.valid(a) && semver.valid(b) ? semver.compare(a, b) : 0;
}

/**
 * Newest-first release list from { tag, date }[] — valid semver tags only, sorted by
 * version (prereleases below their release), one entry per version (so "1.2.0" and "v1.2.0" don't both appear).
 */
export function sortVersionTags(tags) {
  const seen = new Set();
  return tags
    .map((t) => ({ ...t, version: parseVersionTag(t.tag)?.version }))
    .filter((t) => t.version && !seen.has(t.version) && seen.add(t.version))
    .sort((a, b) => compareVersions(b.version, a.version));
}

/**
 * Commit range for every release in a newest-first tag list: each tag's
 * changes are everything since the next older tag. The oldest one starts at
 * `oldestBase` (the --from ref), or the start of history when null.
 */
export function buildReleaseRanges(tags, oldestBase = null) {
  return tags.map((t, i) => ({ ...t, base: i + 1 < tags.length ? tags[i + 1].tag : oldestBase }));
}

const CHANGELOG_HEADER = '# Changelog\n\nAll notable changes to this project are documented in this file.\n';

/** A whole changelog from sections ({ version, markdown }[], newest first), with the title. */
export function renderChangelog(sections) {
  return CHANGELOG_HEADER + '\n' + sections.map((s) => s.markdown).join('\n\n') + '\n';
}

const blockKey = (heading) => {
  const m = heading.match(/^## \[([^\]]+)\]/);
  if (!m) return null;
  return /^unreleased$/i.test(m[1]) ? 'unreleased' : m[1];
};

/**
 * Merges generated sections ({ version, markdown, unreleased }[], newest
 * first) into an existing CHANGELOG without clobbering it:
 *  - the Unreleased section is refreshed (or added at the top); when it is
 *    labelled with a version (--release-version) it replaces [Unreleased];
 *  - a release that is already in the file is left exactly as written;
 *  - a release that is missing is inserted where its version belongs.
 * Text before the first release (title, intro) is preserved, and CRLF files stay CRLF.
 */
export function mergeChangelogSections(existing, sections) {
  const crlf = typeof existing === 'string' && existing.includes('\r\n');
  const text = (existing ?? '').replace(/\r\n/g, '\n');
  if (!text.trim()) return renderChangelog(sections);

  const parts = text.split(/^(?=## )/m);
  const preamble = parts[0].startsWith('## ') ? '' : parts.shift();
  const blocks = parts.map((p) => ({ key: blockKey(p.split('\n')[0]), text: p.replace(/\s+$/, '') }));

  for (const s of sections) {
    const md = s.markdown.replace(/\s+$/, '');
    if (s.unreleased) {
      const labelled = Boolean(s.version);
      const key = labelled ? s.version : 'unreleased';
      if (labelled) {
        const old = blocks.findIndex((b) => b.key === 'unreleased');
        if (old !== -1) blocks.splice(old, 1);
      }
      const at = blocks.findIndex((b) => b.key === key);
      if (at !== -1) blocks[at] = { key, text: md };
      else blocks.unshift({ key, text: md });
      continue;
    }
    if (blocks.some((b) => b.key === s.version)) continue; // already written — keep manual edits
    const before = blocks.findIndex((b) => b.key && b.key !== 'unreleased' && compareVersions(b.key, s.version) < 0);
    blocks.splice(before === -1 ? blocks.length : before, 0, { key: s.version, text: md });
  }

  const body = blocks.map((b) => b.text).join('\n\n');
  const result = preamble.trim() ? preamble.replace(/\s+$/, '') + '\n\n' + body + '\n' : body + '\n';
  return crlf ? result.replace(/\n/g, '\r\n') : result;
}

// ---------------------------------------------------------------------------
// Commit-message lint (offline; used by the commit-msg hook)
// ---------------------------------------------------------------------------

/** Auto-generated messages git creates itself; never linted. */
const EXEMPT = /^(Merge |Revert |fixup! |squash! |amend! )/;

/**
 * Rule violations for a commit message (empty = fine). Comment lines (`# …`)
 * are ignored like git does. `rules` (from rules.mjs, all optional):
 * maxSubjectLength, allowedTypes, scopes, requireScope.
 */
export function lintCommitMessage(message, rules = {}) {
  const { maxSubjectLength = 72, allowedTypes = [], scopes = [], requireScope = false } = rules;
  const subject =
    String(message ?? '')
      .split('\n')
      .find((l) => l.trim() && !l.startsWith('#'))
      ?.trim() ?? '';
  if (!subject) return ['The commit message is empty.'];
  if (EXEMPT.test(subject)) return [];

  const issues = [];
  const header = parseCommitHeader(subject);
  if (!header) {
    issues.push('The first line must look like "[emoji ]type(scope): subject", e.g. "✨ feat(cli): add --pr".');
  } else {
    if (!ALLOWED_TYPES.has(header.type)) {
      issues.push(`Unknown type "${header.type}". Use one of: ${[...ALLOWED_TYPES].join(', ')}.`);
    } else if (allowedTypes.length > 0 && !allowedTypes.includes(header.type)) {
      issues.push(`Type "${header.type}" is not allowed in this project. Use one of: ${allowedTypes.join(', ')}.`);
    }
    if (!header.description) issues.push('The subject after the colon is empty.');
    if (scopes.length > 0 && header.scope && !scopes.includes(header.scope.toLowerCase())) {
      issues.push(`Scope "${header.scope}" is not allowed. Use one of: ${scopes.join(', ')}.`);
    }
    if (requireScope && !header.scope) {
      issues.push(
        `A scope is required: "type(scope): subject"${scopes.length > 0 ? ` with scope one of: ${scopes.join(', ')}` : ''}.`
      );
    }
  }
  if (subject.length > maxSubjectLength) {
    issues.push(`The first line is ${subject.length} characters; keep it under ${maxSubjectLength}.`);
  }
  return issues;
}
