// GitHub ruleset generator: interactive CLI + local web UI, backed by a local SQLite cache.
//
//   commitsmith rulesets [repo]        interactive, one repo (default: current repo)
//   commitsmith rulesets sync          cache all your admin repos, branches and check names
//                                               (--exclude a,org/*  --include x/*  --skip-forks  --concurrency 3 (batches), --max-age <minutes> to skip fresh repos, --force)
//   commitsmith rulesets bulk          pick several repos + a profile, plan, then apply
//   commitsmith rulesets ui            local web UI (127.0.0.1 only)
//   commitsmith rulesets auth          check/fix the GitHub App (default identity) and gh login
//   commitsmith rulesets exclude       list/add/rm saved exclusions (exclude add "org/*")
//   commitsmith rulesets profile       list/save profiles (--checks "a,b"; the name is generated unless --name n)
//   commitsmith rulesets workflows [repo]  evaluate the repo and suggest missing workflows (--ai lets the model judge the codebase; --branches a,b to choose where they run; --apply opens a PR; --write <dir> saves the templates)
//   commitsmith rulesets list [repo]   every ruleset on a repo, including ones this tool did not create (--all-repos: from the cache)
//   commitsmith rulesets delete [repo] delete our protect-* rulesets (or --name a,b) on a repo, or --all-repos for every repo that has them
//
// Common flags: --owner <login>  --repos active|all (default active; all includes archived)  --branches develop,main  --out <dir>
//   --as-user (use your gh login instead of the GitHub App)  --as-bot (require the bot)
//   --visibility public|private|all (sync; default public: rulesets on private repos need a paid plan)
//   --since 6m|30d|2w|1y|2026-06-01 (sync: only repos pushed to since then)
//   --ai (let the configured model suggest checks for develop/main and review tags; with --yes, use its picks)
//   --checks "a,b" (skip prompts)  --no-tags  --apply  --yes  --port <n>  --db <path>
// Everything is a dry run unless --apply is given. Rulesets with other names that overlap
// are reported and never modified from the CLI.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { execFileSync, spawnSync } from 'node:child_process';
import { loadConfig } from '../config.mjs';
import { isInteractive } from '../tty.mjs';
import { OPTIONAL_PERMISSIONS, REQUIRED_PERMISSIONS, missingPermissions, setupAuth } from './auth.mjs';
import * as lib from './lib.mjs';
import { suggestChecks } from './suggest.mjs';
import { createWorkflowPr, evaluateRepo, fetchRepoFacts, workflowPrPlan } from './workflows.mjs';
import { aiEvaluate } from './workflows-ai.mjs';

// db.mjs (node:sqlite) and ui.mjs load lazily so other commands never touch them.
let openDb;
let syncAll;
let startUi;
let auth = null;

let cmd;
let rest;
const flag = (n) => rest.includes(`--${n}`);
const opt = (n, d) => {
  const i = rest.indexOf(`--${n}`);
  return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : d;
};
// Options that take a value; every other --flag is boolean, so the word after it is a positional (the repo).
const VALUE_OPTIONS = new Set([
  'bot-app-id',
  'branches',
  'checks',
  'concurrency',
  'db',
  'exclude',
  'include',
  'max-age',
  'name',
  'only',
  'out',
  'owner',
  'port',
  'repo',
  'repos',
  'since',
  'visibility',
  'write',
]);
const positional = () =>
  rest.find(
    (a, i) => !a.startsWith('--') && !(rest[i - 1]?.startsWith('--') && VALUE_OPTIONS.has(rest[i - 1].slice(2)))
  );

let rl;
let lines;
async function ask(q, def = '') {
  process.stdout.write(`${q}${def ? ` [${def}]` : ''}: `);
  const { value, done } = await lines.next();
  return (done ? '' : value.trim()) || def;
}
const confirm = async (q, def = false) => {
  const a = (await ask(`${q} (${def ? 'Y/n' : 'y/N'})`)).toLowerCase();
  return a ? a.startsWith('y') : def;
};
const csv = (s) =>
  (s || '')
    .split(/[,;]/)
    .map((x) => x.trim())
    .filter(Boolean);

