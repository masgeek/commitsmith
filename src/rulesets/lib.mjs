// Shared logic for the ruleset tooling (CLI + local web UI). Uses the gh CLI for all GitHub access.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_BOT_APP_ID = 1328520;

// Per-owner token source. With a GitHub App each installation has its own token; with none set, gh uses the
// user's own login. Tokens only ever travel in the child process environment (GH_TOKEN), never argv or logs.
let tokenFor = () => null;
let repoLister = null;
export function setAuthProvider({ token, listRepos } = {}) {
  tokenFor = token || (() => null);
  repoLister = listRepos || null;
}

/** "owner" from a repos/<owner>/... API path argument, or null. */
export const ownerOfArgs = (args) => {
  for (const a of args) {
    const m = /^\/?repos\/([^/?]+)\//.exec(String(a));
    if (m) return m[1];
  }
  return null;
};

const envFor = (owner) => {
  const t = tokenFor(owner);
  return t ? { ...process.env, GH_TOKEN: t, GITHUB_TOKEN: t } : process.env;
};

export const gh = (...args) =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    env: envFor(ownerOfArgs(args)),
  });
export const ghJson = (...args) => JSON.parse(gh(...args));

/** Like ghJsonAsync, but runs as the given owner's token (needed for GraphQL, whose path names no owner). */
export async function ghJsonAsyncFor(owner, ...args) {
  const { stdout } = await execFileAsync('gh', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: envFor(owner),
  });
  return JSON.parse(stdout);
}
export const ghJsonAsync = (...args) => ghJsonAsyncFor(ownerOfArgs(args), ...args);

// Run fn over items with at most `limit` in flight; results keep input order.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export function ghInput(path, method, body) {
  return JSON.parse(
    execFileSync('gh', ['api', path, '--method', method, '--input', '-'], {
      encoding: 'utf8',
      input: JSON.stringify(body),
      stdio: ['pipe', 'pipe', 'pipe'],
      env: envFor(ownerOfArgs([path])),
    })
  );
}

export function currentRepo() {
  return gh('repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner').trim();
}

// Glob patterns over "owner/name": * matches within a segment, "org/*" excludes a whole org, a bare "name" matches any owner.
const globRe = (p) => {
  const full = p.includes('/') ? p : '*/' + p;
  return new RegExp('^' + full.replace(/[.+^${}()|[\]\\]/g, (c) => '\\' + c).replace(/\*/g, '[^/]*') + '$', 'i');
};
export const matchesAny = (name, patterns = []) => patterns.some((p) => globRe(p).test(name));

/**
 * "6m" (months), "30d", "2w", "1y" or an ISO date -> the Date that far back from now; null for empty input.
 * Throws a readable Error for anything else.
 */
export function parseSince(input, now = new Date()) {
  const s = String(input ?? '').trim();
  if (!s) return null;
  const m = /^(\d+)\s*(d|w|m|mo|y)$/i.exec(s);
  if (m) {
    const n = Number(m[1]);
    const d = new Date(now);
    const unit = m[2].toLowerCase();
    if (unit === 'd') d.setDate(d.getDate() - n);
    else if (unit === 'w') d.setDate(d.getDate() - 7 * n);
    else if (unit === 'y') d.setFullYear(d.getFullYear() - n);
    else d.setMonth(d.getMonth() - n);
    return d;
  }
  const d = new Date(s);
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(d.getTime())) return d;
  throw new Error(`Bad --since "${s}": use 6m, 30d, 2w, 1y or a date like 2026-06-01.`);
}

export function filterRepos(
  repos,
  { include = [], exclude = [], skipForks = false, pushedAfter = null, visibility = 'all' } = {}
) {
  return repos.filter(
    (r) =>
      (!include.length || matchesAny(r.full_name, include)) &&
      !matchesAny(r.full_name, exclude) &&
      !(skipForks && r.fork) &&
      (visibility === 'all' || (visibility === 'public') === !r.private) &&
      (!pushedAfter || (r.pushed_at && Date.parse(r.pushed_at) >= pushedAfter.getTime()))
  );
}

