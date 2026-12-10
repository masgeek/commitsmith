#!/usr/bin/env node
// GitHub ruleset generator: interactive CLI + local web UI, backed by a local SQLite cache.
//
//   node scripts/gen-rulesets.mjs [repo]        interactive, one repo (default: current repo)
//   node scripts/gen-rulesets.mjs sync          cache all your admin repos, branches and check names
//                                               (--exclude a,org/*  --include x/*  --skip-forks  --concurrency 3 (batches), --max-age <minutes> to skip fresh repos, --force)
//   node scripts/gen-rulesets.mjs bulk          pick several repos + a profile, plan, then apply
//   node scripts/gen-rulesets.mjs ui            local web UI (127.0.0.1 only)
//   node scripts/gen-rulesets.mjs exclude       list/add/rm saved exclusions (exclude add "org/*")
//   node scripts/gen-rulesets.mjs profile       list/save profiles (--name n --checks "a,b")
//
// Common flags: --owner <login>  --repos active|all (default active; all includes archived)  --branches develop,main  --out <dir>
//   --checks "a,b" (skip prompts)  --no-tags  --apply  --yes  --port <n>  --db <path>
// Everything is a dry run unless --apply is given. Rulesets with other names that overlap
// are reported and never modified from the CLI.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { openDb, syncAll } from './rulesets/db.mjs';
import * as lib from './rulesets/lib.mjs';
import { startUi } from './rulesets/ui.mjs';

const argv = process.argv.slice(2);
const cmd = ['sync', 'bulk', 'ui', 'profile', 'exclude'].includes(argv[0]) ? argv[0] : null;
const rest = cmd ? argv.slice(1) : argv;
const flag = (n) => rest.includes(`--${n}`);
const opt = (n, d) => {
  const i = rest.indexOf(`--${n}`);
  return i >= 0 && rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : d;
};
const positional = rest.find(
  (a, i) =>
    !a.startsWith('--') && !(rest[i - 1]?.startsWith('--') && !/^--(no-|include|apply|yes|admin)/.test(rest[i - 1]))
);

const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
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

async function chooseChecks(branch, found) {
  if (flag('yes') && !opt('checks')) return [];
  if (found.length) {
    console.log(`  Checks seen on recent ${branch} commits:`);
    found.forEach((c, i) => console.log(`    ${i + 1}) ${c.name}  (${c.app})`));
  } else console.log(`  No check runs found for ${branch}.`);
  return pickFrom(
    await ask(`  Required checks for ${branch}: numbers (1,3-4), a=all, n=none, or names separated by ";"`, 'n'),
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

async function runRepo(repo, branchChecks, db, outDir) {
  const info = db?.repo(repo);
  const defaultBranch = info?.default_branch || lib.ghJson('api', `repos/${repo}`, '--jq', '{d: .default_branch}').d;
  const { rulesets, skipped } = lib.buildRulesets({
    branchChecks,
    tags: !flag('no-tags'),
    bypass: lib.bypassActors({
      botAppId: Number.parseInt(opt('bot-app-id', String(lib.DEFAULT_BOT_APP_ID)), 10),
      adminBypass: !flag('no-admin-bypass'),
    }),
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
    const live = lib.ghJson('api', `repos/${repo}/rulesets`);
    for (const x of p.plan) db.markApplied(repo, x.name, live.find((e) => e.name === x.name)?.id);
  }
}

async function main() {
  const db = openDb(opt('db'));
  try {
    if (cmd === 'sync') {
      const r = await syncAll(db, lib, {
        owner: opt('owner'),
        includeArchived: opt('repos') === 'all' || flag('include-archived'),
        include: csv(opt('include')),
        exclude: csv(opt('exclude')),
        skipForks: flag('skip-forks'),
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
      return console.log(`Synced ${r.synced}/${r.total} repos (${r.skipped} fresh, skipped) into ${db.path}`);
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
      if (opt('name') && opt('checks')) db.saveProfile(opt('name'), csv(opt('checks')));
      for (const p of db.profiles()) console.log(`${p.name}: ${p.checks.join(', ')}`);
      return;
    }

    if (cmd === 'ui') {
      const { url } = startUi(db, { port: Number.parseInt(opt('port', '4817'), 10) });
      console.log(`Ruleset UI: ${url}\n(local only; Ctrl+C to stop)`);
      return await new Promise(() => {});
    }

    if (cmd === 'bulk') {
      const view = opt('repos', 'active'); // active | all | archived
      const all = db.repos().filter((r) => view === 'all' || (view === 'archived') === !!r.archived);
      if (!all.length) return console.log('No cached repos. Run: node scripts/gen-rulesets.mjs sync');
      const filter = (await ask('Filter repos (substring, blank = all)')).toLowerCase();
      const list = all.filter((r) => r.full_name.toLowerCase().includes(filter));
      list.forEach((r, i) =>
        console.log(
          `  ${i + 1}) ${r.full_name}  [${r.branches.filter((b) => ['develop', 'main'].includes(b)).join(',') || 'no develop/main'}]`
        )
      );
      const chosen = pickFrom(await ask('Repos: numbers (1,3-5), a=all, n=none'), list, (r) => r.full_name);
      if (!chosen.length) return console.log('Nothing selected.');
      const profiles = db.profiles();
      let profile = null;
      if (profiles.length) {
        profiles.forEach((p, i) => console.log(`  ${i + 1}) profile ${p.name}: ${p.checks.join(', ')}`));
        const pn = await ask('Profile number (blank = choose checks per repo)');
        profile = profiles[Number.parseInt(pn, 10) - 1] || null;
      }
      for (const repo of chosen) {
        console.log(`\n${repo}`);
        const info = db.repo(repo);
        const branchChecks = {};
        for (const b of ['develop', 'main'].filter((x) => info.branches.includes(x))) {
          const found = db.checks(repo, b);
          branchChecks[b] = profile
            ? profile.checks.filter((c) => found.some((f) => f.name === c))
            : await chooseChecks(b, found);
          console.log(`  ${b}: ${branchChecks[b].join(', ') || 'no required checks'}`);
        }
        const p = await runRepo(repo, branchChecks, db, null);
        await applyIfAsked(repo, p, db);
      }
      return;
    }

    // Default: single repo.
    const repo = opt('repo') || positional || lib.currentRepo();
    console.log(`Repo: ${repo}`);
    const existing = lib.listBranches(repo);
    let branches = csv(opt('branches'));
    if (!branches.length)
      branches = csv(
        await ask(
          `Branches to protect. Existing: ${existing.join(', ')}`,
          ['develop', 'main'].filter((b) => existing.includes(b)).join(',')
        )
      );
    const fixed = opt('checks') ? csv(opt('checks')) : null;
    const branchChecks = {};
    for (const b of branches.filter((x) => existing.includes(x))) {
      console.log(`\n${b}:`);
      branchChecks[b] = fixed ?? (await chooseChecks(b, lib.discoverChecks(repo, b)));
      console.log(`  -> ${branchChecks[b].join(', ') || 'no required status checks'}`);
    }
    const missing = branches.filter((b) => !existing.includes(b));
    if (missing.length) console.log(`Skipping missing branches: ${missing.join(', ')}`);
    console.log('');
    const p = await runRepo(repo, branchChecks, null, opt('out', '.github/rulesets'));
    await applyIfAsked(repo, p, db);
  } finally {
    db.close();
  }
}

main()
  .catch((e) => {
    console.error(e.stderr?.toString() || e.message);
    process.exitCode = 1;
  })
  .finally(() => rl.close());
