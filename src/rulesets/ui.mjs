// Local web UI for the ruleset tooling. Binds to 127.0.0.1 only; every /api call needs a per-run token.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import * as lib from './lib.mjs';
import { syncAll } from './db.mjs';
import { PAGE } from './page.mjs';

const REPO_RE = /^[\w.-]+\/[\w.-]+$/;
const BRANCH_RE = /^[\w./-]{1,100}$/;

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > 1e6) reject(new Error('body too large'));
    });
    req.on('end', () => {
      try {
        resolve(s ? JSON.parse(s) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

function cleanSelection(body, db) {
  const repo = body.repo;
  if (!REPO_RE.test(repo || '') || !db.repo(repo)) throw new Error('unknown repo (sync first)');
  const branchChecks = {};
  for (const [b, checks] of Object.entries(body.branchChecks || {})) {
    if (!BRANCH_RE.test(b)) throw new Error(`bad branch ${b}`);
    if (!Array.isArray(checks) || checks.some((c) => typeof c !== 'string' || !c.trim() || c.length > 200))
      throw new Error(`bad checks for ${b}`);
    branchChecks[b] = [...new Set(checks.map((c) => c.trim()))];
  }
  return { repo, branchChecks, tags: body.tags !== false, overwrite: body.overwrite || {} };
}

function makePlan(sel, db, bypassOpts = {}) {
  const r = db.repo(sel.repo);
  const bypass = lib.bypassActors(bypassOpts);
  const { rulesets, skipped } = lib.buildRulesets({
    branchChecks: sel.branchChecks,
    tags: sel.tags,
    bypass,
    existingBranches: lib.listBranches(sel.repo),
  });
  return { ...lib.planRulesets(sel.repo, rulesets, r.default_branch), skipped };
}

// Last AI workflow evaluation per repo (in memory, this run only).
const aiWorkflows = new Map();

export function startUi(db, { port = 4817, auth = null, bypass: bypassOpts = {} } = {}) {
  // --watch keeps the token stable across restarts so the open page can reconnect on its own.
  const token = process.env.RULESETS_UI_TOKEN || randomBytes(24).toString('hex');
  const boot = randomBytes(6).toString('hex');
  // One background sync at a time; the page polls /api/job for progress.
  let job = null;
  let jobSeq = 0;
  const startSync = (opts) => {
    if (job?.running) throw new Error('A sync is already running.');
    const j = { id: String(++jobSeq), running: true, done: 0, total: 0, line: '', result: null, error: null };
    job = j;
    syncAll(db, lib, {
      ...opts,
      log: (m) => {
        const x = /^\[(\d+)\/(\d+)\]\s*(.*)$/.exec(m);
        if (x) Object.assign(j, { done: Number(x[1]), total: Number(x[2]), line: x[3] });
      },
    })
      .then((r) => (j.result = r))
      .catch((e) => (j.error = String(e.stderr || e.message).split('\n')[0]))
      .finally(() => (j.running = false));
    return j.id;
  };
  const server = createServer(async (req, res) => {
    const send = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      // Reject DNS-rebinding: only accept our own host name.
      const host = req.headers.host || '';
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(403, { error: 'bad host' });
      const url = new URL(req.url, `http://${host}`);
      if (url.pathname === '/') return send(200, PAGE, 'text/html; charset=utf-8');
      if (!url.pathname.startsWith('/api/')) return send(404, { error: 'not found' });
      if (req.headers['x-token'] !== token) return send(401, { error: 'bad token' });
      await auth?.ensureFresh();

      const route = `${req.method} ${url.pathname}`;
      if (route === 'GET /api/ping') return send(200, { boot });
      if (route === 'GET /api/repos')
        return send(
          200,
          db.repos().map((r) => ({ ...r, applied: db.applied(r.full_name) }))
        );
      if (route === 'GET /api/profiles') return send(200, db.profiles());
      if (route === 'GET /api/checks') {
        const repo = url.searchParams.get('repo') || '';
        if (!db.repo(repo)) return send(404, { error: 'unknown repo' });
        const out = {};
        for (const b of ['develop', 'main']) out[b] = db.checks(repo, b);
        // Any other branch the page asks for: read live from GitHub (only develop/main are cached by sync).
        for (const b of (url.searchParams.get('branches') || '').split(',').filter(Boolean)) {
          if (!BRANCH_RE.test(b)) return send(400, { error: `bad branch ${b}` });
          if (!out[b]) out[b] = await lib.discoverChecksAsync(repo, b);
        }
        return send(200, out);
      }
      const body = req.method === 'POST' ? await parseBody(req) : {};
      if (route === 'POST /api/profiles') {
        if (!Array.isArray(body.checks)) throw new Error('bad profile');
        const checks = body.checks.map(String);
        const given = String(body.name || '').trim();
        if (given && !/^[\w .+-]{1,60}$/.test(given)) throw new Error('bad profile name');
        // No name given: derive it from the checks (an identical profile is reused, a clash gets a suffix).
        const auto = given ? { name: given, existing: false } : lib.autoProfileName(checks, db.profiles());
        if (!auto.existing) db.saveProfile(auto.name, checks);
        return send(200, { ok: true, name: auto.name, existing: auto.existing });
      }
      if (route === 'GET /api/excludes') return send(200, db.excludes());
      if (route === 'POST /api/excludes') {
        const p = String(body.pattern || '').trim();
        if (!/^[\w.*-]+(\/[\w.*-]+)?$/.test(p)) throw new Error('bad pattern');
        if (body.remove) db.removeExclude(p);
        else {
          db.addExclude(p);
          db.purgeExcluded(lib.matchesAny);
        }
        return send(200, db.excludes());
      }
      if (route === 'POST /api/sync') {
        const id = startSync({
          owner: body.owner || undefined,
          includeArchived: body.scope === 'all',
          visibility: ['public', 'private', 'all'].includes(body.visibility) ? body.visibility : 'public',
          since: lib.parseSince(body.since),
          maxAgeMin: 10,
        });
        return send(200, { job: id });
      }
      if (route === 'GET /api/job') {
        if (!job || job.id !== url.searchParams.get('id')) return send(404, { error: 'unknown job' });
        return send(200, job);
      }
      if (route === 'GET /api/info')
        return send(200, { auth: auth?.label || 'your gh login', authKind: auth?.kind || 'user', db: db.path });
      if (route === 'POST /api/rulesets') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const list = lib.ghJson('api', `repos/${body.repo}/rulesets`);
        return send(
          200,
          list.map((e) => lib.ghJson('api', `repos/${body.repo}/rulesets/${e.id}`))
        );
      }
      if (route === 'POST /api/delete') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const ids = Array.isArray(body.ids) ? body.ids.map(Number) : [];
        if (!ids.length || ids.some((i) => !Number.isInteger(i) || i <= 0)) throw new Error('no rulesets selected');
        // Only rulesets that exist on the repo right now can be deleted; ids come from the page, so re-check them.
        const live = lib.ghJson('api', `repos/${body.repo}/rulesets`).filter((e) => ids.includes(e.id));
        if (live.length !== new Set(ids).size) throw new Error('a selected ruleset no longer exists; reload the list');
        const results = lib.deleteRulesets(
          body.repo,
          live.map((e) => ({ id: e.id, name: e.name }))
        );
        db.replaceApplied(body.repo, lib.readAllRulesets(body.repo));
        return send(200, { results });
      }
      if (route === 'POST /api/live') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const rows = lib.readAllRulesets(body.repo);
        db.replaceApplied(body.repo, rows);
        return send(200, db.applied(body.repo));
      }
      if (route === 'POST /api/refresh') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo');
        const branches = lib.listBranches(body.repo);
        db.upsertRepo(db.repo(body.repo), branches);
        for (const b of ['develop', 'main'].filter((x) => branches.includes(x)))
          db.saveChecks(body.repo, b, lib.discoverChecks(body.repo, b));
        return send(200, { ok: true });
      }
      if (route === 'POST /api/suggest') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const probe = await (await import('../providers/index.mjs')).probeProvider();
        if (!probe.ok) throw new Error(probe.message);
        const checks = { develop: db.checks(body.repo, 'develop'), main: db.checks(body.repo, 'main') };
        const s = await (await import('./suggest.mjs')).suggestChecks({ repo: body.repo, checks });
        if (!s) throw new Error('the model returned no usable suggestion');
        return send(200, s);
      }
      if (route === 'POST /api/branches') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const all = await lib.listBranchesAsync(body.repo);
        const def = db.repo(body.repo).default_branch;
        db.upsertRepo(db.repo(body.repo), all); // keep the cached branch list current
        return send(200, { branches: all, default: def, selected: lib.defaultBranchSelection(all, def) });
      }
      if (route === 'POST /api/workflows' || route === 'POST /api/workflows/create') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo (sync first)');
        const branches = Array.isArray(body.branches) ? body.branches.map(String) : [];
        if (branches.some((b) => !BRANCH_RE.test(b))) throw new Error('bad branch name');
        const wf = await import('./workflows.mjs');
        // The suggestions are recomputed here; the page only says which ones (by id) and which branches.
        // AI results are remembered per repo so "create" uses exactly the workflows the user reviewed.
        let result;
        if (route === 'POST /api/workflows/create' && body.ai) {
          result = aiWorkflows.get(body.repo);
          if (!result) throw new Error('evaluate with AI again: that result is no longer available');
        } else {
          result = await wf.evaluateRepo(body.repo, { branches });
          if (body.ai) {
            const probe = await (await import('../providers/index.mjs')).probeProvider();
            if (!probe.ok) throw new Error(probe.message);
            result = await (await import('./workflows-ai.mjs')).aiEvaluate(body.repo, result, result.branches);
            aiWorkflows.set(body.repo, result);
          }
        }
        if (route === 'POST /api/workflows') return send(200, result);
        const ids = Array.isArray(body.ids) ? body.ids.map(String) : [];
        if (!ids.length || ids.some((i) => !/^[\w-]+$/.test(i))) throw new Error('no workflows selected');
        return send(200, wf.createWorkflowPr(body.repo, result, ids));
      }
      if (route === 'POST /api/plan') return send(200, makePlan(cleanSelection(body, db), db, bypassOpts));
      if (route === 'POST /api/apply') {
        const sel = cleanSelection(body, db);
        const plan = makePlan(sel, db, bypassOpts);
        const results = lib.applyPlan(sel.repo, plan, { overwrite: sel.overwrite });
        db.replaceApplied(sel.repo, lib.readAllRulesets(sel.repo));
        return send(200, { results });
      }
      return send(404, { error: 'not found' });
    } catch (e) {
      return send(400, { error: String(e.stderr || e.message).split('\n')[0] });
    }
  });
  server.listen(port, '127.0.0.1');
  return { server, url: `http://127.0.0.1:${port}/?t=${token}` };
}
