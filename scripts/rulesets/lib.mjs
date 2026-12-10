// Shared logic for the ruleset tooling (CLI + local web UI). Uses the gh CLI for all GitHub access.
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const DEFAULT_BOT_APP_ID = 1328520;

export const gh = (...args) =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
export const ghJson = (...args) => JSON.parse(gh(...args));

export async function ghJsonAsync(...args) {
  const { stdout } = await execFileAsync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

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
    })
  );
}

export function currentRepo() {
  return gh('repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner').trim();
}

// All repos the user can administer. owner: optional login/org to restrict to.
export function listRepos({ owner, includeArchived = false } = {}) {
  const raw = owner
    ? gh('api', '--paginate', `users/${owner}/repos?per_page=100`)
    : gh('api', '--paginate', 'user/repos?per_page=100&affiliation=owner,organization_member');
  // --paginate concatenates JSON arrays: "][" between pages.
  const repos = JSON.parse(`[${raw.replace(/^\[|\]\s*$/g, '').replace(/\]\s*\[/g, ',')}]`);
  return repos
    .filter((r) => includeArchived || !r.archived)
    .filter((r) => !owner || r.owner.login === owner || r.permissions?.admin)
    .map((r) => ({
      full_name: r.full_name,
      default_branch: r.default_branch,
      archived: r.archived ? 1 : 0,
      fork: r.fork ? 1 : 0,
      admin: r.permissions?.admin ? 1 : 0,
      private: r.private ? 1 : 0,
    }));
}

// Glob patterns over "owner/name": * matches within a segment, "org/*" excludes a whole org, a bare "name" matches any owner.
const globRe = (p) => {
  const full = p.includes('/') ? p : '*/' + p;
  return new RegExp('^' + full.replace(/[.+^${}()|[\]\\]/g, (c) => '\\' + c).replace(/\*/g, '[^/]*') + '$', 'i');
};
export const matchesAny = (name, patterns = []) => patterns.some((p) => globRe(p).test(name));

export function filterRepos(repos, { include = [], exclude = [], skipForks = false } = {}) {
  return repos.filter(
    (r) =>
      (!include.length || matchesAny(r.full_name, include)) &&
      !matchesAny(r.full_name, exclude) &&
      !(skipForks && r.fork)
  );
}

// Repos you can see (owned or via org membership) through GraphQL, which has its own quota separate from REST.
export async function listReposAsync({ owner, includeArchived = false } = {}) {
  const q =
    'query($c: String) { viewer { repositories(first: 100, after: $c, affiliations: [OWNER, ORGANIZATION_MEMBER], ownerAffiliations: [OWNER, ORGANIZATION_MEMBER]) { nodes { nameWithOwner isArchived isFork isPrivate viewerPermission defaultBranchRef { name } } pageInfo { hasNextPage endCursor } } } }';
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
  const q = fullNames
    .map((n, i) => {
      const [o, r] = n.split('/');
      if (!/^[\w.-]+$/.test(o) || !/^[\w.-]+$/.test(r)) throw new Error('bad repo name ' + n);
      return `r${i}: repository(owner: "${o}", name: "${r}") { ${BRANCHES.map(REF).join(' ')} }`;
    })
    .join('\n');
  let data;
  try {
    data = (await ghJsonAsync('api', 'graphql', '-f', `query={ ${q} }`)).data;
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
    const res = {};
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
