import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const files = execFileSync('git', ['-C', root, 'diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
  encoding: 'utf8',
})
  .split('\0')
  .filter(Boolean);

if (files.length === 0) {
  console.log('format:staged: no staged files to format.');
  process.exit(0);
}

execFileSync(
  process.execPath,
  [require.resolve('prettier/bin/prettier.cjs'), '--write', '--ignore-unknown', ...files],
  {
    cwd: root,
    stdio: 'inherit',
  }
);
