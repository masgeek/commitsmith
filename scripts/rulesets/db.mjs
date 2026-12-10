// Local SQLite store (node:sqlite) caching repos, discovered checks, profiles and applied rulesets.
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function defaultDbPath() {
  return process.env.RULESETS_DB || join(homedir(), '.config', 'commitsmith-rulesets', 'rulesets.db');
}

export function openDb(path = defaultDbPath()) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS repos (
      full_name TEXT PRIMARY KEY, default_branch TEXT, archived INTEGER, fork INTEGER,
      admin INTEGER, private INTEGER, branches TEXT, synced_at TEXT
    );
    CREATE TABLE IF NOT EXISTS checks (
      repo TEXT, branch TEXT, name TEXT, app TEXT, seen_at TEXT,
      PRIMARY KEY (repo, branch, name)
    );
    CREATE TABLE IF NOT EXISTS excluded (pattern TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS profiles (name TEXT PRIMARY KEY, checks TEXT);
    CREATE TABLE IF NOT EXISTS applied (
      repo TEXT, name TEXT, ruleset_id INTEGER, applied_at TEXT, PRIMARY KEY (repo, name)
    );
  `);
  const now = () => new Date().toISOString();
  return {
    path,
    close: () => db.close(),
    upsertRepo(r, branches) {
      db.prepare(
        `INSERT INTO repos VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(full_name) DO UPDATE SET default_branch=excluded.default_branch, archived=excluded.archived,
           fork=excluded.fork, admin=excluded.admin, private=excluded.private, branches=excluded.branches, synced_at=excluded.synced_at`
      ).run(
        r.full_name,
        r.default_branch,
        r.archived,
        r.fork,
        r.admin,
        r.private,
        JSON.stringify(branches ?? []),
        now()
      );
    },
    repos() {
      return db
        .prepare('SELECT * FROM repos ORDER BY full_name')
        .all()
        .map((r) => ({ ...r, branches: JSON.parse(r.branches || '[]') }));
    },
    repo(name) {
      const r = db.prepare('SELECT * FROM repos WHERE full_name=?').get(name);
      return r && { ...r, branches: JSON.parse(r.branches || '[]') };
    },
    saveChecks(repo, branch, checks) {
      db.prepare('DELETE FROM checks WHERE repo=? AND branch=?').run(repo, branch);
      const ins = db.prepare('INSERT INTO checks VALUES (?,?,?,?,?)');
      for (const c of checks) ins.run(repo, branch, c.name, c.app ?? '', now());
    },
    checks(repo, branch) {
      return db.prepare('SELECT name, app FROM checks WHERE repo=? AND branch=? ORDER BY name').all(repo, branch);
    },
    saveProfile(name, checks) {
      db.prepare('INSERT INTO profiles VALUES (?,?) ON CONFLICT(name) DO UPDATE SET checks=excluded.checks').run(
        name,
        JSON.stringify(checks)
      );
    },
    profiles() {
      return db
        .prepare('SELECT * FROM profiles ORDER BY name')
        .all()
        .map((p) => ({ name: p.name, checks: JSON.parse(p.checks) }));
    },
    excludes() {
      return db
        .prepare('SELECT pattern FROM excluded ORDER BY pattern')
        .all()
        .map((r) => r.pattern);
    },
    addExclude(p) {
      db.prepare('INSERT OR IGNORE INTO excluded VALUES (?)').run(p);
    },
    removeExclude(p) {
      db.prepare('DELETE FROM excluded WHERE pattern=?').run(p);
    },
    removeRepo(name) {
      for (const t of ['repos', 'checks', 'applied'])
        db.prepare(`DELETE FROM ${t} WHERE ${t === 'repos' ? 'full_name' : 'repo'}=?`).run(name);
    },
    // Drop cached repos matching the saved exclusions; returns the removed names.
    purgeExcluded(matches) {
      const gone = this.repos().filter((r) => matches(r.full_name, this.excludes()));
      for (const r of gone) this.removeRepo(r.full_name);
      return gone.map((r) => r.full_name);
    },
    markApplied(repo, name, id) {
      db.prepare(
        `INSERT INTO applied VALUES (?,?,?,?) ON CONFLICT(repo,name) DO UPDATE SET ruleset_id=excluded.ruleset_id, applied_at=excluded.applied_at`
      ).run(repo, name, id ?? null, now());
    },
    applied(repo) {
      return db.prepare('SELECT name, ruleset_id, applied_at FROM applied WHERE repo=?').all(repo);
    },
  };
}

// Fetch repos + branches + checks from GitHub into the DB, `concurrency` repos at a time.
// Repos synced within `maxAgeMin` minutes are skipped unless force is set.
export async function syncAll(
  db,
  lib,
  {
    owner,
    includeArchived = false,
    include = [],
    exclude = [],
    skipForks = false,
    concurrency = 3,
    batchSize = 20,
    maxAgeMin = 0,
    force = false,
    log = () => {},
  } = {}
) {
  const cutoff = Date.now() - maxAgeMin * 60000;
  const cached = new Map(db.repos().map((r) => [r.full_name, r.synced_at]));
  const repos = lib
    .filterRepos(await lib.listReposAsync({ owner, includeArchived }), {
      include,
      exclude: [...exclude, ...db.excludes()],
      skipForks,
    })
    .filter((r) => r.admin);
  db.purgeExcluded(lib.matchesAny);
  // Active-only sync drops previously cached archived repos so the views stay consistent.
  if (!includeArchived) for (const r of db.repos().filter((x) => x.archived)) db.removeRepo(r.full_name);
  const todo = repos.filter((r) => force || !maxAgeMin || !(Date.parse(cached.get(r.full_name)) > cutoff));
  let done = 0;
  const failed = [];
  let rateLimited = null;
  const batches = [];
  for (let k = 0; k < todo.length; k += batchSize) batches.push(todo.slice(k, k + batchSize));
  await lib.pool(batches, concurrency, async (batch) => {
    if (rateLimited) return;
    try {
      const res = await lib.fetchChecksBatch(batch.map((r) => r.full_name));
      for (const r of batch) {
        const found = res.get(r.full_name);
        if (!found) {
          failed.push(r.full_name);
          log(`[${++done}/${todo.length}] ${r.full_name} skipped: not readable`);
          continue;
        }
        const wanted = ['develop', 'main'].filter((b) => found[b]);
        db.upsertRepo(r, wanted);
        for (const b of wanted) db.saveChecks(r.full_name, b, found[b]);
        log(`[${++done}/${todo.length}] ${r.full_name}`);
      }
    } catch (e) {
      if (lib.isRateLimit(e)) rateLimited = String(e.stderr || e.message).split('\n')[0];
      else {
        failed.push(...batch.map((r) => r.full_name));
        log(`batch failed: ${String(e.stderr || e.message).split('\n')[0]}`);
      }
    }
  });
  return {
    total: repos.length,
    synced: done - failed.length,
    skipped: repos.length - todo.length,
    failed,
    rateLimited,
  };
}
