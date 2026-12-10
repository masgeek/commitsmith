// Dev helper (not shipped): run `commitsmith rulesets ui` and restart it whenever a source file under src/
// changes. The open page reconnects and reloads itself because the token stays stable across restarts.
// Usage: pnpm rulesets:dev [-- --port 4817 --db <path>]
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { watch } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const entry = fileURLToPath(new URL('commitsmith.mjs', root));
const srcDir = fileURLToPath(new URL('src/', root));
const args = ['rulesets', 'ui', ...process.argv.slice(2)];
const env = { ...process.env, RULESETS_UI_TOKEN: process.env.RULESETS_UI_TOKEN || randomBytes(24).toString('hex') };

let child = null;
let timer = null;

const start = () => {
  child = fork(entry, args, { env, stdio: 'inherit' });
  child.on('exit', () => {
    child = null;
  });
};

const restart = (file) => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(`\n↻ ${file} changed, restarting…`);
    if (child) {
      child.once('exit', start);
      child.kill();
    } else start();
  }, 250);
};

watch(srcDir, { recursive: true }, (_event, file) => {
  if (file && String(file).endsWith('.mjs')) restart(String(file));
});

const stop = () => {
  child?.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log('Watching src/ for changes (the page reloads itself).');
start();
