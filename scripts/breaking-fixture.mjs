#!/usr/bin/env node
// Builds a throwaway git repo whose last commit is a real breaking change (or, with --case safe, a harmless one)
// and runs `commitsmith --breaking` on it, so the breaking-change review can be tried against any model.
//
//   node scripts/breaking-fixture.mjs                 # breaking case: expect exit 1 and findings
//   node scripts/breaking-fixture.mjs --case safe     # optional parameter + refactor: expect exit 0
//   node scripts/breaking-fixture.mjs --no-run        # just build the repo and print its path
//
// Uses your normal commitsmith config (provider, model, key), so it makes real model calls unless --no-run.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const caseName = args.includes('--case') ? args[args.indexOf('--case') + 1] : 'breaking';
if (!['breaking', 'safe'].includes(caseName)) {
  console.error('--case must be "breaking" or "safe".');
  process.exit(2);
}
const noRun = args.includes('--no-run');

const dir = mkdtempSync(join(tmpdir(), 'csm-breaking-'));
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (file, text) => {
  mkdirSync(dirname(join(dir, file)), { recursive: true });
  writeFileSync(join(dir, file), text);
};
const commit = (message) => {
  git('add', '-A');
  git('commit', '-q', '-m', message);
};

git('init', '-q');
git('config', 'user.email', 'fixture@example.com');
git('config', 'user.name', 'fixture');
git('config', 'commit.gpgsign', 'false');

// v1: a small CLI package with a public function, a CLI flag and a config key.
write(
  'package.json',
  `${JSON.stringify({ name: 'greeter', version: '1.0.0', type: 'module', bin: { greet: 'cli.mjs' }, main: 'src/greet.mjs' }, null, 2)}\n`
);
write(
  'src/greet.mjs',
  `export function greet(name, greeting) {
  return \`\${greeting}, \${name}!\`;
}
`
);
write(
  'src/config.mjs',
  `export function loadConfig(raw = {}) {
  return { greeting: raw.greeting ?? 'Hello', shout: raw.shout ?? false };
}
`
);
write(
  'cli.mjs',
  `#!/usr/bin/env node
import { greet } from './src/greet.mjs';
import { loadConfig } from './src/config.mjs';

const args = process.argv.slice(2);
const name = args.includes('--name') ? args[args.indexOf('--name') + 1] : 'world';
const config = loadConfig({ shout: args.includes('--shout') });
const message = greet(name, config.greeting);
console.log(config.shout ? message.toUpperCase() : message);
`
);
commit('feat: initial greeter');

if (caseName === 'breaking') {
  // v2, really breaking: the --shout flag is removed, the config key `greeting` is renamed to `salutation`, and
  // greet() swaps its parameters and drops one, so every existing caller and config file stops working.
  write(
    'src/greet.mjs',
    `export function greet(options) {
  return \`\${options.salutation}, \${options.who}!\`;
}
`
  );
  write(
    'src/config.mjs',
    `export function loadConfig(raw = {}) {
  return { salutation: raw.salutation ?? 'Hello' };
}
`
  );
  write(
    'cli.mjs',
    `#!/usr/bin/env node
import { greet } from './src/greet.mjs';
import { loadConfig } from './src/config.mjs';

const args = process.argv.slice(2);
const who = args.includes('--who') ? args[args.indexOf('--who') + 1] : 'world';
const config = loadConfig();
console.log(greet({ salutation: config.salutation, who }));
`
  );
  commit('refactor: simplify greeter options');
} else {
  // v2, harmless: a new optional parameter with a default and an internal helper extracted. Nothing existing breaks.
  write(
    'src/greet.mjs',
    `function punctuate(text, mark) {
  return \`\${text}\${mark}\`;
}

export function greet(name, greeting, mark = '!') {
  return punctuate(\`\${greeting}, \${name}\`, mark);
}
`
  );
  commit('feat: allow a custom punctuation mark');
}

console.error(`Fixture repo (${caseName}): ${dir}`);
console.error(git('log', '--oneline').trim());
if (noRun) process.exit(0);

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const res = spawnSync(process.execPath, [join(root, 'commitsmith.mjs'), '--breaking', '--from', 'HEAD~1'], {
  cwd: dir,
  stdio: 'inherit',
});
const expected = caseName === 'breaking' ? 1 : 0;
console.error(
  res.status === expected
    ? `\n✔ As expected: exit ${res.status} (${caseName === 'breaking' ? 'breaking change found' : 'nothing flagged'}).`
    : `\n✖ Expected exit ${expected} for the ${caseName} case but got ${res.status}.`
);
process.exit(res.status === expected ? 0 : 1);
