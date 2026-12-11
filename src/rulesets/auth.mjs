// Authentication for `commitsmith rulesets`: a GitHub App (default), a bot token, or your own gh login.
// A GitHub App gets its own rate limit per installation, separate from your personal one. Tokens are kept in
// memory and reach gh only through GH_TOKEN in the child environment (see lib.mjs).
import { buildAppJwt, githubApi, loadPrivateKey } from '../github-auth.mjs';
import * as lib from './lib.mjs';

/** What the App needs on each installation (statuses is optional: it only adds commit-status check names). */
export const REQUIRED_PERMISSIONS = { administration: 'write', checks: 'read', metadata: 'read' };
// statuses: read improves check discovery. contents, pull_requests and workflows (write) let the bot open pull requests
// that add workflow files (`rulesets workflows --apply`).
export const OPTIONAL_PERMISSIONS = { statuses: 'read', contents: 'write', pull_requests: 'write', workflows: 'write' };

const RANK = { read: 1, write: 2, admin: 3 };

/** ["administration: write", ...] for every permission that is missing or too weak. */
export function missingPermissions(perms = {}, required = REQUIRED_PERMISSIONS) {
  return Object.entries(required)
    .filter(([k, need]) => (RANK[perms?.[k]] || 0) < RANK[need])
    .map(([k, need]) => `${k}: ${need}`);
}

export const NOT_CONFIGURED =
  'No GitHub App is configured. Run `commitsmith rulesets auth` (or `commitsmith init github`) to set one up, ' +
  'or use --as-user to act as your own gh login.';

async function listInstallations(jwt) {
  const all = [];
  for (let page = 1; ; page++) {
    const batch = await githubApi(`/app/installations?per_page=100&page=${page}`, jwt);
    all.push(...batch);
    if (batch.length < 100) return all;
  }
}

async function mintToken(jwt, installation) {
  const { token, expires_at } = await githubApi(`/app/installations/${installation.id}/access_tokens`, jwt, 'POST');
  if (!token) throw new Error(`GitHub returned no token for installation ${installation.id}.`);
  return { token, expiresAt: Date.parse(expires_at) };
}

async function listInstallationRepos(token, perms) {
  const out = [];
  for (let page = 1; ; page++) {
    const { repositories } = await githubApi(`/installation/repositories?per_page=100&page=${page}`, token);
    for (const r of repositories)
      out.push({
        full_name: r.full_name,
        default_branch: r.default_branch || 'main',
        archived: r.archived ? 1 : 0,
        fork: r.fork ? 1 : 0,
        admin: (RANK[perms?.administration] || 0) >= RANK.write ? 1 : 0,
        private: r.private ? 1 : 0,
        pushed_at: r.pushed_at || null,
      });
    if (repositories.length < 100) return out;
  }
}

/**
 * Picks the identity for this run and installs it into lib.mjs.
 *  mode "user": your gh login.  mode "bot": require a bot (token or GitHub App).
 *  mode "auto" (default): the bot if one is configured, otherwise your gh login.
 * Returns { kind: 'app'|'token'|'user', label, fallback?, installations?, ensureFresh() }.
 */
export async function setupAuth({ mode = 'auto', bot = {} } = {}) {
  const user = (label, fallback = false) => {
    lib.setAuthProvider();
    return { kind: 'user', label, fallback, installations: [], ensureFresh: async () => {} };
  };
  if (mode === 'user') return user('your gh login');

  if (bot.token) {
    lib.setAuthProvider({ token: () => bot.token });
    return { kind: 'token', label: 'COMMITSMITH_GH_TOKEN', installations: [], ensureFresh: async () => {} };
  }

  if (!bot.appId || !bot.keyPath) {
    if (mode === 'bot') throw new Error(NOT_CONFIGURED);
    return user('your gh login (no GitHub App configured; run `commitsmith rulesets auth`)', true);
  }

  const pem = loadPrivateKey(bot.keyPath);
  const jwt = () => buildAppJwt({ appId: bot.appId, privateKeyPem: pem });
  const app = await githubApi('/app', jwt());
  const installs = (await listInstallations(jwt())).filter((i) => !i.suspended_at);
  const byOwner = new Map();
  const mint = async (i) => {
    const t = await mintToken(jwt(), i);
    byOwner.set(i.account.login.toLowerCase(), {
      id: i.id,
      account: i.account.login,
      selection: i.repository_selection,
      permissions: i.permissions,
      ...t,
    });
  };
  await lib.pool(installs, 4, mint);

  lib.setAuthProvider({
    token: (owner) => {
      if (!owner) return null;
      const entry = byOwner.get(owner.toLowerCase());
      if (!entry) throw new Error(`The GitHub App "${app.name}" is not installed on ${owner}.`);
      return entry.token;
    },
    listRepos: async ({ owner } = {}) => {
      const out = [];
      for (const e of byOwner.values())
        if (!owner || e.account.toLowerCase() === owner.toLowerCase())
          out.push(...(await listInstallationRepos(e.token, e.permissions)));
      return out;
    },
  });

  return {
    kind: 'app',
    label: `GitHub App "${app.name}" (${byOwner.size} installation${byOwner.size === 1 ? '' : 's'})`,
    app: { name: app.name, slug: app.slug },
    installations: [...byOwner.values()].map(({ token, ...rest }) => rest),
    // Installation tokens last about an hour; renew any that are close to expiring.
    async ensureFresh() {
      const soon = Date.now() + 5 * 60 * 1000;
      for (const i of installs) {
        const e = byOwner.get(i.account.login.toLowerCase());
        if (e && e.expiresAt < soon) await mint(i);
      }
    },
  };
}