// "1,3-5", "a" (all), "n" (none), or free names. Returns chosen items from `items` or raw names.
function pickFrom(ans, items, keyOf = (x) => x) {
  if (/^n(one)?$/i.test(ans) || !ans) return [];
  if (/^a(ll)?$/i.test(ans)) return items.map(keyOf);
  if (/^[\d,\s-]+$/.test(ans)) {
    const out = new Set();
    for (const part of ans.split(',')) {
      const [a, b] = part.split('-').map((x) => Number.parseInt(x, 10));
      for (let i = a; i <= (b || a); i++) if (items[i - 1] !== undefined) out.add(keyOf(items[i - 1]));
    }
    return [...out];
  }
  return csv(ans);
}

let aiReady = null;
/** AI suggestion for a repo ({develop, main, tags}) or null when AI is off/unavailable. checksByBranch: { develop: [{name, app}] }. */
async function getSuggestion(repo, checksByBranch) {
  if (!flag('ai')) return null;
  if (aiReady === null) {
    const probe = await (await import('../providers/index.mjs')).probeProvider();
    aiReady = probe.ok;
    if (!probe.ok) console.log(`  AI unavailable: ${probe.message}`);
  }
  if (!aiReady) return null;
  try {
    const s = await suggestChecks({ repo, checks: checksByBranch });
    if (!s) console.log('  AI returned no usable suggestion.');
    return s;
  } catch (e) {
    console.log(`  AI suggestion failed: ${e.message}`);
    return null;
  }
}

/** Whether to create protect-tags: --no-tags wins; otherwise the AI's view (with a confirmation when it disagrees). */
async function wantTags(suggestion) {
  if (flag('no-tags')) return false;
  const t = suggestion?.tags;
  if (!t) return true;
  if (t.workflows.length)
    console.log(`  Tag/release workflows: ${t.workflows.join(', ')} (the bot bypass keeps them working)`);
  if (t.note) console.log(`  AI on tags: ${t.note}`);
  if (t.protect) return true;
  return !flag('yes') && (await confirm('  AI says tags need no protection. Create protect-tags anyway?', false));
}

const describeRuleset = (r) => `${r.name} (${r.target || 'ruleset'}, ${r.enforcement || '?'}, id ${r.id})`;

/** Current live state of our rulesets for a repo ({develop, main, tags}); also recorded in the local DB. */
function readLive(repo, db, { strict = false } = {}) {
  try {
    const rows = lib.readAllRulesets(repo);
    db?.replaceApplied(repo, rows);
    const others = rows.filter((r) => r.custom);
    if (others.length)
      console.log(`  Other rulesets already on ${repo} (not managed here): ${others.map(describeRuleset).join(', ')}`);
    return lib.summarizeLive(rows);
  } catch (e) {
    const why = String(e.stderr || e.message).split('\n')[0];
    // Without --checks (or a profile) --yes would keep the "current" checks; unknown current state must not become none.
    if (strict)
      throw new Error(`could not read the current rulesets of ${repo} (${why}); pass --checks to set them explicitly`);
    console.log(`  (could not read current rulesets: ${why})`);
    return { develop: null, main: null, tags: false };
  }
}

