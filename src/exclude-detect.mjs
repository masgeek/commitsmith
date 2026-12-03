import { DEFAULT_BREAKING_EXCLUDE, isAnalyzed } from './exclude.mjs';

/** Extensions that carry code or an API contract — what breaking-change detection is worth running on. */
const SOURCE_EXTENSIONS = new Set([
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.mts',
  '.cts',
  '.tsx',
  '.vue',
  '.svelte',
  '.astro',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.kt',
  '.kts',
  '.scala',
  '.cs',
  '.fs',
  '.php',
  '.swift',
  '.dart',
  '.c',
  '.cc',
  '.cpp',
  '.h',
  '.hpp',
  '.m',
  '.mm',
  '.lua',
  '.ex',
  '.exs',
  '.clj',
  '.sh',
  '.ps1',
  '.proto',
  '.graphql',
  '.gql',
  '.sql',
  '.prisma',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
]);

/** Folders that usually hold things consumers don't depend on. Checked in this order for display. */
const FOLDER_CANDIDATES = [
  ['test', 'tests, not shipped'],
  ['tests', 'tests, not shipped'],
  ['__tests__', 'tests, not shipped'],
  ['spec', 'tests, not shipped'],
  ['e2e', 'end-to-end tests'],
  ['docs', 'documentation'],
  ['examples', 'examples'],
  ['example', 'examples'],
  ['fixtures', 'test fixtures'],
  ['scripts', 'maintenance scripts'],
  ['dist', 'build output'],
  ['build', 'build output'],
  ['out', 'build output'],
  ['coverage', 'coverage reports'],
  ['vendor', 'vendored code'],
  ['third_party', 'vendored code'],
  ['generated', 'generated code'],
  ['__generated__', 'generated code'],
  ['.storybook', 'Storybook config'],
];

const extOf = (file) => {
  const base = file.split('/').pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i).toLowerCase() : '';
};

/**
 * Looks at the repo's tracked files and proposes breaking-detection filters:
 *   sourceExts  code/contract extensions present, most common first ([{ ext, count }])
 *   excludes    folders / name patterns present that rarely hold a public contract ([{ pattern, reason, count }])
 * Files the built-in default exclude list already skips are ignored for the counts. Pure.
 */
export function detectBreakingFilters(files) {
  const all = files.map((f) => f.replace(/\\/g, '/'));
  const considered = all.filter((f) => isAnalyzed(f, { exclude: [...DEFAULT_BREAKING_EXCLUDE] }));

  const counts = new Map();
  for (const f of considered) {
    const ext = extOf(f);
    if (SOURCE_EXTENSIONS.has(ext)) counts.set(ext, (counts.get(ext) ?? 0) + 1);
  }
  const sourceExts = [...counts]
    .map(([ext, count]) => ({ ext, count }))
    .sort((a, b) => b.count - a.count || a.ext.localeCompare(b.ext));

  const excludes = [];
  const seen = new Set();
  for (const [folder, reason] of FOLDER_CANDIDATES) {
    const prefix = `${folder}/`;
    const count = considered.filter((f) => f.startsWith(prefix) || f.includes(`/${prefix}`)).length;
    if (count > 0 && !seen.has(`${folder}/**`)) {
      seen.add(`${folder}/**`);
      // `folder/**` only covers the top level; as soon as one match is nested, `**/folder/**` (which also
      // matches the top level) is needed to skip them all.
      const nested = considered.some((f) => f.includes(`/${prefix}`));
      excludes.push({ pattern: nested ? `**/${folder}/**` : `${folder}/**`, reason, count });
    }
  }
  for (const kind of ['test', 'spec']) {
    const count = considered.filter((f) => new RegExp(`\\.${kind}\\.[^/]+$`).test(f)).length;
    if (count > 0) excludes.push({ pattern: `**/*.${kind}.*`, reason: 'test files next to the code', count });
  }
  const minified = considered.filter((f) => /\.min\.(js|css)$/.test(f)).length;
  if (minified > 0) excludes.push({ pattern: '**/*.min.*', reason: 'minified output', count: minified });
  return { sourceExts, excludes: excludes.filter((e) => e.count > 0) };
}