// Repos you can see (owned or via org membership) through GraphQL, which has its own quota separate from REST.
export async function listReposAsync({ owner, includeArchived = false } = {}) {
  if (repoLister) {
    return (await repoLister({ owner })).filter((r) => includeArchived || !r.archived);
  }
  const q =
    'query($c: String) { viewer { repositories(first: 100, after: $c, affiliations: [OWNER, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, ORGANIZATION_MEMBER]) { nodes { nameWithOwner isArchived isFork isPrivate pushedAt viewerPermission defaultBranchRef { name } } pageInfo { hasNextPage endCursor } } } }';
  const all = [];
  let cursor = null;
  for (;;) {
    const args = ['api', 'graphql', '-f', 'query=' + q];
    if (cursor) args.push('-f', 'c=' + cursor);
    const { nodes, pageInfo } = (await ghJsonAsync(...args)).data.viewer.repositories;
    all.push(...nodes);
    if (!pageInfo.hasNextPage) break;
    cursor = pageInfo.endCursor;
  }
  return all
    .filter((r) => includeArchived || !r.isArchived)
    .filter((r) => !owner || r.nameWithOwner.toLowerCase().startsWith(owner.toLowerCase() + '/'))
    .map((r) => ({
      full_name: r.nameWithOwner,
      default_branch: r.defaultBranchRef?.name || 'main',
      archived: r.isArchived ? 1 : 0,
      fork: r.isFork ? 1 : 0,
      admin: r.viewerPermission === 'ADMIN' ? 1 : 0,
      private: r.isPrivate ? 1 : 0,
      pushed_at: r.pushedAt || null,
    }));
}

export function listBranches(repo) {
  return ghJson('api', `repos/${repo}/branches?per_page=100`, '--jq', '[.[].name]');
}

// Remaining API budget, so callers can warn before and explain after a limit is hit.
export async function rateLimit() {
  const r = await ghJsonAsync('api', 'rate_limit', '--jq', '{core: .resources.core, graphql: .resources.graphql}');
  const fmt = (x) => ({
    remaining: x.remaining,
    limit: x.limit,
    resetsAt: new Date(x.reset * 1000).toLocaleTimeString(),
  });
  return { core: fmt(r.core), graphql: fmt(r.graphql) };
}

export const isRateLimit = (e) => /rate limit/i.test(String(e.stderr || e.stdout || e.message));

const BRANCHES = ['develop', 'main'];
const REF = (b) =>
  `${b}: ref(qualifiedName: "refs/heads/${b}") { target { ... on Commit { history(first: 3) { nodes { statusCheckRollup { contexts(first: 100) { nodes { __typename ... on CheckRun { name checkSuite { app { slug } } } ... on StatusContext { context } } } } } } } } }`;

// One GraphQL query for many repos: which of develop/main exist and the checks seen on their last 3 commits.
// Returns Map(full_name -> { develop: [{name, app}] | null, main: ... }); null means the branch is missing.
export async function fetchChecksBatch(fullNames) {
  if (new Set(fullNames.map((n) => n.split('/')[0].toLowerCase())).size > 1)
    throw new Error('fetchChecksBatch takes repos of one owner (one token per owner)');
  const q = fullNames
    .map((n, i) => {
      const [o, r] = n.split('/');
      if (!/^[\w.-]+$/.test(o) || !/^[\w.-]+$/.test(r)) throw new Error('bad repo name ' + n);
      // Every branch name too (first 100), so the branches can be picked later without another request.
      return `r${i}: repository(owner: "${o}", name: "${r}") { allBranches: refs(refPrefix: "refs/heads/", first: 100) { nodes { name } } ${BRANCHES.map(REF).join(' ')} }`;
    })
    .join('\n');
  let data;
  try {
    data = (await ghJsonAsyncFor(fullNames[0].split('/')[0], 'api', 'graphql', '-f', `query={ ${q} }`)).data;
  } catch (e) {
    // gh exits non-zero when GraphQL reports partial errors (e.g. one inaccessible repo); keep the data.
    if (isRateLimit(e)) throw e;
    try {
      data = JSON.parse(e.stdout).data;
    } catch {
      throw e;
    }
  }
  const out = new Map();
  fullNames.forEach((n, i) => {
    const repo = data?.[`r${i}`];
    if (!repo) return;
    const res = { _branches: (repo.allBranches?.nodes || []).map((x) => x.name) };
    for (const b of BRANCHES) {
      const ref = repo[b];
      if (!ref) {
        res[b] = null;
        continue;
      }
      const seen = new Map();
      for (const node of ref.target?.history?.nodes || [])
        for (const c of node.statusCheckRollup?.contexts?.nodes || [])
          if (c.__typename === 'CheckRun') seen.set(c.name, c.checkSuite?.app?.slug || '');
          else if (c.context) seen.set(c.context, 'status');
      res[b] = [...seen].map(([name, app]) => ({ name, app })).sort((a, b) => a.name.localeCompare(b.name));
    }
    out.set(n, res);
  });
  return out;
}

