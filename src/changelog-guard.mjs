import path from 'node:path';

/** CHANGELOG, CHANGELOG, CHANGELOG.md, changelog.txt … (docs formats only, so src/changelog.mjs is code) in any folder (case-insensitive). */
export function isChangelogFile(file) {
  return /^changelog(\.(md|markdown|mdx|txt|rst|adoc))?$/i.test(
    path.posix.basename(String(file).replaceAll('\\', '/'))
  );
}

/** Splits files into the changelog files and everything else. */
export function partitionChangelog(files) {
  const changelog = [];
  const rest = [];
  for (const f of files) (isChangelogFile(f) ? changelog : rest).push(f);
  return { changelog, rest };
}

/** The error text when a commit would mix a changelog with other files, else null. */
export function changelogMixProblem(files) {
  const { changelog, rest } = partitionChangelog(files);
  if (changelog.length === 0 || rest.length === 0) return null;
  return `${changelog.join(', ')} must be committed on its own, not together with ${rest.length} other file(s). Commit it separately (commitsmith does this automatically).`;
}