async function chooseChecks(branch, found, hint, current = null) {
  if (hint && flag('yes') && !opt('checks')) {
    console.log(`  AI: ${hint.require.join(', ') || 'no required checks'}${hint.reason ? ` — ${hint.reason}` : ''}`);
    if (hint.dropped?.length) console.log(`  (ignored by guardrails: ${hint.dropped.join(', ')})`);
    return hint.require;
  }
  if (flag('yes') && !opt('checks')) return current ?? [];
  if (found.length) {
    console.log(`  Checks seen on recent ${branch} commits:`);
    found.forEach((c, i) => console.log(`    ${i + 1}) ${c.name}  (${c.app})`));
  } else console.log(`  No check runs found for ${branch}.`);
  if (hint) {
    console.log(`  AI suggests: ${hint.require.join(', ') || 'none'}${hint.reason ? ` — ${hint.reason}` : ''}`);
    if (hint.dropped?.length) console.log(`  (ignored by guardrails: ${hint.dropped.join(', ')})`);
  }
  if (current) console.log(`  Currently required: ${current.join(', ') || 'none'}`);
  const aiDefault = (hint ? hint.require : (current ?? []))
    .map((n) => found.findIndex((c) => c.name === n) + 1)
    .filter(Boolean)
    .join(',');
  return pickFrom(
    await ask(
      `  Required checks for ${branch}: numbers (1,3-4), a=all, n=none, or names separated by ";"`,
      aiDefault || 'n'
    ),
    found,
    (c) => c.name
  );
}

function writeFiles(dir, rulesets) {
  mkdirSync(dir, { recursive: true });
  for (const r of rulesets) writeFileSync(join(dir, `${r.name}.json`), `${JSON.stringify(r, null, 2)}\n`);
}

function printPlan(repo, p) {
  for (const x of p.plan) console.log(`  ${x.action.padEnd(5)} ${x.name}${x.id ? ` (id ${x.id})` : ''}`);
  if (p.skipped?.length) console.log(`  skipped (branch missing): ${p.skipped.join(', ')}`);
  for (const o of p.overlaps)
    console.log(`  note: existing "${o.name}" (id ${o.id}) also covers ${o.refs.join(', ')}; left untouched`);
}

// Bypass settings from --bot-app-id / --no-admin-bypass, shared by the CLI plan and the web UI.
const bypassOptions = () => ({
  botAppId: Number.parseInt(opt('bot-app-id', String(lib.DEFAULT_BOT_APP_ID)), 10),
  adminBypass: !flag('no-admin-bypass'),
});

// "develop,main +3 other", or the default branch when neither exists.
const branchLabel = (r) => {
  const usual = ['develop', 'main'].filter((b) => r.branches.includes(b));
  const more = r.branches.length - usual.length;
  return `${usual.join(',') || `no develop/main; default ${r.default_branch}`}${more > 0 ? ` +${more} other` : ''}`;
};

async function runRepo(repo, branchChecks, db, outDir, tags = !flag('no-tags')) {
  const info = db?.repo(repo);
  const defaultBranch = info?.default_branch || lib.ghJson('api', `repos/${repo}`, '--jq', '{d: .default_branch}').d;
  const { rulesets, skipped } = lib.buildRulesets({
    branchChecks,
    tags,
    bypass: lib.bypassActors(bypassOptions()),
    existingBranches: lib.listBranches(repo),
  });
  if (outDir) {
    writeFiles(outDir, rulesets);
    console.log(`  wrote ${rulesets.map((r) => r.name).join(', ')} to ${outDir}`);
  }
  const p = { ...lib.planRulesets(repo, rulesets, defaultBranch), skipped };
  printPlan(repo, p);
  return p;
}

async function applyIfAsked(repo, p, db) {
  if (!flag('apply')) return console.log('  dry run (use --apply to push)');
  if (!flag('yes') && !(await confirm(`  Apply to ${repo}?`))) return console.log('  not applied');
  for (const r of lib.applyPlan(repo, p)) console.log(`  ${r.name}: ${r.result}`);
  if (db) {
    db.replaceApplied(repo, lib.readAllRulesets(repo));
  }
}

function ghLoggedIn() {
  try {
    execFileSync('gh', ['auth', 'status'], { stdio: 'pipe' });
    return true;
  } catch (e) {
    // A rate-limited user is still logged in; gh just cannot confirm it.
    if (/rate limit/i.test(String(e.stderr || e.stdout))) return true;
    if (e.code === 'ENOENT') console.log('  ✖ The GitHub CLI (gh) is not installed: https://cli.github.com');
    return false;
  }
}