export const listBranchesAsync = (repo) =>
  ghJsonAsync('api', `repos/${repo}/branches?per_page=100`, '--jq', '[.[].name]');

// Async discoverChecks: the recent commits are queried in parallel.
export async function discoverChecksAsync(repo, branch, commits = 3) {
  const list = await ghJsonAsync(
    'api',
    `repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${commits}`,
    '--jq',
    '[.[].sha]'
  );
  const per = await Promise.all(
    list.map((sha) =>
      ghJsonAsync(
        'api',
        `repos/${repo}/commits/${sha}/check-runs?per_page=100`,
        '--jq',
        '[.check_runs[] | {name, app: .app.slug}]'
      )
    )
  );
  const seen = new Map();
  for (const runs of per) for (const r of runs) seen.set(r.name, r.app);
  return [...seen].map(([name, app]) => ({ name, app })).sort((a, b) => a.name.localeCompare(b.name));
}

// Check runs seen on the latest commits of a branch (de-duplicated).
export function discoverChecks(repo, branch, commits = 5) {
  const seen = new Map();
  const list = ghJson('api', `repos/${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=${commits}`);
  for (const c of list) {
    const runs = ghJson(
      'api',
      `repos/${repo}/commits/${c.sha}/check-runs?per_page=100`,
      '--jq',
      '[.check_runs[] | {name, app: .app.slug}]'
    );
    for (const r of runs) seen.set(r.name, r.app);
  }
  return [...seen].map(([name, app]) => ({ name, app })).sort((a, b) => a.name.localeCompare(b.name));
}

export function bypassActors({ botAppId = DEFAULT_BOT_APP_ID, adminBypass = true } = {}) {
  const bot = { actor_id: botAppId, actor_type: 'Integration', bypass_mode: 'always' };
  return {
    branch: [bot, ...(adminBypass ? [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'pull_request' }] : [])],
    tag: [bot],
  };
}

export function branchRuleset(branch, checks, bypass) {
  const rules = [
    { type: 'deletion' },
    { type: 'non_fast_forward' },
    {
      type: 'pull_request',
      parameters: {
        required_approving_review_count: 1,
        dismiss_stale_reviews_on_push: false,
        require_code_owner_review: false,
        require_last_push_approval: false,
        required_review_thread_resolution: true,
        allowed_merge_methods: ['merge'],
      },
    },
  ];
  if (checks.length) {
    rules.push({
      type: 'required_status_checks',
      parameters: {
        strict_required_status_checks_policy: true,
        do_not_enforce_on_create: false,
        required_status_checks: checks.map((context) => ({ context })),
      },
    });
  }
  return {
    name: `protect-${branch}`,
    target: 'branch',
    enforcement: 'active',
    conditions: { ref_name: { include: [`refs/heads/${branch}`], exclude: [] } },
    bypass_actors: bypass.branch,
    rules,
  };
}

export function tagRuleset(bypass) {
  return {
    name: 'protect-tags',
    target: 'tag',
    enforcement: 'active',
    conditions: { ref_name: { include: ['~ALL'], exclude: [] } },
    bypass_actors: bypass.tag,
    rules: [{ type: 'deletion' }, { type: 'non_fast_forward' }, { type: 'update' }],
  };
}

