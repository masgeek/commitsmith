// GitHub issue references for `--pr`: found in the branch name and commit messages,
// written as "Closes #N" / "Refs #N" lines, and matched against the repo's PR template.

const CLOSING_RE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s*:?\s+#(\d+)\b/gi;
// "(#60)" at the end of a subject is a squash-merged PR number, not an issue.
const TRAILING_PR_RE = /\(#\d+\)\s*$/;
const MENTION_RE = /(?:^|[^\w&/])#(\d+)\b/g;
// feature/123-title, fix/issue-123-title, gh-123, 123-title, issue_123
const BRANCH_RES = [/(?:^|[/_-])(?:issues?|gh)[-_]?(\d+)(?=$|[/_-])/i, /(?:^|\/)(\d+)(?=[-_])/];

/**
 * Issue numbers behind a pull request: { closes: number[], refs: number[] }, both
 * ascending. Only an explicit closing keyword ("fixes #12") in a commit closes an
 * issue; a number in the branch name or a plain "#12" mention is a reference.
 */
export function findIssueRefs({ branch = '', commits = [] } = {}) {
  const closes = new Set();
  const refs = new Set();

  for (const { subject = '', body = '' } of commits) {
    const text = `${subject}\n${body}`;
    for (const m of text.matchAll(CLOSING_RE)) closes.add(Number(m[1]));
    // Plain mentions: skip the closing ones (handled above) and a squash-PR suffix on the subject.
    const plain = `${TRAILING_PR_RE.test(subject) ? subject.replace(TRAILING_PR_RE, '') : subject}\n${body}`.replace(
      CLOSING_RE,
      ''
    );
    for (const m of plain.matchAll(MENTION_RE)) refs.add(Number(m[1]));
  }

  for (const re of BRANCH_RES) {
    const m = branch.match(re);
    if (m) {
      refs.add(Number(m[1]));
      break;
    }
  }

  for (const n of closes) refs.delete(n);
  const sort = (set) => [...set].filter((n) => n > 0).sort((a, b) => a - b);
  return { closes: sort(closes), refs: sort(refs) };
}

/** Lines to put in the description: "Closes #1" / "Refs #2", one per issue. */
export function issueLines({ closes = [], refs = [] } = {}) {
  return [...closes.map((n) => `Closes #${n}`), ...refs.map((n) => `Refs #${n}`)];
}

const SECTION_PATTERNS = [
  /\b(?:related|linked|linking|associated|connected)\b[^\n]{0,20}\b(?:issues?|tickets?)\b/i,
  /^[\s>*+-]*(?:\[[ xX]\]\s*)?(?:closes|closed|fixes|fixed|resolves|resolved)\b\s*(?::|#|\(|$)/im,
  /^#{1,6}\s*(?:issues?|tickets?)\s*:?\s*$/im,
];

/**
 * Looks for a place to link issues in a pull request template: a heading such as
 * "Related issues", or a prompt line such as "Closes #". Returns the matching
 * line (trimmed of markdown heading marks) or null when the template has none.
 */
export function findIssueSection(template = '') {
  for (const line of template.split('\n')) {
    if (SECTION_PATTERNS.some((re) => re.test(line))) return line.replace(/^\s*#{1,6}\s*/, '').trim();
  }
  return null;
}

/** The issue lines that a finished description does not mention yet (matched by number). */
export function missingIssueLines(body, lines) {
  return lines.filter((line) => {
    const n = line.match(/#(\d+)$/)?.[1];
    return !n || !new RegExp(`(?:^|[^\\w&/])#${n}\\b`).test(body);
  });
}