/** `commitsmith rulesets auth`: show who we would act as, check the GitHub App, and offer to fix what is missing. */
async function authWorkflow() {
  const { GITHUB_BOT: bot } = await loadConfig();
  const interactive = isInteractive() && !flag('yes');
  let usable = false;
  console.log('Authentication for commitsmith rulesets (the bot is used by default; --as-user uses your gh login)\n');

  if (bot.token) {
    console.log('✔ COMMITSMITH_GH_TOKEN is set and is used for every repository.');
    usable = true;
  } else if (bot.appId && bot.keyPath) {
    try {
      const a = await setupAuth({ mode: 'bot', bot });
      console.log(`✔ ${a.label}`);
      usable = a.installations.length > 0;
      for (const i of a.installations) {
        const miss = missingPermissions(i.permissions);
        const optional = missingPermissions(i.permissions, OPTIONAL_PERMISSIONS);
        console.log(
          `  ${miss.length ? '⚠' : '✔'} ${i.account} (${i.selection} repositories)${miss.length ? ` missing: ${miss.join(', ')}` : ''}${optional.length ? ` (optional: ${optional.join(', ')})` : ''}`
        );
        if (miss.length) usable = false;
      }
      if (!a.installations.length)
        console.log(`  ⚠ Not installed anywhere yet: https://github.com/apps/${a.app.slug}/installations/new`);
      console.log(
        `\n  Needs repository permissions: ${Object.entries({ ...REQUIRED_PERMISSIONS, ...OPTIONAL_PERMISSIONS })
          .map(([k, v]) => `${k}: ${v}`)
          .join(
            ', '
          )}\n  Permissions: https://github.com/settings/apps/${a.app.slug}/permissions\n  Add repositories: https://github.com/apps/${a.app.slug}/installations/new`
      );
    } catch (e) {
      console.log(`✖ ${e.message}`);
    }
  } else {
    console.log('✖ No GitHub App configured.');
    if (interactive && (await confirm('Run the GitHub App setup wizard now (commitsmith init github)?', true))) {
      await (await import('../modes/init-github.mjs')).runInitGithubMode();
      console.log('\nRun `commitsmith rulesets auth` again to verify the installation and permissions.');
      return;
    }
    console.log('  Set one up with: commitsmith init github');
  }

  console.log('');
  let ghOk = ghLoggedIn();
  if (ghOk) console.log('✔ gh is logged in (used with --as-user, and as the fallback when no App is configured).');
  else {
    console.log('⚠ gh is not logged in.');
    if (interactive && (await confirm('Run `gh auth login` now?', !usable))) {
      spawnSync('gh', ['auth', 'login'], { stdio: 'inherit' });
      ghOk = ghLoggedIn();
    }
  }
  if (!usable && !ghOk) {
    console.log('\nNothing usable yet: configure the GitHub App or log in with gh.');
    process.exitCode = 1;
  } else if (!usable) {
    console.log('\nThe bot is not ready; --as-user (or the automatic fallback) will use your gh login.');
  }
}