// branchChecks: { develop: ['check (22)'], main: [...] }. Branches missing from the repo are skipped.
export function buildRulesets({ branchChecks, tags = true, bypass, existingBranches }) {
  const out = [];
  const skipped = [];
  for (const [b, checks] of Object.entries(branchChecks)) {
    if (existingBranches && !existingBranches.includes(b)) skipped.push(b);
    else out.push(branchRuleset(b, checks, bypass));
  }
  if (tags) out.push(tagRuleset(bypass));
  return { rulesets: out, skipped };
}

// True when every key/value in `desired` is present and equal in `live` (arrays: same length, element-wise subset).
function subset(desired, live) {
  if (Array.isArray(desired)) {
    return Array.isArray(live) && desired.length === live.length && desired.every((d, i) => subset(d, live[i]));
  }
  if (desired && typeof desired === 'object') {
    return live && typeof live === 'object' && Object.entries(desired).every(([k, v]) => subset(v, live[k]));
  }
  return desired === live;
}

const sortByKey = (a, k) => [...a].sort((x, y) => JSON.stringify(x[k] ?? x).localeCompare(JSON.stringify(y[k] ?? y)));

function normalize(rs) {
  return {
    ...rs,
    bypass_actors: sortByKey(rs.bypass_actors || [], 'actor_id'),
    rules: sortByKey(rs.rules || [], 'type').map((r) =>
      r.parameters?.required_status_checks
        ? {
            ...r,
            parameters: {
              ...r.parameters,
              required_status_checks: sortByKey(
                r.parameters.required_status_checks.map(({ context }) => ({ context })),
                'context'
              ),
            },
          }
        : r
    ),
  };
}

function refsOf(rs) {
  return rs.conditions?.ref_name?.include || [];
}

// Rulesets this tool creates: protect-<branch> for each protected branch, and protect-tags.
export const OUR_RULESETS = ['protect-develop', 'protect-main', 'protect-tags']; // the usual three, for messages
export const isOurRuleset = (name) => /^protect-.+/.test(String(name));

/**
 * Pure: the branches to protect when the user has not chosen. develop and main when they exist, otherwise the
 * repo's default branch (if it exists); [] when nothing fits.
 */
export function defaultBranchSelection(existing, defaultBranch) {
  const usual = ['develop', 'main'].filter((b) => existing.includes(b));
  if (usual.length) return usual;
  return defaultBranch && existing.includes(defaultBranch) ? [defaultBranch] : [];
}

/** Pure: the branches workflows should run on: the default branch first, then develop/main when they exist. */
export function workflowBranchSelection(existing, defaultBranch) {
  const list = [defaultBranch, ...['develop', 'main'].filter((b) => existing.includes(b))].filter(Boolean);
  return [...new Set(list)];
}

/** Our rulesets as they exist on GitHub: [{ name, id, enforcement, checks: [context...] }]. Read-only. */
export function readOurRulesets(repo) {
  const out = [];
  for (const e of ghJson('api', `repos/${repo}/rulesets`)) {
    if (!isOurRuleset(e.name)) continue;
    const live = ghJson('api', `repos/${repo}/rulesets/${e.id}`);
    const rule = (live.rules || []).find((r) => r.type === 'required_status_checks');
    out.push({
      name: e.name,
      id: e.id,
      enforcement: live.enforcement,
      checks: (rule?.parameters?.required_status_checks || []).map((c) => c.context),
    });
  }
  return out;
}

/**
 * Every ruleset on a repo, ours and others: [{ name, id, target, enforcement, checks, custom }]. `custom` is true for
 * rulesets this tool did not create (any name other than protect-develop/main/tags). Read-only.
 */
export function readAllRulesets(repo) {
  return ghJson('api', `repos/${repo}/rulesets`).map((e) => {
    const live = ghJson('api', `repos/${repo}/rulesets/${e.id}`);
    const rule = (live.rules || []).find((r) => r.type === 'required_status_checks');
    return {
      name: e.name,
      id: e.id,
      target: live.target,
      enforcement: live.enforcement,
      checks: (rule?.parameters?.required_status_checks || []).map((c) => c.context),
      custom: !isOurRuleset(e.name),
    };
  });
}

