// Suggest GitHub Actions workflows (and dependabot config) a repo is missing, from what is actually in it.
// Offline and deterministic: it reads the repo's root files, .github and its existing workflows through the
// official API, detects the stack, and offers ready-to-use templates. Nothing is written to GitHub; templates are
// shown, or written to a local folder you name. Each suggestion lists the check names it would add, so once it is
// merged those checks can be required by the rulesets.
import * as lib from './lib.mjs';

const MAX_WORKFLOWS = 20;
const MAX_FILE_CHARS = 20000;

// "${{ expr }}" without fighting template literals.
const x = (expr) => '$' + '{{ ' + expr + ' }}';

/** The repo's root file names, .github files, workflow files (with text) and package.json text, in one GraphQL call. */
export async function fetchRepoFacts(repo) {
  const [owner, name] = repo.split('/');
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(name)) throw new Error(`bad repo: ${repo}`);
  const q = `{ repository(owner: "${owner}", name: "${name}") {
    defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100) { nodes { name } }
    root: object(expression: "HEAD:") { ... on Tree { entries { name type } } }
    github: object(expression: "HEAD:.github") { ... on Tree { entries { name type } } }
    workflows: object(expression: "HEAD:.github/workflows") { ... on Tree { entries { name object { ... on Blob { text } } } } }
    pkg: object(expression: "HEAD:package.json") { ... on Blob { text } }
  } }`;
  const data = (await lib.ghJsonAsyncFor(owner, 'api', 'graphql', '-f', `query=${q}`)).data?.repository;
  if (!data) throw new Error(`cannot read ${repo}`);
  return {
    defaultBranch: data.defaultBranchRef?.name || 'main',
    branches: (data.refs?.nodes || []).map((n) => n.name),
    root: (data.root?.entries || []).map((e) => e.name),
    github: (data.github?.entries || []).map((e) => e.name),
    workflows: (data.workflows?.entries || [])
      .filter((e) => /\.ya?ml$/i.test(e.name))
      .slice(0, MAX_WORKFLOWS)
      .map((e) => ({ name: e.name, text: String(e.object?.text || '').slice(0, MAX_FILE_CHARS) })),
    packageJson: data.pkg?.text || '',
  };
}

const hasFile = (files, re) => files.some((f) => re.test(f));

/** Pure: the stacks present in a repo, from its root file names and package.json text. */
export function detectStacks({ root = [], packageJson = '' }) {
  const stacks = [];
  if (root.includes('package.json')) {
    let scripts = {};
    try {
      scripts = JSON.parse(packageJson || '{}').scripts || {};
    } catch {
      /* unreadable package.json: assume no scripts */
    }
    const pm = root.includes('pnpm-lock.yaml')
      ? 'pnpm'
      : root.includes('yarn.lock')
        ? 'yarn'
        : root.includes('bun.lock') || root.includes('bun.lockb')
          ? 'bun'
          : 'npm';
    stacks.push({ id: 'node', pm, scripts: Object.keys(scripts), codeql: 'javascript-typescript' });
  }
  if (hasFile(root, /^(pyproject\.toml|requirements.*\.txt|setup\.py|Pipfile)$/)) {
    stacks.push({ id: 'python', poetry: root.includes('poetry.lock'), codeql: 'python' });
  }
  if (root.includes('go.mod')) stacks.push({ id: 'go', codeql: 'go' });
  if (root.includes('Cargo.toml')) stacks.push({ id: 'rust', codeql: 'rust' });
  if (root.includes('pom.xml')) stacks.push({ id: 'maven', codeql: 'java-kotlin' });
  if (hasFile(root, /^(build\.gradle|build\.gradle\.kts|settings\.gradle(\.kts)?)$/)) {
    stacks.push({ id: 'gradle', wrapper: root.includes('gradlew'), codeql: 'java-kotlin' });
  }
  if (root.includes('composer.json')) stacks.push({ id: 'php' });
  if (root.includes('Gemfile')) stacks.push({ id: 'ruby', codeql: 'ruby' });
  if (hasFile(root, /\.(sln|csproj|fsproj)$/)) stacks.push({ id: 'dotnet', codeql: 'csharp' });
  return stacks;
}

// ---- templates ----

// A YAML flow list of branch names (double quoted, so any allowed name is safe).
export const yamlList = (branches) => `[${branches.map((b) => JSON.stringify(b)).join(', ')}]`;

