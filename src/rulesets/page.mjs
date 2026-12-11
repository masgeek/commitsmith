// The single-page front end for `commitsmith rulesets ui`. Plain JS; all dynamic text goes through textContent.
export const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>Ruleset manager</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:#fff;--card:#f6f8fa;--fg:#1b1f24;--mut:#656d76;--bd:#d0d7de;--ac:#0969da;--ok:#1a7f37;--warn:#9a6700;--err:#cf222e;--okbg:#dafbe1;--warnbg:#fff8c5;--errbg:#ffebe9;--acbg:#ddf4ff}
@media(prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#161b22;--fg:#e6edf3;--mut:#8b949e;--bd:#30363d;--ac:#58a6ff;--ok:#3fb950;--warn:#d29922;--err:#f85149;--okbg:#12261e;--warnbg:#2d2410;--errbg:#2d1214;--acbg:#0c2d4a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;padding:12px 16px;border-bottom:1px solid var(--bd)}
header h1{font-size:17px;margin:0}.grow{flex:1}
main{display:grid;grid-template-columns:minmax(300px,400px) 1fr;gap:16px;padding:16px;max-width:1300px;margin:auto}
@media(max-width:820px){main{grid-template-columns:1fr}}
section{border:1px solid var(--bd);border-radius:8px;padding:12px;background:var(--card)}
h2{font-size:15px;margin:0 0 8px}h3{font-size:13px;margin:14px 0 6px;color:var(--mut);text-transform:uppercase;letter-spacing:.04em}
button,input,select{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--bd);border-radius:6px;padding:5px 10px}
button{cursor:pointer;display:inline-flex;gap:6px;align-items:center}button:hover:not(:disabled){border-color:var(--ac)}
button:disabled{opacity:.55;cursor:not-allowed}button.p{background:var(--ac);border-color:var(--ac);color:#fff}button.d{background:var(--err);border-color:var(--err);color:#fff}
:focus-visible{outline:2px solid var(--ac);outline-offset:1px}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0}.m{color:var(--mut);font-size:12px}
.chip{display:inline-block;border-radius:999px;padding:1px 8px;font-size:12px;border:1px solid var(--bd);background:var(--bg);white-space:nowrap}
.chip.ok{color:var(--ok);background:var(--okbg);border-color:transparent}.chip.warn{color:var(--warn);background:var(--warnbg);border-color:transparent}
.chip.err{color:var(--err);background:var(--errbg);border-color:transparent}.chip.ac{color:var(--ac);background:var(--acbg);border-color:transparent}
ul{list-style:none;padding:0;margin:0;max-height:68vh;overflow:auto}
li.r{padding:7px 8px;border-radius:6px;cursor:pointer;display:flex;justify-content:space-between;gap:8px;align-items:center;border:1px solid transparent}
li.r:hover{background:var(--bg)}li.r.sel{background:var(--acbg);border-color:var(--ac)}li.r .n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spin{width:12px;height:12px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;display:inline-block;animation:sp .7s linear infinite}
@keyframes sp{to{transform:rotate(360deg)}}
.bar{height:8px;border-radius:4px;background:var(--bd);overflow:hidden;margin:6px 0}.bar>i{display:block;height:100%;background:var(--ac);width:0;transition:width .25s}
.callout{border:1px solid var(--bd);border-left-width:4px;border-radius:6px;padding:8px 10px;margin:8px 0;background:var(--bg)}
.callout.ok{border-left-color:var(--ok)}.callout.warn{border-left-color:var(--warn)}.callout.err{border-left-color:var(--err)}.callout.ac{border-left-color:var(--ac)}
label.c{display:flex;gap:8px;align-items:center;padding:3px 0}table{border-collapse:collapse;width:100%}td{padding:5px 6px;border-bottom:1px solid var(--bd)}
.skel{height:30px;border-radius:6px;background:linear-gradient(90deg,var(--bd),var(--card),var(--bd));background-size:200% 100%;animation:sk 1.2s infinite;margin:6px 0}
@keyframes sk{to{background-position:-200% 0}}
#toasts{position:fixed;right:16px;bottom:16px;display:flex;flex-direction:column;gap:8px;z-index:9;max-width:min(420px,calc(100vw - 32px))}
.toast{padding:10px 12px;border-radius:8px;border:1px solid var(--bd);border-left-width:4px;background:var(--card);box-shadow:0 4px 14px #0003;animation:in .15s}
.toast.ok{border-left-color:var(--ok)}.toast.err{border-left-color:var(--err)}.toast.info{border-left-color:var(--ac)}
@keyframes in{from{opacity:0;transform:translateY(6px)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
a{color:var(--ac)}
dialog{border:1px solid var(--bd);border-radius:12px;background:var(--bg);color:var(--fg);padding:0;width:min(760px,calc(100vw - 24px));max-height:88vh;box-shadow:0 20px 60px #0006}
dialog::backdrop{background:#0008;backdrop-filter:blur(2px)}dialog[open]{display:flex;flex-direction:column;animation:in .15s}
.mh{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--bd)}.mh h2{margin:0;flex:1;font-size:16px}
.mb{padding:14px 16px;overflow:auto}.mf{padding:10px 16px;border-top:1px solid var(--bd);display:flex;gap:8px;justify-content:flex-end}
.tabs{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}.tabs button[aria-selected=true]{background:var(--acbg);border-color:var(--ac);color:var(--ac)}
.rule{display:flex;gap:10px;padding:9px 10px;border:1px solid var(--bd);border-radius:8px;margin:6px 0;background:var(--card)}
.rule .ic{font-size:18px;line-height:1.2}.rule b{display:block}.kv{display:grid;grid-template-columns:max-content 1fr;gap:3px 12px;margin-top:6px;font-size:13px}.kv dt{color:var(--mut)}.kv dd{margin:0}
pre.json{background:var(--card);border:1px solid var(--bd);border-radius:8px;padding:10px;overflow:auto;font-size:12px;max-height:320px}
</style>
<header><h1>Ruleset manager</h1><span class="chip" id="who">…</span><span class="m" id="counts"></span><span class="grow"></span><span class="m" id="conn"></span></header>
<main>
<section aria-label="Repositories">
 <div class="row"><h2 style="margin:0">Repositories</h2><span class="grow"></span><button id="sync"><span class="lbl">Sync from GitHub</span></button></div>
 <div class="row"><select id="scope" title="Which repos to sync"><option value="active">Active</option><option value="all">Incl. archived</option></select>
  <select id="vis" title="Repository visibility (rulesets on private repos need a paid GitHub plan)"><option value="public">Public only</option><option value="all">Public + private</option><option value="private">Private only</option></select><select id="since" title="Last push"><option value="">Any activity</option><option value="1m">Pushed in 1 month</option><option value="3m">Pushed in 3 months</option><option value="6m">Pushed in 6 months</option><option value="12m">Pushed in 12 months</option></select>
  <input id="owner" placeholder="owner (optional)" size="14"></div>
 <div id="job" hidden class="callout ac"><div id="jobline" class="m"></div><div class="bar"><i id="jobbar"></i></div></div>
 <div class="row"><input id="q" placeholder="Filter repos…" style="flex:1;min-width:120px"><select id="view" title="Show"><option value="active">Active</option><option value="all">All</option><option value="archived">Archived</option></select></div>
 <details><summary class="m">Exclusions</summary><div class="row"><input id="ex" placeholder="org/* or repo"><button id="exadd">Exclude</button></div><div id="exlist" class="row"></div></details>
 <ul id="repos" aria-live="polite"></ul>
</section>
<section id="detail" aria-live="polite"><div class="m">Select a repository to review its protection.</div></section>
</main>
<div id="toasts" role="status" aria-live="polite"></div>
<script>
const T=new URLSearchParams(location.search).get('t');
const $=s=>document.querySelector(s);
const el=(t,p={},...k)=>{const e=document.createElement(t);for(const[a,v]of Object.entries(p)){if(a==='class')e.className=v;else if(a==='text')e.textContent=v;else if(a.startsWith('on'))e.addEventListener(a.slice(2),v);else if(v===true)e.setAttribute(a,'');else if(v!==false&&v!=null)e.setAttribute(a,v)}e.append(...k.filter(x=>x!=null));return e};
const chip=(t,k='')=>el('span',{class:'chip '+k,text:t});
const gh=(p,t)=>el('a',{href:'https://github.com/'+p,target:'_blank',rel:'noopener noreferrer',text:t,onclick:e=>e.stopPropagation()});
const ago=s=>{if(!s)return'';const m=Math.round((Date.now()-Date.parse(s))/60000);return m<1?'just now':m<60?m+' min ago':m<1440?Math.round(m/60)+' h ago':Math.round(m/1440)+' d ago'};

async function api(path,body){
  const r=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{'x-token':T,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  let j={};try{j=await r.json()}catch{}
  if(!r.ok)throw new Error(j.error||('HTTP '+r.status));return j}

function toast(msg,kind='info',ms=kind==='err'?9000:4500){
  const t=el('div',{class:'toast '+kind,role:kind==='err'?'alert':null,text:msg,onclick:()=>t.remove()});
  $('#toasts').append(t);setTimeout(()=>t.remove(),ms)}

// Disable a control (checkbox) while an async action runs; errors become toasts.
async function guard(elm,fn){elm.disabled=true;try{return await fn()}catch(e){toast(e.message,'err')}finally{elm.disabled=false}}
// Run an async action on a button: disabled + spinner while it runs, errors become toasts.
async function busy(btn,label,fn){
  const lbl=btn.querySelector('.lbl')||btn;const old=lbl.textContent;
  btn.disabled=true;const sp=el('span',{class:'spin','aria-hidden':'true'});btn.prepend(sp);lbl.textContent=label;
  try{return await fn()}catch(e){toast(e.message,'err')}finally{sp.remove();lbl.textContent=old;btn.disabled=false}}
const B=(label,onclick,cls='')=>{const b=el('button',{class:cls,onclick:null},el('span',{class:'lbl',text:label}));b.addEventListener('click',()=>onclick(b));return b};

let repos=[],profiles=[],info={},cur=null;

// ---- modal with ruleset details ----
const REFS={'~ALL':'All matching refs','~DEFAULT_BRANCH':'The default branch'};
const refLabel=r=>REFS[r]||r.replace(/^refs\/heads\//,'branch · ').replace(/^refs\/tags\//,'tag · ');
const ROLES={1:'Read',2:'Triage',3:'Write',4:'Maintain',5:'Repository admins'};
const MODES={always:'always (can bypass directly)',pull_request:'pull requests only',exempt:'exempt'};
const yn=v=>v?chip('Yes','ok'):chip('No');
function ruleView(r){
  const p=r.parameters||{};const box=(ic,title,desc,body)=>el('div',{class:'rule'},el('span',{class:'ic','aria-hidden':'true',text:ic}),el('div',{},el('b',{text:title}),el('span',{class:'m',text:desc}),body||null));
  const kv=(rows)=>{const dl=el('dl',{class:'kv'});for(const[k,v]of rows)dl.append(el('dt',{text:k}),el('dd',{},v));return dl};
  if(r.type==='deletion')return box('🚫','Block deletion','The ref cannot be deleted.');
  if(r.type==='non_fast_forward')return box('⛔','Block force pushes','History cannot be rewritten (no non-fast-forward pushes).');
  if(r.type==='update')return box('🔒','Block updates','The ref cannot be moved once created. This is what makes tags immutable.');
  if(r.type==='creation')return box('➕','Restrict creation','Only bypass actors can create matching refs.');
  if(r.type==='pull_request')return box('🔀','Require a pull request','Changes must come in through a reviewed pull request.',kv([
    ['Approving reviews',el('span',{text:String(p.required_approving_review_count??0)})],
    ['Conversations must be resolved',yn(p.required_review_thread_resolution)],
    ['Dismiss stale reviews on push',yn(p.dismiss_stale_reviews_on_push)],
    ['Code owner review',yn(p.require_code_owner_review)],
    ['Approval of the last push',yn(p.require_last_push_approval)],
    ['Allowed merge methods',el('span',{},...(p.allowed_merge_methods||['merge','squash','rebase']).map(x=>chip(x,'ac')))]]));
  if(r.type==='required_status_checks'){const cs=p.required_status_checks||[];return box('✅','Require status checks','These checks must pass before merging.',kv([
    ['Branch must be up to date',yn(p.strict_required_status_checks_policy)],
    ['Checks',cs.length?el('span',{},...cs.map(c=>chip(c.context,'ok'))):chip('none')]]))}
  return box('⚙️',r.type,'Rule type without a dedicated view.',el('pre',{class:'json',text:JSON.stringify(p,null,2)}))}
function rulesetView(rs){
  const w=el('div');
  const refs=rs.conditions?.ref_name||{};
  w.append(el('div',{class:'row'},chip(rs.target==='tag'?'tags':'branches','ac'),chip(rs.enforcement,rs.enforcement==='active'?'ok':'warn'),rs.id?el('span',{class:'m',text:'id '+rs.id}):chip('planned','warn')),
    el('h3',{text:'Applies to'}),el('div',{class:'row'},...(refs.include||[]).map(x=>chip(refLabel(x),'ok')),...(refs.exclude||[]).map(x=>chip('not '+refLabel(x),'err'))),
    el('h3',{text:'Rules ('+(rs.rules||[]).length+')'}),...(rs.rules||[]).map(ruleView));
  const ba=rs.bypass_actors||[];
  w.append(el('h3',{text:'Bypass'}));
  if(!ba.length)w.append(el('div',{class:'m',text:'Nobody can bypass these rules.'}));
  else{const t=el('table');for(const a of ba)t.append(el('tr',{},el('td',{text:a.actor_type==='RepositoryRole'?(ROLES[a.actor_id]||'Role '+a.actor_id):a.actor_type==='Integration'?'GitHub App · id '+a.actor_id:a.actor_type+' · id '+a.actor_id}),el('td',{},chip(MODES[a.bypass_mode]||a.bypass_mode,a.bypass_mode==='always'?'warn':'ac'))));w.append(t)}
  w.append(el('details',{style:'margin-top:12px'},el('summary',{class:'m',text:'Raw JSON'}),el('pre',{class:'json',text:JSON.stringify(rs,null,2)})));
  return w}
function showRulesets(title,list,sub){
  document.querySelector('dialog')?.remove();
  const dlg=el('dialog',{'aria-label':title});const body=el('div',{class:'mb'});let sel=0;
  const tabs=el('div',{class:'tabs',role:'tablist'});
  const draw=()=>{tabs.replaceChildren(...list.map((rs,i)=>el('button',{role:'tab','aria-selected':i===sel?'true':'false',onclick:()=>{sel=i;draw()},text:rs.name})));
    body.replaceChildren(list.length>1?tabs:'',list.length?rulesetView(list[sel]):el('div',{class:'m',text:'No rulesets.'}))};
  dlg.append(el('div',{class:'mh'},el('h2',{text:title}),sub?el('span',{class:'m',text:sub}):null,el('button',{'aria-label':'Close',onclick:()=>dlg.close(),text:'✕'})),body,el('div',{class:'mf'},el('button',{onclick:()=>dlg.close(),text:'Close'})));
  dlg.addEventListener('close',()=>dlg.remove());dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
  document.body.append(dlg);draw();dlg.showModal()}

function showDelete(r,list){
  document.querySelector('dialog')?.remove();
  const ours=['protect-develop','protect-main','protect-tags'];
  const dlg=el('dialog',{'aria-label':'Delete rulesets'});const body=el('div',{class:'mb'});const boxes=[];
  if(!list.length)body.append(el('div',{class:'m',text:'There are no rulesets on this repository.'}));
  else body.append(el('div',{class:'m',text:'Tick the rulesets to delete from '+r.full_name+'. The ones this tool manages are pre-ticked; others are only deleted if you tick them.'}));
  for(const rs of list){const cb=el('input',{type:'checkbox',checked:ours.includes(rs.name)});boxes.push([cb,rs]);
    body.append(el('label',{class:'c'},cb,el('span',{text:rs.name}),chip(rs.target==='tag'?'tags':'branches','ac'),chip(rs.enforcement,rs.enforcement==='active'?'ok':'warn'),ours.includes(rs.name)?null:chip('not created by this tool','warn')))}
  const foot=el('div',{class:'mf'});
  const chosen=()=>boxes.filter(([cb])=>cb.checked).map(([,rs])=>rs);
  const ask=()=>{const c=chosen();if(!c.length){toast('Tick at least one ruleset.','err');return}
    foot.replaceChildren(el('span',{text:'Delete '+c.length+' ruleset'+(c.length>1?'s':'')+' from '+r.full_name+' on GitHub? This cannot be undone.'}),
      B('Yes, delete',btn=>busy(btn,'Deleting…',async()=>{const j=await api('delete',{repo:r.full_name,ids:c.map(x=>x.id)});dlg.close();await load();
        const bad=j.results.filter(x=>x.result!=='deleted');
        toast(bad.length?('Deleted '+(j.results.length-bad.length)+', failed: '+bad.map(x=>x.name+' ('+x.result+')').join(', ')):'Deleted '+j.results.map(x=>x.name).join(', '),bad.length?'err':'ok');
        const again=repos.find(x=>x.full_name===r.full_name);if(again)open(again)}),'d'),
      B('Cancel',()=>foot.replaceChildren(del,close)))};
  const del=B('Delete selected…',ask,'d');const close=el('button',{onclick:()=>dlg.close(),text:'Close'});
  foot.append(...(list.length?[del]:[]),close);
  dlg.append(el('div',{class:'mh'},el('h2',{text:'Delete rulesets · '+r.full_name}),el('button',{'aria-label':'Close',onclick:()=>dlg.close(),text:'✕'})),body,foot);
  dlg.addEventListener('close',()=>dlg.remove());dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
  document.body.append(dlg);dlg.showModal()}

function showWorkflows(r,res0){
  document.querySelector('dialog')?.remove();
  const dlg=el('dialog',{'aria-label':'Suggested workflows'});const body=el('div',{class:'mb'});const foot=el('div',{class:'mf'});
  let res=res0,sel=new Set(res.branches);
  const render=()=>{
    body.replaceChildren();
    body.append(el('div',{class:'m',text:'Stack: '+(res.stacks.map(s=>s.id).join(', ')||'nothing recognised')+' · workflows today: '+(res.existing.join(', ')||'none')+'.'}));
    body.append(el('h3',{text:'Run on branches'}));
    const row=el('div',{class:'row'});
    for(const b of res.allBranches){const cb=el('input',{type:'checkbox',checked:sel.has(b),onchange:()=>guard(cb,async()=>{cb.checked?sel.add(b):sel.delete(b);if(!sel.size){sel.add(b);cb.checked=true;toast('Keep at least one branch.','err');return}res=await api('workflows',{repo:r.full_name,branches:[...sel]});render()})});row.append(el('label',{class:'c'},cb,el('span',{text:b})))}
    body.append(row);
    body.append(el('div',{class:'row'},B(res.ai?'Re-evaluate with AI':'Evaluate with AI',btn=>busy(btn,'Asking the model…',async()=>{res=await api('workflows',{repo:r.full_name,branches:[...sel],ai:true});render();toast('AI evaluation ready','ok')})),el('span',{class:'m',text:res.ai?'AI evaluated the codebase. Review every workflow before creating it.':'Lets the model judge the codebase and write workflows. The file list, manifests and workflows go to your model provider.'})));
    if(res.ai){if(res.ai.summary)body.append(el('div',{class:'callout ac',text:'AI: '+res.ai.summary}));for(const x of res.ai.dropped)body.append(el('div',{class:'callout warn',text:'AI workflow '+x.file+' dropped: '+x.reason}))}
    if(!res.suggestions.length)body.append(el('div',{class:'callout ok',text:'Nothing to suggest: the common workflows are already in place.'}));
    const boxes=[];
    for(const s of res.suggestions){
      const cb=el('input',{type:'checkbox',checked:true});boxes.push([cb,s]);
      body.append(el('div',{class:'rule'},el('span',{class:'ic','aria-hidden':'true',text:'🧩'}),el('div',{},el('label',{class:'c'},cb,el('b',{text:s.title})),el('span',{class:'m',text:s.reason}),
        el('div',{class:'row'},chip(s.path,'ac'),s.ai?chip('AI','warn'):null,...s.checks.map(c=>chip('check: '+c,'ok'))),
        el('details',{},el('summary',{class:'m',text:'Template'}),el('pre',{class:'json',text:s.yaml}),B('Copy YAML',async()=>{await navigator.clipboard.writeText(s.yaml);toast('Copied '+s.path,'ok')})))));
    }
    const chosen=()=>boxes.filter(([cb])=>cb.checked).map(([,s])=>s);
    const normal=()=>{foot.replaceChildren(...(res.suggestions.length?[B('Create pull request…',ask,'p')]:[]),el('button',{onclick:()=>dlg.close(),text:'Close'}))};
    const ask=()=>{const c=chosen();if(!c.length){toast('Tick at least one workflow.','err');return}
      foot.replaceChildren(el('span',{text:'Open a pull request on '+r.full_name+' adding '+c.map(x=>x.path).join(', ')+'? It is created as the bot when one is configured.'}),
        B('Yes, open it',btn=>busy(btn,'Creating…',async()=>{const j=await api('workflows/create',{repo:r.full_name,branches:[...sel],ids:c.map(x=>x.id),ai:Boolean(res.ai)});
          foot.replaceChildren(el('span',{text:'Opened '}),el('a',{href:j.url,target:'_blank',rel:'noopener',text:'#'+j.number+' on '+j.branch}),el('button',{onclick:()=>dlg.close(),text:'Close'}));toast('Pull request opened','ok')}),'p'),
        B('Cancel',normal))};
    normal();
  };
  dlg.append(el('div',{class:'mh'},el('h2',{text:'Suggested workflows · '+r.full_name}),el('button',{'aria-label':'Close',onclick:()=>dlg.close(),text:'✕'})),body,foot);
  dlg.addEventListener('close',()=>dlg.remove());dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()});
  document.body.append(dlg);render();dlg.showModal()}

function drawHeader(){
  $('#who').textContent='Acting as: '+(info.auth||'…');$('#who').className='chip '+(info.authKind==='user'?'warn':'ac');
  const applied=repos.filter(r=>r.applied.some(a=>!a.custom)).length;
  $('#counts').textContent=repos.length+' cached · '+applied+' with rulesets applied'}

function drawList(){
  const q=$('#q').value.toLowerCase(),v=$('#view').value,ul=$('#repos');ul.replaceChildren();
  const list=repos.filter(r=>r.full_name.toLowerCase().includes(q)&&(v==='all'||(v==='archived')===!!r.archived));
  if(!list.length){ul.append(el('li',{class:'m',text:repos.length?'No repositories match the filter.':'Nothing cached yet. Click "Sync from GitHub".'}));return}
  for(const r of list){
    const sel=cur&&cur.full_name===r.full_name;
    const badges=el('span',{class:'row',style:'margin:0;flex-wrap:nowrap'});
    if(r.archived)badges.append(chip('archived'));
    if(r.private)badges.append(chip('private','warn'));
    const mine=r.applied.filter(a=>!a.custom).length,other=r.applied.length-mine;badges.append(mine?chip('✔ '+mine,'ok'):chip('none'),other?chip('+'+other+' other','warn'):null,gh(r.full_name,'↗'));
    const li=el('li',{class:'r'+(sel?' sel':''),tabindex:'0',role:'button','aria-pressed':sel?'true':'false'},el('span',{class:'n',text:r.full_name}),badges);
    li.addEventListener('click',()=>open(r));li.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open(r)}});ul.append(li)}}

async function load(){
  [repos,profiles,info]=await Promise.all([api('repos'),api('profiles'),api('info')]);
  drawHeader();drawList();await loadEx()}

async function loadEx(){const l=await api('excludes');const b=$('#exlist');b.replaceChildren(...l.map(p=>el('button',{title:'Remove exclusion',onclick:async()=>{try{await api('excludes',{pattern:p,remove:true});toast('Removed exclusion '+p,'ok');loadEx()}catch(e){toast(e.message,'err')}}},p+' ✕')));if(!l.length)b.append(el('span',{class:'m',text:'No exclusions.'}))}
$('#exadd').onclick=()=>busy($('#exadd'),'Adding…',async()=>{const p=$('#ex').value.trim();if(!p)return;await api('excludes',{pattern:p});$('#ex').value='';toast('Excluded '+p+' (removed from the cache)','ok');await load()});
$('#q').oninput=drawList;$('#view').onchange=drawList;

// --- sync with live progress ---
async function pollJob(id){
  const box=$('#job'),line=$('#jobline'),bar=$('#jobbar');box.hidden=false;
  for(;;){
    const j=await api('job?id='+id);
    line.textContent=j.total?('Syncing '+j.done+' / '+j.total+(j.line?' — '+j.line:'')):'Listing repositories…';
    bar.style.width=(j.total?Math.round(100*j.done/j.total):5)+'%';
    if(!j.running){box.hidden=true;if(j.error)throw new Error(j.error);return j.result}
    await new Promise(r=>setTimeout(r,600))}}
$('#sync').onclick=()=>busy($('#sync'),'Syncing…',async()=>{
  const {job}=await api('sync',{scope:$('#scope').value,since:$('#since').value,visibility:$('#vis').value,owner:$('#owner').value.trim()});
  const r=await pollJob(job);await load();
  if(r.rateLimited)toast('Stopped at the GitHub rate limit. Run Sync again later; finished repos are skipped.','err');
  else toast('Synced '+r.synced+' of '+r.total+' repos'+(r.skipped?' ('+r.skipped+' already fresh)':'')+(r.inactive?', '+r.inactive+' outside the date window':'')+(r.failed.length?', '+r.failed.length+' failed':''),r.failed.length?'err':'ok')});

// --- repo detail ---
async function open(r){
  cur=r;drawList();const d=$('#detail');d.replaceChildren(el('div',{class:'skel'}),el('div',{class:'skel'}),el('div',{class:'skel'}));
  let checks;try{checks=await api('checks?repo='+encodeURIComponent(r.full_name))}catch(e){d.replaceChildren(el('div',{class:'callout err',text:e.message}));return}
  const info=await api('branches',{repo:r.full_name}).catch(()=>({branches:r.branches,selected:r.branches.some(b=>['develop','main'].includes(b))?r.branches.filter(b=>['develop','main'].includes(b)):r.branches.includes(r.default_branch)?[r.default_branch]:[]}));
  let chosen=[...info.selected];
  const need=async list=>{const miss=list.filter(b=>!checks[b]);if(!miss.length)return;try{Object.assign(checks,await api('checks?repo='+encodeURIComponent(r.full_name)+'&branches='+encodeURIComponent(miss.join(',')),null))}catch(e){for(const b of miss)checks[b]=[];toast(e.message,'err')}};
  await need(chosen);
  d.replaceChildren(el('div',{class:'row'},el('h2',{style:'margin:0',text:r.full_name}),gh(r.full_name,'Open on GitHub ↗'),gh(r.full_name+'/rules','Rulesets ↗'),B('View rulesets',btn=>busy(btn,'Loading…',async()=>{const l=await api('rulesets',{repo:r.full_name});showRulesets('Rulesets on '+r.full_name,l,l.length+' on GitHub')})),B('Suggest workflows',btn=>busy(btn,'Evaluating…',async()=>{showWorkflows(r,await api('workflows',{repo:r.full_name}))})),B('Delete rulesets…',btn=>busy(btn,'Loading…',async()=>{showDelete(r,await api('rulesets',{repo:r.full_name}))}))));
  if(r.applied.some(a=>!a.custom))d.append(el('div',{class:'m'},'Applied by this tool: '+r.applied.filter(a=>!a.custom).map(a=>a.name+' ('+ago(a.applied_at)+')').join(', ')));
  if(r.applied.some(a=>a.custom))d.append(el('div',{class:'m'},'Other rulesets on this repo: '+r.applied.filter(a=>a.custom).map(a=>a.name+(a.target?' ('+a.target+')':'')).join(', ')));

  const boxes={},customs={};let planned=null;const stale=el('div',{class:'callout warn',hidden:true,text:'Selection changed. Run Plan again before applying.'});
  const out=el('div');let ver=0;const markDirty=()=>{ver++;if(planned){planned=null;stale.hidden=false;out.replaceChildren()}};
  const tags=el('input',{type:'checkbox',checked:true,onchange:markDirty});

  const profSel=el('select',{title:'Apply a saved profile'},el('option',{value:'',text:'Apply profile…'}),...profiles.map(p=>el('option',{value:p.name,text:p.name})));
  profSel.onchange=()=>{const p=profiles.find(x=>x.name===profSel.value);if(!p)return;for(const b of chosen)for(const cb of boxes[b])cb.checked=p.checks.includes(cb.value);markDirty();toast('Applied profile "'+p.name+'"','info')};
  const ai=el('div');
  const aiBtn=B('Suggest with AI',btn=>busy(btn,'Asking the model…',async()=>{
    ai.replaceChildren(el('div',{class:'callout ac'},el('span',{class:'spin'}),' Reading workflows and check names…'));
    try{const s=await api('suggest',{repo:r.full_name});
      for(const b of chosen)if(s[b])for(const cb of boxes[b])cb.checked=s[b].require.includes(cb.value);tags.checked=s.tags.protect;markDirty();
      ai.replaceChildren(el('div',{class:'callout ok'},el('strong',{text:'AI suggestion applied to the checkboxes. Review it before planning.'}),
        ...chosen.filter(b=>s[b]).map(b=>el('div',{text:b+': '+(s[b].require.join(', ')||'no required checks')+(s[b].reason?' — '+s[b].reason:'')+(s[b].dropped.length?' (ignored: '+s[b].dropped.join(', ')+')':'')})),
        el('div',{text:'tags: '+(s.tags.protect?'protect':'no protection needed')+(s.tags.workflows.length?' · tag workflows: '+s.tags.workflows.join(', '):'')+(s.tags.note?' — '+s.tags.note:'')}),
        el('div',{class:'m',text:'Workflow files and check names were sent to your configured model provider.'})));
      toast('AI suggestion ready','ok')}catch(e){ai.replaceChildren(el('div',{class:'callout err',text:e.message}));throw e}}));
  d.append(el('div',{class:'row'},profSel,aiBtn,B('Refresh checks',btn=>busy(btn,'Refreshing…',async()=>{await api('refresh',{repo:r.full_name});await load();toast('Checks refreshed','ok');open(repos.find(x=>x.full_name===r.full_name)||r)}))),ai);

  // Branch picker: any branch of the repo can be protected, not only develop and main.
  const secs=el('div');
  const renderBranches=()=>{
    const keep={};for(const b of Object.keys(boxes))keep[b]={on:new Set(boxes[b].filter(x=>x.checked).map(x=>x.value)),extra:customs[b]?.value||''};
    for(const b of Object.keys(boxes)){delete boxes[b];delete customs[b]}
    secs.replaceChildren();
    for(const b of chosen){
      secs.append(el('h3',{text:'Required checks · '+b}));boxes[b]=[];
      if(!checks[b].length)secs.append(el('div',{class:'m',text:'No check runs seen on this branch. Add names below, or leave empty to require none.'}));
      for(const c of checks[b]){const cb=el('input',{type:'checkbox',value:c.name,onchange:markDirty,checked:keep[b]?keep[b].on.has(c.name):false});boxes[b].push(cb);secs.append(el('label',{class:'c'},cb,el('span',{text:c.name}),c.app?chip(c.app):null))}
      customs[b]=el('input',{placeholder:'extra check names, ; separated',oninput:markDirty,style:'width:100%;margin-top:4px',value:keep[b]?.extra||''});secs.append(customs[b])}
    if(!chosen.length)secs.append(el('div',{class:'callout warn',text:'No branch selected: only the tag rule (if ticked) would be applied.'}))};
  const picker=el('div',{class:'row'});
  for(const b of info.branches){const cb=el('input',{type:'checkbox',checked:chosen.includes(b),onchange:()=>guard(cb,async()=>{
    if(cb.checked){await need([b]);chosen=info.branches.filter(x=>x===b||chosen.includes(x))}else chosen=chosen.filter(x=>x!==b);
    markDirty();renderBranches()})});picker.append(el('label',{class:'c'},cb,el('span',{text:b})))}
  d.append(el('h3',{text:'Branches to protect'}),picker,secs);renderBranches();
  d.append(el('h3',{text:'Tags'}),el('label',{class:'c'},tags,el('span',{text:'protect-tags: tags cannot be deleted, moved or overwritten'})));

  const selection=()=>{const branchChecks={};for(const b of chosen)branchChecks[b]=[...boxes[b].filter(x=>x.checked).map(x=>x.value),...customs[b].value.split(';').map(s=>s.trim()).filter(Boolean)];return{repo:r.full_name,branchChecks,tags:tags.checked}};
  const profName=el('input',{placeholder:'name (optional, auto)',size:14});
  const planBtn=B('Plan (dry run)',btn=>busy(btn,'Planning…',async()=>{stale.hidden=true;out.replaceChildren();const sel=selection(),v=ver;const p=await api('plan',sel);
    if(v!==ver){stale.hidden=false;return} // the choices changed while planning: this plan no longer matches them
    planned=p;showPlan(p,sel)}),'p');
  d.append(el('div',{class:'row',style:'margin-top:14px'},planBtn,profName,B('Save as profile',btn=>busy(btn,'Saving…',async()=>{const n=profName.value.trim();const j=await api('profiles',{name:n,checks:[...new Set(Object.values(selection().branchChecks).flat())]});profiles=await api('profiles');profName.value='';toast((j.existing?'Profile already exists: "':'Saved profile "')+j.name+'"','ok')}))),stale,out);

  function showPlan(p,sel){
    const overwrite={};const replaceBoxes=[];out.replaceChildren();
    const t=el('table');const label={POST:['Will create','ok'],PUT:['Will update','warn'],NOOP:['No change','']};
    for(const x of p.plan){const[l,k]=label[x.action];t.append(el('tr',{},el('td',{},chip(l,k)),el('td',{text:x.name}),el('td',{class:'m',text:x.id?'id '+x.id:'new'}),el('td',{},B('Details',()=>showRulesets('Planned: '+x.name,[x.desired],'what Apply would set')))))}
    out.append(el('h3',{text:'Plan'}),t);
    if(p.skipped.length)out.append(el('div',{class:'callout warn',text:'Skipped (branch missing): '+p.skipped.join(', ')}));
    for(const o of p.overlaps){
      const c=el('div',{class:'callout warn'},el('strong',{text:'Overlap: '}),'ruleset "'+o.name+'" (id '+o.id+') also covers '+o.refs.join(', ')+'. It is left untouched unless you replace it.');
      for(const x of p.plan.filter(x=>x.action==='POST')){const cb=el('input',{type:'checkbox',onchange:e=>{
        if(e.target.checked){for(const y of replaceBoxes)if(y.id===o.id&&y.cb!==cb){y.cb.checked=false;delete overwrite[y.name]}overwrite[x.name]=o.id}else delete overwrite[x.name]}});
        replaceBoxes.push({cb,id:o.id,name:x.name});c.append(el('label',{class:'c'},cb,el('span',{text:'Replace it with '+x.name})))} // one replacement per overlap: two would overwrite each other
      out.append(c)}
    const changes=p.plan.filter(x=>x.action!=='NOOP').length;
    if(!changes){out.append(el('div',{class:'callout ok',text:'Everything already matches. Nothing to apply.'}));return}
    const row=el('div',{class:'row'});
    const apply=B('Apply '+changes+' change'+(changes>1?'s':'')+'…',()=>{
      row.replaceChildren(el('span',{text:'Apply to '+r.full_name+' on GitHub?'}),
        B('Yes, apply',btn=>busy(btn,'Applying…',async()=>{const j=await api('apply',{...sel,overwrite});await load();
          out.replaceChildren(el('div',{class:'callout ok'},el('strong',{text:'Applied.'}),...j.results.map(x=>el('div',{text:'✔ '+x.name+': '+x.result})),el('div',{},gh(r.full_name+'/rules','Verify on GitHub ↗'))));
          toast('Applied rulesets to '+r.full_name,'ok');planned=null}),'d'),
        B('Cancel',()=>row.replaceChildren(apply)))},'p');
    row.append(apply);out.append(row)}

  // Pre-tick what is already applied: instantly from the local DB, then confirmed against GitHub.
  let touched=false;d.addEventListener('input',()=>{touched=true});
  const note=el('div',{class:'m',text:'Loading applied rulesets…'});d.querySelector('.row').after(note);
  const fill=(rows,src)=>{
    const by=Object.fromEntries(rows.map(x=>[x.name,x]));const parts=[];
    for(const b of chosen){const row=by['protect-'+b];if(!row)continue;const want=new Set(row.checks);
      for(const cb of boxes[b])cb.checked=want.has(cb.value);
      const known=new Set(boxes[b].map(cb=>cb.value));customs[b].value=[...want].filter(c=>!known.has(c)).join('; ');
      parts.push('protect-'+b+' ('+row.checks.length+' check'+(row.checks.length===1?'':'s')+')')}
    if(by['protect-tags']){tags.checked=true;parts.push('protect-tags')}
    note.className=parts.length?'callout ok':'m';
    const others=rows.filter(x=>x.custom);note.textContent=(parts.length?'Currently applied ('+src+'): '+parts.join(', ')+'. Boxes below reflect it.':'No rulesets from this tool are applied here yet.')+(others.length?' Other rulesets already on this repo: '+others.map(x=>x.name).join(', ')+' (left untouched; View rulesets shows them).':'')};
  if(r.applied.length)fill(r.applied,'from the local database');
  api('live',{repo:r.full_name}).then(rows=>{r.applied=rows;drawHeader();drawList();if(!touched)fill(rows,'verified on GitHub');else note.textContent='Applied on GitHub: '+(rows.map(x=>x.name).join(', ')||'nothing')+' (your edits were kept).'})
   .catch(e=>{note.className='callout warn';note.textContent='Could not read live rulesets: '+e.message})
}

// Live reload: when the server restarts (ui --watch after a code change) the boot id changes, so reload.
(async()=>{let boot=null,down=false;
  for(;;){
    try{const j=await api('ping');if(boot&&j.boot!==boot){$('#conn').textContent='Updated — reloading…';location.reload();return}
      boot=j.boot;if(down){down=false;$('#conn').textContent=''}}
    catch{down=true;$('#conn').textContent='Reconnecting to the local server…'}
    await new Promise(r=>setTimeout(r,down?700:2000))}})();

load().catch(e=>{toast(e.message,'err');$('#conn').textContent='Cannot reach the local server'});
</script>`;
