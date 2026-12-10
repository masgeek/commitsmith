// Local web UI for the ruleset tooling. Binds to 127.0.0.1 only; every /api call needs a per-run token.
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import * as lib from './lib.mjs';
import { syncAll } from './db.mjs';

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

function makePlan(sel, db) {
  const r = db.repo(sel.repo);
  const bypass = lib.bypassActors();
  const { rulesets, skipped } = lib.buildRulesets({
    branchChecks: sel.branchChecks,
    tags: sel.tags,
    bypass,
    existingBranches: lib.listBranches(sel.repo),
  });
  return { ...lib.planRulesets(sel.repo, rulesets, r.default_branch), skipped };
}

export function startUi(db, { port = 4817 } = {}) {
  const token = randomBytes(24).toString('hex');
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

      const route = `${req.method} ${url.pathname}`;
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
        return send(200, out);
      }
      const body = req.method === 'POST' ? await parseBody(req) : {};
      if (route === 'POST /api/profiles') {
        if (!/^[\w .-]{1,60}$/.test(body.name || '') || !Array.isArray(body.checks)) throw new Error('bad profile');
        db.saveProfile(body.name, body.checks.map(String));
        return send(200, { ok: true });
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
        return send(
          200,
          await syncAll(db, lib, {
            owner: body.owner || undefined,
            includeArchived: body.scope === 'all',
            maxAgeMin: 10,
          })
        );
      }
      if (route === 'POST /api/refresh') {
        if (!REPO_RE.test(body.repo || '') || !db.repo(body.repo)) throw new Error('unknown repo');
        const branches = lib.listBranches(body.repo);
        db.upsertRepo(db.repo(body.repo), branches);
        for (const b of ['develop', 'main'].filter((x) => branches.includes(x)))
          db.saveChecks(body.repo, b, lib.discoverChecks(body.repo, b));
        return send(200, { ok: true });
      }
      if (route === 'POST /api/plan') return send(200, makePlan(cleanSelection(body, db), db));
      if (route === 'POST /api/apply') {
        const sel = cleanSelection(body, db);
        const plan = makePlan(sel, db);
        const results = lib.applyPlan(sel.repo, plan, { overwrite: sel.overwrite });
        const live = lib.ghJson('api', `repos/${sel.repo}/rulesets`);
        for (const p of plan.plan) db.markApplied(sel.repo, p.name, live.find((e) => e.name === p.name)?.id);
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

const PAGE = `<!doctype html><meta charset="utf-8"><title>Ruleset manager</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:#fff;--fg:#1b1f24;--mut:#6b7280;--bd:#d0d7de;--ac:#0969da}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#e6edf3;--mut:#8b949e;--bd:#30363d;--ac:#58a6ff}}
body{margin:0;background:var(--bg);color:var(--fg);font:14px system-ui,sans-serif}
main{display:grid;grid-template-columns:minmax(280px,380px) 1fr;gap:16px;padding:16px;max-width:1200px;margin:auto}
@media(max-width:800px){main{grid-template-columns:1fr}}
h1{font-size:18px;margin:0}h2{font-size:15px;margin:12px 0 6px}
section{border:1px solid var(--bd);border-radius:8px;padding:12px}
button,input,select{font:inherit;color:inherit;background:transparent;border:1px solid var(--bd);border-radius:6px;padding:4px 8px}
button{cursor:pointer}button.p{background:var(--ac);border-color:var(--ac);color:#fff}
ul{list-style:none;padding:0;margin:0;max-height:70vh;overflow:auto}
li.r{padding:6px 8px;border-radius:6px;cursor:pointer;display:flex;justify-content:space-between;gap:8px}
li.r:hover,li.sel{background:color-mix(in srgb,var(--ac) 15%,transparent)}
.m{color:var(--mut);font-size:12px}pre{white-space:pre-wrap;background:color-mix(in srgb,var(--fg) 6%,transparent);padding:8px;border-radius:6px}
label{display:block;padding:2px 0}.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}
</style>
<main>
<section><div class="row"><h1>Repos</h1><button id="sync">Sync from GitHub</button></div>
<div class="row"><input id="owner" placeholder="owner (optional)"><select id="scope"><option value="active">Active repos</option><option value="all">All (incl. archived)</option></select><select id="view" title="Show"><option value="active">Show: active</option><option value="all">Show: all</option><option value="archived">Show: archived</option></select><input id="q" placeholder="filter"></div>
<div class="row"><input id="ex" placeholder="exclude: org/* or repo"><button id="exadd">Exclude</button></div><div class="m" id="exlist"></div><div class="m" id="status"></div><ul id="repos"></ul></section>
<section id="detail"><div class="m">Select a repo.</div></section>
</main>
<script>
const T=new URLSearchParams(location.search).get('t');
const api=async(p,b)=>{const r=await fetch('/api/'+p,{method:b?'POST':'GET',headers:{'x-token':T,'content-type':'application/json'},body:b?JSON.stringify(b):undefined});
const j=await r.json();if(!r.ok)throw new Error(j.error);return j};
const $=s=>document.querySelector(s);const el=(t,p={},...k)=>{const e=Object.assign(document.createElement(t),p);e.append(...k);return e};
let repos=[],profiles=[],cur=null;
const gh=(p,t)=>el('a',{href:'https://github.com/'+p,target:'_blank',rel:'noopener noreferrer',className:'m',textContent:t,onclick:e=>e.stopPropagation()});
const status=t=>$('#status').textContent=t;
async function loadEx(){const l=await api('excludes');const b=$('#exlist');b.replaceChildren();for(const p of l){const x=el('button',{title:'remove',onclick:async()=>{await api('excludes',{pattern:p,remove:true});loadEx()}},p+' ✕');b.append(x,' ')}}
$('#exadd').onclick=async()=>{const p=$('#ex').value.trim();if(!p)return;try{await api('excludes',{pattern:p});$('#ex').value='';await loadEx();await load()}catch(e){status(e.message)}};
async function load(){repos=await api('repos');profiles=await api('profiles');draw()}
function draw(){const q=$('#q').value.toLowerCase();const ul=$('#repos');ul.replaceChildren();
const v=$('#view').value;for(const r of repos.filter(r=>r.full_name.toLowerCase().includes(q)&&(v==='all'||(v==='archived')===!!r.archived))){
const li=el('li',{className:'r'+(cur&&cur.full_name===r.full_name?' sel':'')},el('span',{},r.full_name,' ',gh(r.full_name,'↗')),el('span',{className:'m'},(r.archived?'archived ':'')+(r.applied.length?'✔ '+r.applied.length:'—')));
li.onclick=()=>pick(r);ul.append(li)}}
$('#q').oninput=draw;$('#view').onchange=draw;
$('#sync').onclick=async()=>{status('Syncing… this can take a minute');try{const j=await api('sync',{scope:$('#scope').value,owner:$('#owner').value.trim()});status('Synced '+j.synced+'/'+j.total+' repos ('+j.skipped+' fresh)'+(j.rateLimited?', STOPPED: rate limit':'')+(j.failed.length?', failed: '+j.failed.join(', '):''));await load()}catch(e){status(e.message)}};
async function pick(r){cur=r;draw();const d=$('#detail');d.replaceChildren(el('h1',{},r.full_name+' ',gh(r.full_name,'Open on GitHub ↗'),' ',gh(r.full_name+'/rules','Rulesets ↗')));
const checks=await api('checks?repo='+encodeURIComponent(r.full_name));
const branches=['develop','main'].filter(b=>r.branches.includes(b));
if(!branches.length){d.append(el('p',{className:'m'},'Neither develop nor main exists; nothing to protect.'));return}
const boxes={};const customs={};
const sel=el('select',{},el('option',{value:''},'Apply profile…'),...profiles.map(p=>el('option',{value:p.name},p.name)));
d.append(el('div',{className:'row'},sel,el('button',{onclick:async()=>{await api('refresh',{repo:r.full_name});pick(repos.find(x=>x.full_name===r.full_name))}},'Refresh checks')));
for(const b of branches){d.append(el('h2',{},'Required checks: '+b));boxes[b]=[];
const names=checks[b].map(c=>c.name);
for(const c of checks[b]){const cb=el('input',{type:'checkbox',value:c.name});boxes[b].push(cb);d.append(el('label',{},cb,' '+c.name+' ',el('span',{className:'m'},c.app)))}
if(!names.length)d.append(el('div',{className:'m'},'No check runs seen. Add names below or leave empty for none.'));
customs[b]=el('input',{placeholder:'extra check names, ; separated'});d.append(customs[b])}
sel.onchange=()=>{const p=profiles.find(x=>x.name===sel.value);if(!p)return;for(const b of branches)for(const cb of boxes[b])cb.checked=p.checks.includes(cb.value)};
const tags=el('input',{type:'checkbox',checked:true});d.append(el('h2',{},'Tags'),el('label',{},tags,' protect-tags (immutable tags)'));
const selection=()=>{const branchChecks={};for(const b of branches){branchChecks[b]=[...boxes[b].filter(x=>x.checked).map(x=>x.value),...customs[b].value.split(';').map(s=>s.trim()).filter(Boolean)]}return{repo:r.full_name,branchChecks,tags:tags.checked}};
const out=el('div');const overwrite={};
d.append(el('div',{className:'row'},
el('button',{onclick:async()=>{try{show(await api('plan',selection()))}catch(e){out.replaceChildren(el('pre',{},e.message))}}},'Plan (dry run)'),
el('button',{onclick:()=>{const n=prompt('Profile name for these checks (all branches merged):');if(n)api('profiles',{name:n,checks:[...new Set(Object.values(selection().branchChecks).flat())]}).then(load)}},'Save as profile')),out);
function show(p){out.replaceChildren(el('h2',{},'Plan'),el('pre',{},p.plan.map(x=>x.action.padEnd(5)+x.name+(x.id?' (id '+x.id+')':'')).join('\\n')||'nothing'));
if(p.skipped.length)out.append(el('div',{className:'m'},'Skipped (branch missing): '+p.skipped.join(', ')));
for(const o of p.overlaps){out.append(el('div',{className:'m'},'Overlapping ruleset "'+o.name+'" (id '+o.id+') covers '+o.refs.join(', ')+'. Left untouched unless replaced:'));
for(const x of p.plan.filter(x=>x.action==='POST')){const cb=el('input',{type:'checkbox',onchange:()=>{cb.checked?overwrite[x.name]=o.id:delete overwrite[x.name]}});out.append(el('label',{},cb,' replace it with '+x.name))}}
out.append(el('button',{className:'p',onclick:async()=>{if(!confirm('Apply these changes to '+r.full_name+'?'))return;
try{const j=await api('apply',{...selection(),overwrite});out.append(el('pre',{},j.results.map(x=>x.name+': '+x.result).join('\\n')));load()}catch(e){out.append(el('pre',{},e.message))}}},'Apply'))}}
load().then(loadEx).catch(e=>status(e.message));
</script>`;