// Runs on pull requests into, and pushes to, the chosen branches.
const header = (name, branches) =>
  `name: ${name}\n\non:\n  pull_request:\n    branches: ${yamlList(branches)}\n  push:\n    branches: ${yamlList(branches)}\n\npermissions:\n  contents: read\n`;

const nodeCi = (s, br) => {
  const run = (sc, cmd) => (s.scripts.includes(sc) ? `      - run: ${cmd}\n` : '');
  const exec = s.pm === 'npm' ? 'npm run' : `${s.pm} run`;
  const install = {
    npm: 'npm ci',
    pnpm: 'pnpm install --frozen-lockfile',
    yarn: 'yarn install --frozen-lockfile',
    bun: 'bun install --frozen-lockfile',
  }[s.pm];
  const setup =
    s.pm === 'pnpm'
      ? `      - uses: pnpm/action-setup@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: ${x('matrix.node')}\n          cache: pnpm\n`
      : s.pm === 'bun'
        ? `      - uses: oven-sh/setup-bun@v2\n`
        : `      - uses: actions/setup-node@v4\n        with:\n          node-version: ${x('matrix.node')}\n          cache: ${s.pm}\n`;
  return (
    header('CI', br) +
    `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    strategy:\n      fail-fast: false\n      matrix:\n        node: [22, 24]\n    steps:\n      - uses: actions/checkout@v4\n${setup}      - run: ${install}\n` +
    run('lint', `${exec} lint`) +
    run('typecheck', `${exec} typecheck`) +
    run('build', `${exec} build`) +
    (s.scripts.includes('test') ? `      - run: ${s.pm === 'npm' ? 'npm test' : `${s.pm} test`}\n` : '')
  );
};

const CI = {
  node: { file: 'ci.yml', checks: ['check (22)', 'check (24)'], build: nodeCi },
  python: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-python@v5\n        with:\n          python-version: '3.12'\n          cache: pip\n      - run: python -m pip install --upgrade pip\n      - run: pip install -e . pytest || pip install -r requirements.txt pytest\n      - run: pytest\n`,
  },
  go: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-go@v5\n        with:\n          go-version-file: go.mod\n      - run: go vet ./...\n      - run: go test ./...\n`,
  },
  rust: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: dtolnay/rust-toolchain@stable\n        with:\n          components: clippy, rustfmt\n      - uses: Swatinem/rust-cache@v2\n      - run: cargo fmt --check\n      - run: cargo clippy --all-targets -- -D warnings\n      - run: cargo test\n`,
  },
  maven: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-java@v4\n        with:\n          distribution: temurin\n          java-version: '21'\n          cache: maven\n      - run: mvn -B verify\n`,
  },
  gradle: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-java@v4\n        with:\n          distribution: temurin\n          java-version: '21'\n          cache: gradle\n      - run: ${s.wrapper ? './gradlew' : 'gradle'} build\n`,
  },
  php: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: shivammathur/setup-php@v2\n        with:\n          php-version: '8.3'\n          tools: composer\n      - run: composer install --no-interaction --prefer-dist\n      - run: composer test --if-present\n`,
  },
  ruby: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: ruby/setup-ruby@v1\n        with:\n          bundler-cache: true\n      - run: bundle exec rake\n`,
  },
  dotnet: {
    file: 'ci.yml',
    checks: ['check'],
    build: (s, br) =>
      header('CI', br) +
      `\njobs:\n  check:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-dotnet@v4\n        with:\n          dotnet-version: 8.x\n      - run: dotnet build --nologo\n      - run: dotnet test --no-build --nologo\n`,
  },
};

const codeqlYaml = (langs, br) =>
  `name: CodeQL\n\non:\n  pull_request:\n    branches: ${yamlList(br)}\n  push:\n    branches: ${yamlList(br)}\n  schedule:\n    - cron: '0 6 * * 1'\n\njobs:\n  analyze:\n    runs-on: ubuntu-latest\n    permissions:\n      contents: read\n      security-events: write\n    strategy:\n      fail-fast: false\n      matrix:\n        language: [${langs.join(', ')}]\n    steps:\n      - uses: actions/checkout@v4\n      - uses: github/codeql-action/init@v3\n        with:\n          languages: ${x('matrix.language')}\n          build-mode: none\n      - uses: github/codeql-action/analyze@v3\n`;

const commitLintYaml = (br) =>
  `name: Commit messages\n\non:\n  pull_request:\n    branches: ${yamlList(br)}\n\npermissions:\n  contents: read\n\njobs:\n  commits:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          fetch-depth: 0\n      - uses: masgeek/commitsmith@main # pin a tag or SHA in real projects\n`;