/** { develop: [checks], main: [checks], tags: boolean } from readOurRulesets(). */
export function summarizeLive(rows) {
  const by = Object.fromEntries(rows.map((r) => [r.name, r]));
  const out = { develop: by['protect-develop']?.checks ?? null, main: by['protect-main']?.checks ?? null };
  // Any other protected branch: protect-<branch> -> its checks.
  for (const r of rows)
    if (r.name !== 'protect-tags' && isOurRuleset(r.name)) out[r.name.slice('protect-'.length)] ??= r.checks;
  out.tags = Boolean(by['protect-tags']);
  return out;
}

// Plan what applying `rulesets` would do. Same-name rulesets are updated; other rulesets that cover
// the same refs are reported as overlaps and never modified.
export function planRulesets(repo, rulesets, defaultBranch) {
  const existing = ghJson('api', `repos/${repo}/rulesets`);
  const detail = (id) => ghJson('api', `repos/${repo}/rulesets/${id}`);
  const plan = rulesets.map((r) => {
    const hit = existing.find((e) => e.name === r.name);
    if (!hit) return { name: r.name, action: 'POST', desired: r };
    const live = detail(hit.id);
    const same = subset(normalize(r), normalize(live));
    return { name: r.name, action: same ? 'NOOP' : 'PUT', id: hit.id, desired: r };
  });
  const overlaps = [];
  for (const e of existing.filter((e) => !rulesets.some((r) => r.name === e.name))) {
    const live = detail(e.id);
    const refs = refsOf(live).map((x) => (x === '~DEFAULT_BRANCH' ? `refs/heads/${defaultBranch}` : x));
    const mine = rulesets.flatMap(refsOf);
    if (live.target === 'branch' || live.target === 'tag') {
      const hitRefs = refs.filter((x) => x === '~ALL' || mine.includes(x));
      if (hitRefs.length) overlaps.push({ id: e.id, name: e.name, refs: hitRefs });
    }
  }
  return { plan, overlaps };
}

// overwriteIds: ids of differently-named rulesets the caller explicitly approved replacing (PUT with our body).
export function applyPlan(repo, { plan, overlaps }, { overwrite = {} } = {}) {
  // Two new rulesets replacing the same existing one would overwrite each other: refuse before writing anything.
  const adopted = plan
    .filter((p) => p.action === 'POST' && overwrite[p.name] && overlaps.some((o) => o.id === overwrite[p.name]))
    .map((p) => overwrite[p.name]);
  if (new Set(adopted).size !== adopted.length)
    throw new Error('Two rulesets cannot replace the same existing ruleset; choose one replacement per overlap.');
  const results = [];
  for (const p of plan) {
    if (p.action === 'NOOP') results.push({ name: p.name, result: 'unchanged' });
    else if (p.action === 'PUT') {
      ghInput(`repos/${repo}/rulesets/${p.id}`, 'PUT', p.desired);
      results.push({ name: p.name, result: 'updated' });
    } else {
      const adopt = overwrite[p.name];
      if (adopt && overlaps.some((o) => o.id === adopt)) {
        ghInput(`repos/${repo}/rulesets/${adopt}`, 'PUT', p.desired);
        results.push({ name: p.name, result: `replaced ruleset ${adopt}` });
      } else {
        ghInput(`repos/${repo}/rulesets`, 'POST', p.desired);
        results.push({ name: p.name, result: 'created' });
      }
    }
  }
  return results;
}

// ---- adding files through a pull request ----

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

/**
 * Open a pull request that adds files to a repo, using the official API only: a new branch from the base branch, one
 * commit per file (contents API), then the PR. Runs as the repo owner's token, so it is the bot by default.
 * files: [{ path, content, message }]. Returns { url, number, branch }. Never touches an existing file.
 */