/** `rulesets workflows [repo]`: look at the repo and suggest the workflows it lacks; --write <dir> saves the templates. */
async function workflowsCommand() {
  const repo = opt('repo') || positional() || lib.currentRepo();
  let branches = csv(opt('branches'));
  if (!branches.length && isInteractive() && !flag('yes')) {
    const facts = await fetchRepoFacts(repo);
    const def = lib.workflowBranchSelection(facts.branches, facts.defaultBranch);
    branches = csv(await ask(`Branches the workflows run on. Existing: ${facts.branches.join(', ')}`, def.join(',')));
  }
  let r = await evaluateRepo(repo, { branches });
  if (flag('ai')) {
    const probe = await (await import('../providers/index.mjs')).probeProvider();
    if (!probe.ok) console.log(`  AI unavailable: ${probe.message}`);
    else {
      console.log(
        '  Asking the model to evaluate the codebase (its file list, manifests and workflows go to your model provider)...'
      );
      try {
        r = await aiEvaluate(repo, r, r.branches);
        if (r.ai.summary) console.log(`  AI: ${r.ai.summary}`);
        for (const d of r.ai.dropped) console.log(`  AI workflow ${d.file} dropped: ${d.reason}`);
      } catch (e) {
        console.log(`  AI evaluation failed: ${e.message}; showing the offline suggestions.`);
      }
    }
  }
  console.log(repo);
  console.log(`  stack: ${r.stacks.map((s) => s.id).join(', ') || 'nothing recognised'}`);
  console.log(`  workflows today: ${r.existing.join(', ') || 'none'}`);
  console.log(`  run on branches: ${r.branches.join(', ')}`);
  if (!r.suggestions.length) return console.log('\nNothing to suggest: the common workflows are already in place.');
  console.log('');
  for (const [i, s] of r.suggestions.entries()) {
    console.log(`  ${i + 1}) ${s.title}${s.ai ? ' [AI]' : ''}  (${s.path})`);
    console.log(`      ${s.reason}`);
    if (s.checks.length) console.log(`      adds checks: ${s.checks.join(', ')}`);
  }
  const dir = opt('write');
  if (flag('apply')) {
    // Which suggestions: --only a,b, else all with --yes, else ask.
    let ids = opt('only') ? csv(opt('only')) : null;
    if (!ids && !flag('yes')) {
      const picked = pickFrom(await ask('Create which? numbers (1,3), a=all, n=none', 'a'), r.suggestions, (s) => s.id);
      ids = picked;
    }
    if (ids && !ids.length) return console.log('Nothing selected.');
    const plan = workflowPrPlan(repo, r, ids);
    if (!plan.files.length) return console.log('No suggestion matches --only.');
    console.log(`\nWill open a pull request into ${plan.base} adding: ${plan.files.map((f) => f.path).join(', ')}`);
    if (!flag('yes') && !(await confirm('Open it?'))) return console.log('Not created.');
    try {
      const pr = createWorkflowPr(repo, r, ids);
      console.log(`  opened ${pr.url} (branch ${pr.branch})`);
    } catch (e) {
      const msg = String(e.stderr || e.message).split('\n')[0];
      console.log(`  could not open the pull request: ${msg}`);
      console.log(
        '  The bot needs Contents, Pull requests and Workflows write access (rulesets auth); --as-user uses your gh login instead.'
      );
      process.exitCode = 1;
    }
    return;
  }
  if (!dir) {
    console.log(
      '\nOpen a pull request with them using --apply, or save them with --write <dir>, then review and commit.'
    );
    return;
  }
  for (const s of r.suggestions) {
    const target = join(dir, s.path);
    mkdirSync(join(target, '..'), { recursive: true });
    try {
      writeFileSync(target, s.yaml, { flag: flag('force') ? 'w' : 'wx' });
      console.log(`  wrote ${target}`);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      console.log(`  kept ${target} (exists; --force overwrites)`);
    }
  }
  console.log('\nOnce merged and run, the new checks can be required: commitsmith rulesets ' + repo);
}

/** `rulesets list [repo]`: every ruleset on a repo, ours and others (loaded from GitHub and cached); --all-repos prints the cache. */
async function listWorkflow(db) {
  if (flag('all-repos')) {
    const rows = db.repos().filter((r) => db.applied(r.full_name).length);
    if (!rows.length)
      return console.log('Nothing cached yet. Open a repo or run: commitsmith rulesets list <owner/repo>');
    for (const r of rows) {
      console.log(r.full_name);
      for (const a of db.applied(r.full_name))
        console.log(`  ${a.custom ? 'other' : 'ours '}  ${describeRuleset({ ...a, id: a.ruleset_id })}`);
    }
    return;
  }
  const repo = opt('repo') || positional() || lib.currentRepo();
  const rows = lib.readAllRulesets(repo);
  if (db.repo(repo)) db.replaceApplied(repo, rows);
  console.log(repo);
  if (!rows.length) return console.log('  no rulesets');
  for (const r of rows) {
    console.log(
      `  ${r.custom ? 'other' : 'ours '}  ${describeRuleset(r)}${r.checks.length ? `  checks: ${r.checks.join(', ')}` : ''}`
    );
  }
}