const dependabotYaml = (stacks, hasDocker) => {
  const eco = {
    node: 'npm',
    python: 'pip',
    go: 'gomod',
    rust: 'cargo',
    maven: 'maven',
    gradle: 'gradle',
    php: 'composer',
    ruby: 'bundler',
    dotnet: 'nuget',
  };
  const block = (e) => `  - package-ecosystem: ${e}\n    directory: /\n    schedule:\n      interval: weekly\n`;
  const list = [
    ...new Set(stacks.map((s) => eco[s.id]).filter(Boolean)),
    ...(hasDocker ? ['docker'] : []),
    'github-actions',
  ];
  return `version: 2\nupdates:\n${list.map(block).join('')}`;
};

const dockerYaml = (br) =>
  `name: Docker build\n\non:\n  pull_request:\n    branches: ${yamlList(br)}\n  push:\n    branches: ${yamlList(br)}\n\npermissions:\n  contents: read\n\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: docker/setup-buildx-action@v3\n      - uses: docker/build-push-action@v6\n        with:\n          context: .\n          push: false\n          cache-from: type=gha\n          cache-to: type=gha,mode=max\n`;

const releaseYaml = (br) =>
  `name: Release\n\non:\n  push:\n    branches: ${yamlList(br)}\n\npermissions:\n  contents: write\n\njobs:\n  release:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n        with:\n          fetch-depth: 0\n      - uses: masgeek/commitsmith/release@main # tags the next version from conventional commits and publishes a GitHub Release\n`;

/**
 * Pure: what is missing. `facts` is { root, github, workflows: [{name, text}], packageJson }.
 * Returns { stacks, existing: [file], suggestions: [{ id, title, file, reason, checks, yaml }] }; each suggestion
 * carries the path to write it to and the check names it would report. A suggestion is skipped when an existing
 * workflow already covers it.
 */
