import { execFileSync } from 'node:child_process';

/**
 * Environment for a `gh` call. With a bot token, gh authenticates as that
 * identity through GH_TOKEN (never argv); otherwise it uses your own login.
 */
function ghEnv(token) {
  return token ? { ...process.env, GH_TOKEN: token } : process.env;
}

/** Arguments for `gh pr create`; the body is passed on stdin (`--body-file -`) so it never hits argv limits or quoting. */
export function buildPrCreateArgs({ base, head, title, draft }) {
  return [
    'pr',
    'create',
    '--base',
    base,
    '--head',
    head,
    '--title',
    title,
    '--body-file',
    '-',
    ...(draft ? ['--draft'] : []),
  ];
}

/**
 * Is the GitHub CLI installed and authenticated? Returns { ok, reason }.
 * With a bot token the login check is skipped: GitHub App installation
 * tokens can't call the user endpoint that `gh auth status` uses.
 */
export function checkGh(token = null) {
  try {
    execFileSync('gh', ['--version'], { stdio: 'ignore' });
  } catch {
    return {
      ok: false,
      reason: 'The GitHub CLI (gh) is not installed. Install it from https://cli.github.com and run `gh auth login`.',
    };
  }
  if (token) return { ok: true, reason: '' };
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'ignore' });
  } catch {
    return { ok: false, reason: 'The GitHub CLI is not logged in. Run `gh auth login` first.' };
  }
  return { ok: true, reason: '' };
}

/** Arguments for `gh pr edit` (title + body from stdin). */
export function buildPrEditArgs({ number, title }) {
  return ['pr', 'edit', String(number), '--title', title, '--body-file', '-'];
}

/** First PR in `gh pr list --json url,number` output as { url, number }, or null. */
export function parseOpenPr(jsonText) {
  try {
    const first = JSON.parse(jsonText)?.[0];
    return first?.url && Number.isInteger(first.number) ? { url: first.url, number: first.number } : null;
  } catch {
    return null;
  }
}

/** The open PR for this head branch as { url, number }, or null (also null when gh is unavailable). */
export function findOpenPr(head, token = null) {
  try {
    return parseOpenPr(
      execFileSync('gh', ['pr', 'list', '--head', head, '--state', 'open', '--json', 'url,number'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        env: ghEnv(token),
      })
    );
  } catch {
    return null;
  }
}

/** Creates the PR and returns its URL. Throws with gh's message on failure. */
export function createPullRequest({ base, head, title, body, draft = false, token = null }) {
  try {
    return execFileSync('gh', buildPrCreateArgs({ base, head, title, draft }), {
      input: body,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: ghEnv(token),
    }).trim();
  } catch (err) {
    throw new Error((err.stderr ? err.stderr.toString().trim() : '') || err.message);
  }
}

/** Arguments for `gh release create`; notes come on stdin, and --verify-tag refuses to invent a tag that isn't on the remote. */
export function buildReleaseCreateArgs({ tag, title = tag, prerelease = false, draft = false, latest = undefined }) {
  return [
    'release',
    'create',
    tag,
    '--title',
    title,
    '--notes-file',
    '-',
    '--verify-tag',
    ...(prerelease ? ['--prerelease'] : []),
    ...(draft ? ['--draft'] : []),
    ...(latest === true ? ['--latest'] : latest === false ? ['--latest=false'] : []),
  ];
}

/** Tag names from `gh release list --json tagName` output (empty on anything unexpected). */
export function parseReleaseTags(jsonText) {
  try {
    const list = JSON.parse(jsonText);
    return Array.isArray(list) ? list.map((r) => r?.tagName).filter((t) => typeof t === 'string') : [];
  } catch {
    return [];
  }
}

/** Tags that already have a GitHub Release (up to 1000). Throws with gh's message when the call fails. */
export function listReleaseTags(token = null) {
  try {
    return parseReleaseTags(
      execFileSync('gh', ['release', 'list', '--limit', '1000', '--json', 'tagName'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: ghEnv(token),
      })
    );
  } catch (err) {
    throw new Error((err.stderr ? err.stderr.toString().trim() : '') || err.message);
  }
}

/** Creates a GitHub Release for an already-pushed tag and returns its URL. Throws with gh's message on failure. */
export function createGithubRelease({
  tag,
  title,
  notes,
  prerelease = false,
  draft = false,
  latest = undefined,
  token = null,
}) {
  try {
    return execFileSync('gh', buildReleaseCreateArgs({ tag, title, prerelease, draft, latest }), {
      input: notes,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env: ghEnv(token),
    }).trim();
  } catch (err) {
    throw new Error((err.stderr ? err.stderr.toString().trim() : '') || err.message);
  }
}

/** Replaces an existing PR's title and description. Throws with gh's message on failure. */
export function updatePullRequest({ number, title, body, token = null }) {
  try {
    execFileSync('gh', buildPrEditArgs({ number, title }), {
      input: body,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: ghEnv(token),
    });
  } catch (err) {
    throw new Error((err.stderr ? err.stderr.toString().trim() : '') || err.message);
  }
}