/** `rulesets delete`: remove our protect-* rulesets (or the ones named with --name) from one repo or every repo that has them. */
async function deleteWorkflow(db) {
  const names = csv(opt('name'));
  // --all-repos checks every cached repo live (one read each): the cache of applied rulesets is only filled on demand.
  const repos = flag('all-repos')
    ? db.repos().map((r) => r.full_name)
    : [opt('repo') || positional() || lib.currentRepo()];
  if (!repos.length) return console.log('No cached repos. Run: commitsmith rulesets sync');
  console.log(`Deleting: ${names.length ? names.join(', ') : 'every protect-<branch> and protect-tags ruleset'}`);

  const plans = [];
  for (const repo of repos) {
    await auth.ensureFresh();
    let p;
    try {
      p = lib.planDeletion(repo, names);
    } catch (e) {
      console.log(`\n${repo}\n  could not read rulesets: ${String(e.stderr || e.message).split('\n')[0]}`);
      continue;
    }
    console.log(`\n${repo}`);
    for (const t of p.targets) console.log(`  DELETE ${t.name} (id ${t.id})`);
    for (const m of p.missing) console.log(`  absent ${m}`);
    if (p.targets.length) plans.push({ repo, targets: p.targets });
  }
  const total = plans.reduce((n, p) => n + p.targets.length, 0);
  if (!total) return console.log('\nNothing to delete.');
  if (!flag('apply'))
    return console.log(
      `\n${total} ruleset(s) in ${plans.length} repo(s) would be deleted. Dry run (use --apply to delete).`
    );
  const customNames = names.some((n) => !lib.isOurRuleset(n));
  if (
    !flag('yes') &&
    !(await confirm(
      `\nDelete ${total} ruleset(s) from ${plans.length} repo(s)${customNames ? ' (including rulesets not created by this tool)' : ''}? This cannot be undone`
    ))
  )
    return console.log('Not deleted.');
  for (const { repo, targets } of plans) {
    await auth.ensureFresh();
    console.log(`\n${repo}`);
    for (const r of lib.deleteRulesets(repo, targets)) console.log(`  ${r.name}: ${r.result}`);
    try {
      db.replaceApplied(repo, lib.readAllRulesets(repo));
    } catch {
      /* the cache refreshes on the next sync */
    }
  }
}