export function suggestWorkflows(facts, { branches } = {}) {
  const { root = [], github = [], workflows = [] } = facts;
  const known = facts.branches || [];
  const def = facts.defaultBranch || 'main';
  // Where the workflows run: the chosen branches, else the default branch plus develop/main when they exist.
  const br = branches?.length ? branches : lib.workflowBranchSelection(known, def);
  // Releases come from one branch: the default one when it is selected, otherwise the first selected.
  const releaseBr = [br.includes(def) ? def : br[0]];
  const all = workflows.map((w) => w.text).join('\n');
  const on = (re) => re.test(all);
  const stacks = detectStacks(facts);
  const taken = new Set(workflows.map((w) => w.name));
  const pick = (file) => {
    if (!taken.has(file)) return file;
    const [base, ext] = file.split('.');
    for (let i = 2; ; i++) if (!taken.has(`${base}-${i}.${ext}`)) return `${base}-${i}.${ext}`;
  };
  const out = [];
  const add = (s) => {
    const file = pick(s.file);
    taken.add(file);
    out.push({
      ...s,
      path: file.endsWith('.yml') && s.id === 'dependabot' ? '.github/dependabot.yml' : `.github/workflows/${file}`,
      file,
    });
  };

  const prTested = (re) => workflows.some((w) => /pull_request/.test(w.text) && re.test(w.text));
  const TESTED = {
    node: /\b(npm|pnpm|yarn|bun)\s+(run\s+)?(test|ci|lint|build)\b/,
    python: /\b(pytest|unittest|tox|nox)\b/,
    go: /\bgo\s+(test|vet|build)\b/,
    rust: /\bcargo\s+(test|clippy|check|build)\b/,
    maven: /\bmvn\b/,
    gradle: /\bgradlew?\b/,
    php: /\b(composer|phpunit)\b/,
    ruby: /\b(bundle exec|rake|rspec)\b/,
    dotnet: /\bdotnet\s+(test|build)\b/,
  };
  for (const s of stacks) {
    if (prTested(TESTED[s.id])) continue;
    const t = CI[s.id];
    add({
      id: `ci-${s.id}`,
      title: `CI for ${s.id}`,
      file: stacks.filter((o) => CI[o.id]).length > 1 ? `ci-${s.id}.yml` : t.file,
      reason: `${s.id} project detected but no pull-request workflow builds or tests it.`,
      checks: t.checks,
      yaml: t.build(s, br),
    });
  }

  const langs = [...new Set(stacks.map((s) => s.codeql).filter(Boolean))];
  if (langs.length && !on(/codeql/i)) {
    add({
      id: 'codeql',
      title: 'CodeQL code scanning',
      file: 'codeql.yml',
      reason: `Static security analysis for ${langs.join(', ')}; free for public repositories.`,
      checks: langs.map((l) => `analyze (${l})`),
      yaml: codeqlYaml(langs, br),
    });
  }

  if (!on(/masgeek\/commitsmith|commitlint|semantic-pull-request|conventional-commit/i)) {
    add({
      id: 'commit-lint',
      title: 'Commit message check',
      file: 'commits.yml',
      reason: 'No workflow checks commit messages; this one lints every commit offline (no model).',
      checks: ['commits'],
      yaml: commitLintYaml(br),
    });
  }

  if (
    !on(
      /commitsmith\/release|semantic-release|release-please|changesets|github-tag-action|softprops\/action-gh-release|gh release/i
    )
  ) {
    add({
      id: 'release',
      title: 'Automatic releases from commits',
      file: 'release.yml',
      reason: 'Nothing creates tags or GitHub Releases; this derives the next version from conventional commits.',
      checks: [],
      yaml: releaseYaml(releaseBr),
    });
  }

  if (root.some((f) => /^Dockerfile/.test(f)) && !on(/docker\/build-push-action|docker\s+build/i)) {
    add({
      id: 'docker',
      title: 'Docker build check',
      file: 'docker.yml',
      reason: 'A Dockerfile exists but nothing verifies that it builds.',
      checks: ['build'],
      yaml: dockerYaml(br),
    });
  }

  if (
    !github.includes('dependabot.yml') &&
    !github.includes('dependabot.yaml') &&
    !root.some((f) => /^renovate|^\.renovaterc/.test(f))
  ) {
    add({
      id: 'dependabot',
      title: 'Dependency update PRs (dependabot)',
      file: 'dependabot.yml',
      reason: 'No dependabot or renovate config; this keeps dependencies and action versions current.',
      checks: [],
      yaml: dependabotYaml(
        stacks,
        root.some((f) => /^Dockerfile/.test(f))
      ),
    });
  }
  return { stacks, branches: br, existing: workflows.map((w) => w.name), suggestions: out };
}

/** The PR title/body/files for a set of suggestions, and the base branch. Pure. */
export function workflowPrPlan(repo, result, ids) {
  const picked = result.suggestions.filter((s) => !ids || ids.includes(s.id));
  const checks = picked.flatMap((s) => s.checks);
  return {
    base: result.defaultBranch,
    title: `👷 ci(workflows): add ${picked.map((s) => s.id).join(', ')}`,
    files: picked.map((s) => ({ path: s.path, content: s.yaml, message: `👷 ci(workflows): add ${s.path}` })),
    body:
      `Adds the suggested workflows after evaluating \`${repo}\` (stack: ${result.stacks.map((s) => s.id).join(', ') || 'unknown'}; branches: ${result.branches.join(', ')}).\n\n` +
      picked.map((s) => `- **${s.title}**${s.ai ? ' (AI)' : ''} (\`${s.path}\`): ${s.reason}`).join('\n') +
      (checks.length
        ? `\n\nOnce these have run, require the checks with \`commitsmith rulesets ${repo}\`: ${checks.join(', ')}.`
        : '') +
      (picked.some((s) => s.ai)
        ? "\n\nWorkflows marked AI were written by a language model from this repository's files; read them closely before merging."
        : '') +
      '\n\nReview the templates before merging.',
    picked,
  };
}

/** Open the pull request for the picked suggestions (as the bot when one is configured). Returns { url, number, branch }. */
export function createWorkflowPr(repo, result, ids) {
  const plan = workflowPrPlan(repo, result, ids);
  if (!plan.files.length) throw new Error('nothing selected');
  return lib.createFilesPr(repo, plan);
}

/** Facts from GitHub, then suggestions. */
export async function evaluateRepo(repo, { branches } = {}) {
  const facts = await fetchRepoFacts(repo);
  return { ...suggestWorkflows(facts, { branches }), allBranches: facts.branches, defaultBranch: facts.defaultBranch };
}