export function createFilesPr(repo, { files, base, branch = 'chore/add-workflows', title, body }) {
  const baseSha = ghJson('api', `repos/${repo}/git/ref/heads/${base}`).object.sha;
  const taken = new Set(ghJson('api', `repos/${repo}/branches?per_page=100`).map((b) => b.name));
  let name = branch;
  for (let i = 2; taken.has(name); i++) name = `${branch}-${i}`;
  ghInput(`repos/${repo}/git/refs`, 'POST', { ref: `refs/heads/${name}`, sha: baseSha });
  try {
    for (const f of files)
      ghInput(`repos/${repo}/contents/${f.path}`, 'PUT', { message: f.message, content: b64(f.content), branch: name });
    const pr = ghInput(`repos/${repo}/pulls`, 'POST', { title, head: name, base, body });
    return { url: pr.html_url, number: pr.number, branch: name };
  } catch (e) {
    // Leave no half-made branch behind.
    try {
      gh('api', `repos/${repo}/git/refs/heads/${name}`, '--method', 'DELETE');
    } catch {
      /* best effort */
    }
    throw e;
  }
}

// ---- deleting rulesets ----

/**
 * Pure: which live rulesets a delete request touches. `live` is [{ id, name }] from GitHub.
 * With no `names`, only the rulesets this tool manages (protect-develop/main/tags) are targeted; explicit
 * `names` may name any ruleset. Returns { targets: [{ id, name }], missing: [name] }.
 */
export function selectForDeletion(live, names = null) {
  const targets = [];
  const missing = [];
  if (!names?.length)
    return { targets: live.filter((e) => isOurRuleset(e.name)).map((e) => ({ id: e.id, name: e.name })), missing };
  const wanted = names;
  for (const n of wanted) {
    const hit = live.filter((e) => e.name === n);
    if (hit.length) targets.push(...hit.map((e) => ({ id: e.id, name: e.name })));
    else missing.push(n);
  }
  return { targets, missing };
}

/** Plan a deletion on a repo (read-only): { targets, missing } from the repo's current rulesets. */
export function planDeletion(repo, names = null) {
  return selectForDeletion(ghJson('api', `repos/${repo}/rulesets`), names);
}

/** Delete rulesets by id (each one must belong to `repo`; GitHub rejects anything else). Returns [{ id, name, result }]. */
export function deleteRulesets(repo, targets) {
  return targets.map((t) => {
    try {
      gh('api', `repos/${repo}/rulesets/${t.id}`, '--method', 'DELETE');
      return { ...t, result: 'deleted' };
    } catch (e) {
      return { ...t, result: `failed: ${String(e.stderr || e.message).split('\n')[0]}` };
    }
  });
}

// ---- profile names ----

const slugCheck = (c) =>
  String(c)
    .toLowerCase()
    .replace(/[^\w.]+/g, '-')
    .replace(/^-+|-+$/g, '');

const sameChecks = (a, b) => a.length === b.length && [...a].sort().every((c, i) => c === [...b].sort()[i]);

/**
 * Pure: a profile name derived from its checks, so nobody has to invent one. "check (22)" + "check (24)" ->
 * "check-22+check-24"; long lists are shortened to the first two plus a count and a short hash. A profile that
 * already has exactly these checks is reused (`existing: true`); a name taken by different checks gets "-2", "-3"...
 * `profiles` is [{ name, checks }]. The result always matches /^[\w .+-]{1,60}$/.
 */
export function autoProfileName(checks, profiles = []) {
  const unique = [...new Set(checks.map(String).filter(Boolean))].sort();
  const same = profiles.find((p) => sameChecks(p.checks, unique));
  if (same) return { name: same.name, existing: true };
  const parts = unique.map(slugCheck).filter(Boolean);
  let base = parts.length ? parts.join('+') : 'no-checks';
  if (base.length > 50) {
    let h = 0;
    for (const ch of unique.join('\n')) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
    base = `${parts.slice(0, 2).join('+').slice(0, 30)}+${parts.length - 2}more-${h.toString(36).slice(0, 5)}`;
  }
  base = base.slice(0, 54);
  const taken = new Set(profiles.map((p) => p.name));
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base}-${i}`;
  return { name, existing: false };
}