async function main() {
  if (cmd === 'auth') return authWorkflow();
  const { GITHUB_BOT } = await loadConfig();
  auth = await setupAuth({ mode: flag('as-user') ? 'user' : flag('as-bot') ? 'bot' : 'auto', bot: GITHUB_BOT });
  console.log(`Acting as: ${auth.label}`);
  if (auth.kind === 'app' && !auth.installations.length)
    console.log('  (the App has no installations; see: commitsmith rulesets auth)');
  const db = openDb(opt('db'));
  try {
    if (cmd === 'sync') {
      const r = await syncAll(db, lib, {
        owner: opt('owner'),
        includeArchived: opt('repos') === 'all' || flag('include-archived'),
        include: csv(opt('include')),
        exclude: csv(opt('exclude')),
        skipForks: flag('skip-forks'),
        visibility: ['public', 'private', 'all'].includes(opt('visibility')) ? opt('visibility') : 'public',
        since: lib.parseSince(opt('since')),
        concurrency: Number.parseInt(opt('concurrency', '3'), 10),
        maxAgeMin: Number.parseInt(opt('max-age', '0'), 10),
        force: flag('force'),
        log: (m) => console.log(m),
      });
      if (r.rateLimited) {
        console.log('Stopped: GitHub rate limit reached. ' + JSON.stringify(await lib.rateLimit()));
        console.log('Re-run with --max-age to continue; already-synced repos are skipped.');
      }
      if (r.failed.length) console.log('Failed: ' + r.failed.join(', '));
      return console.log(
        `Synced ${r.synced}/${r.total} repos${r.inactive ? ` (${r.inactive} older than --since, skipped)` : ''} (${r.skipped} fresh, skipped) into ${db.path}`
      );
    }

    if (cmd === 'exclude') {
      const [action, pattern] = rest;
      if (action === 'add' && pattern) {
        db.addExclude(pattern);
        const gone = db.purgeExcluded(lib.matchesAny);
        if (gone.length) console.log('Removed from cache: ' + gone.join(', '));
      } else if (action === 'rm' && pattern) db.removeExclude(pattern);
      else if (action) return console.log('Usage: exclude [add|rm <pattern>]   e.g. exclude add "some-org/*"');
      console.log(db.excludes().join('\n') || '(no exclusions)');
      return;
    }

    if (cmd === 'profile') {
      if (opt('checks')) {
        const checks = csv(opt('checks'));
        if (opt('name') && !/^[\w .+-]{1,60}$/.test(opt('name')))
          throw new Error('Bad --name: use up to 60 letters, digits, spaces, . + - or _.');
        const auto = opt('name') ? { name: opt('name'), existing: false } : lib.autoProfileName(checks, db.profiles());
        if (!auto.existing) db.saveProfile(auto.name, checks);
        console.log(`${auto.existing ? 'Profile with these checks already exists' : 'Saved profile'}: ${auto.name}`);
      }
      for (const p of db.profiles()) console.log(`${p.name}: ${p.checks.join(', ')}`);
      return;
    }

    if (cmd === 'delete') return await deleteWorkflow(db);
    if (cmd === 'list') return await listWorkflow(db);
    if (cmd === 'workflows') return await workflowsCommand();

    if (cmd === 'ui') {
      const { url } = startUi(db, { port: Number.parseInt(opt('port', '4817'), 10), auth, bypass: bypassOptions() });
      console.log(`Ruleset UI: ${url}\n(local only; Ctrl+C to stop)`);
      return await new Promise(() => {});
    }

    if (cmd === 'bulk') {
      const view = opt('repos', 'active'); // active | all | archived
      const all = db.repos().filter((r) => view === 'all' || (view === 'archived') === !!r.archived);
      if (!all.length) return console.log('No cached repos. Run: commitsmith rulesets sync');
      const filter = (await ask('Filter repos (substring, blank = all)')).toLowerCase();
      const list = all.filter((r) => r.full_name.toLowerCase().includes(filter));
      list.forEach((r, i) => console.log(`  ${i + 1}) ${r.full_name}  [${branchLabel(r)}]`));
      const chosen = pickFrom(await ask('Repos: numbers (1,3-5), a=all, n=none'), list, (r) => r.full_name);
      if (!chosen.length) return console.log('Nothing selected.');
      // Branches for every selected repo; blank = develop and main, or the default branch when neither exists.
      const wantBranches = opt('branches')
        ? csv(opt('branches'))
        : csv(await ask('Branches to protect (blank = develop/main, else the default branch)'));
      const profiles = db.profiles();
      let profile = null;
      if (profiles.length) {
        profiles.forEach((p, i) => console.log(`  ${i + 1}) profile ${p.name}: ${p.checks.join(', ')}`));
        const pn = await ask('Profile number (blank = choose checks per repo)');
        profile = profiles[Number.parseInt(pn, 10) - 1] || null;
      }
      for (const repo of chosen) {
        await auth.ensureFresh();
        console.log(`\n${repo}`);
        const info = db.repo(repo);
        const branchChecks = {};
        const existingBranches = wantBranches.length ? lib.listBranches(repo) : info.branches;
        const present = wantBranches.length
          ? wantBranches.filter((b) => existingBranches.includes(b))
          : lib.defaultBranchSelection(info.branches, info.default_branch);
        for (const b of wantBranches.filter((b) => !existingBranches.includes(b)))
          console.log(`  skipping ${b}: no such branch`);
        if (!present.length) {
          console.log('  no branch to protect here');
          continue;
        }
        const found = (b) => (['develop', 'main'].includes(b) ? db.checks(repo, b) : lib.discoverChecks(repo, b));
        const foundBy = Object.fromEntries(present.map((b) => [b, found(b)]));
        const live = readLive(repo, db, { strict: flag('yes') && !profile && !opt('checks') });
        const suggestion = profile ? null : await getSuggestion(repo, foundBy);
        for (const b of present) {
          const found = foundBy[b];
          branchChecks[b] = profile
            ? profile.checks.filter((c) => found.some((f) => f.name === c))
            : await chooseChecks(b, found, suggestion?.[b], live[b]);
          console.log(`  ${b}: ${branchChecks[b].join(', ') || 'no required checks'}`);
        }
        const p = await runRepo(repo, branchChecks, db, null, await wantTags(suggestion));
        await applyIfAsked(repo, p, db);
      }
      return;
    }

    // Default: single repo.
    const repo = opt('repo') || positional() || lib.currentRepo();
    console.log(`Repo: ${repo}`);
    const existing = lib.listBranches(repo);
    const defaultBranch =
      db?.repo(repo)?.default_branch || lib.ghJson('api', `repos/${repo}`, '--jq', '{d: .default_branch}').d;
    let branches = csv(opt('branches'));
    if (!branches.length)
      branches = csv(
        await ask(
          `Branches to protect. Existing: ${existing.join(', ')}`,
          lib.defaultBranchSelection(existing, defaultBranch).join(',')
        )
      );
    const fixed = opt('checks') ? csv(opt('checks')) : null;
    const branchChecks = {};
    const target = branches.filter((x) => existing.includes(x));
    const discovered = Object.fromEntries(target.map((b) => [b, lib.discoverChecks(repo, b)]));
    const live = readLive(repo, db, { strict: flag('yes') && !fixed });
    if (target.length && target.every((b) => !discovered[b].length))
      console.log(
        `\nNo CI checks reported on ${target.join(', ')}. Run \`commitsmith rulesets workflows ${repo}\` to see which workflows to add first.`
      );
    const suggestion = fixed ? null : await getSuggestion(repo, discovered);
    for (const b of target) {
      console.log(`\n${b}:`);
      branchChecks[b] = fixed ?? (await chooseChecks(b, discovered[b], suggestion?.[b], live[b]));
      console.log(`  -> ${branchChecks[b].join(', ') || 'no required status checks'}`);
    }
    const missing = branches.filter((b) => !existing.includes(b));
    if (missing.length) console.log(`Skipping missing branches: ${missing.join(', ')}`);
    console.log('');
    const p = await runRepo(repo, branchChecks, db, opt('out', '.github/rulesets'), await wantTags(suggestion));
    await applyIfAsked(repo, p, db);
  } finally {
    db.close();
  }
}

/** Entry point for `commitsmith rulesets …`; argv is everything after the word "rulesets". */
export async function runRulesetsMode(argv) {
  cmd = ['sync', 'bulk', 'ui', 'profile', 'exclude', 'auth', 'delete', 'list', 'workflows'].includes(argv[0])
    ? argv[0]
    : null;
  rest = cmd ? argv.slice(1) : argv;
  ({ openDb, syncAll } = await import('./db.mjs'));
  ({ startUi } = await import('./ui.mjs'));
  rl = createInterface({ input: process.stdin });
  lines = rl[Symbol.asyncIterator]();
  try {
    await main();
  } catch (e) {
    console.error(e.stderr?.toString() || e.message);
    process.exitCode = 1;
  } finally {
    rl.close();
  }
}
