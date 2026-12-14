import fs from 'node:fs';
import {
  formatChangelogSection,
  buildReleaseRanges,
  renderChangelog,
  mergeChangelogSections,
  classifyCommit,
  isChangelogBookkeeping,
  visibleForChangelog,
} from '../conventional.mjs';
import * as clack from '@clack/prompts';
import {
  getCommitsDetailed,
  listVersionTags,
  isStrictAncestor,
  resolveCommit,
  listBranches,
  getCurrentBranch,
} from '../git.mjs';
import { isInteractive } from '../tty.mjs';
import { cancelled } from '../wizard-ui.mjs';
import {
  releaseNotesFromRef,
  releaseNotesBranch,
  releaseNotesOutput,
  releaseVersion,
  changelogAll,
  changelogUnreleasedOnly,
  changelogRebuild,
  changelogStdout,
  changelogCombine,
  changelogAi,
  autoYes,
} from '../cli-args.mjs';

/** Where the changelog is written when --output isn't given. */
export const DEFAULT_CHANGELOG_FILE = 'CHANGELOG.md';
import { die } from '../die.mjs';

/**
 * Builds the changelog sections, newest first: the unreleased changes (commits
 * since the newest tag) followed by one section per semver tag, each holding
 * the commits since the previous tag. `from` limits the history to what came
 * after that ref. Pure apart from `commitsFor(base)`, which returns the commits
 * in base..target (base null = the start of history).
 */
export function buildChangelogSections({
  tags,
  from = null,
  commitsFor,
  all = false,
  unreleasedLabel = null,
  today,
  combine = false,
}) {
  const included = from ? tags.filter((t) => isStrictAncestor(from, t.tag)) : tags;
  const releases = buildReleaseRanges(included, from);

  const unreleasedBase = included[0]?.tag ?? from;
  const sections = [
    {
      unreleased: true,
      version: unreleasedLabel,
      markdown: formatChangelogSection({
        version: unreleasedLabel,
        date: today,
        commits: commitsFor(unreleasedBase, null),
        all,
        combine,
      }),
    },
  ];
  for (const r of releases) {
    sections.push({
      unreleased: false,
      version: r.version,
      markdown: formatChangelogSection({
        version: r.version,
        date: r.date,
        commits: commitsFor(r.base, r.tag),
        all,
        combine,
      }),
    });
  }
  return sections;
}

/** The release branch the changelog is built against: main (or master), local first, else the remote's. */
export function defaultChangelogTarget(exists = resolveCommit) {
  return ['main', 'origin/main', 'master', 'origin/master'].find((ref) => exists(ref)) ?? null;
}

/**
 * Which ref the changelog is built against. An explicit --branch wins. Otherwise main, and on a terminal
 * (not with --stdout or -y) the user is asked, main preselected. Without a main branch it is HEAD.
 * Returns null when the prompt is cancelled.
 */
export async function chooseChangelogTarget({ explicit = '', interactive = false, exists = resolveCommit } = {}) {
  if (explicit) return explicit;
  const main = defaultChangelogTarget(exists);
  if (!interactive) return main ?? 'HEAD';

  const current = getCurrentBranch();
  const options = [];
  if (main) options.push({ value: main, label: main, hint: 'the release branch (recommended)' });
  for (const b of listBranches(12)) if (b !== main) options.push({ value: b, label: b });
  options.push({ value: 'HEAD', label: `Current checkout (${current ?? 'HEAD'})` });
  const choice = await clack.select({
    message: 'Build the changelog against which branch?',
    options,
    initialValue: main ?? 'HEAD',
  });
  return cancelled(choice) ? null : choice;
}

/**
 * Like buildChangelogSections, but each section the caller wants improved (`wants(version)`; the
 * unreleased one has version null/label) goes through `improve(items, { version })` — the model — and the
 * rest are formatted as usual. Sections are improved one after another.
 */
export async function buildChangelogSectionsImproved({
  tags,
  from = null,
  commitsFor,
  all = false,
  unreleasedLabel = null,
  today,
  combine = false,
  wants = () => true,
  improve,
}) {
  const plain = buildChangelogSections({ tags, from, commitsFor, all, unreleasedLabel, today, combine });
  const included = from ? tags.filter((t) => isStrictAncestor(from, t.tag)) : tags;
  const ranges = [
    { unreleased: true, version: unreleasedLabel, date: today, base: included[0]?.tag ?? from, tag: null },
    ...buildReleaseRanges(included, from).map((r) => ({
      unreleased: false,
      version: r.version,
      date: r.date,
      base: r.base,
      tag: r.tag,
    })),
  ];
  const out = [];
  for (const [i, r] of ranges.entries()) {
    if (!wants(r)) {
      out.push(plain[i]);
      continue;
    }
    const items = visibleForChangelog(
      commitsFor(r.base, r.tag)
        .map(classifyCommit)
        .filter((c) => !isChangelogBookkeeping(c)),
      all
    );
    const { entries } = await improve(items, { version: r.version });
    out.push({
      unreleased: r.unreleased,
      version: r.version,
      markdown: formatChangelogSection({ version: r.version, date: r.date, commits: [], all, entries }),
    });
  }
  return out;
}

/**
 * `--changelog [--from <ref>] [--branch <ref>] [--release-version <v>] [--all]
 *  [--unreleased] [--rebuild] [--output <file>] [--stdout]`
 *
 * Writes CHANGELOG.md (or --output <file>); --stdout prints instead. A full
 * changelog from git history: the unreleased changes first, then every
 * semver tag newest to oldest with its date and the commits since the previous
 * tag — breaking changes (with their footers) first, then commits by type;
 * ci/test/style/chore are hidden unless --all. Offline, no model.
 *  --release-version v   label the unreleased changes as v (today's date) instead of [Unreleased]
 *  --unreleased          only the unreleased section
 *  --from <ref>          only history after that ref
 *  --stdout              print instead of writing a file
 *  --output <file>       write this file instead of CHANGELOG.md: created if missing; otherwise [Unreleased] is refreshed
 *                        and missing releases are inserted, while releases already in the file
 *                        are left as written (--rebuild regenerates the whole file)
 */
export async function runChangelogMode() {
  const targetRef = await chooseChangelogTarget({
    explicit: releaseNotesBranch,
    interactive: isInteractive() && !changelogStdout && !autoYes,
  });
  if (!targetRef) return;
  if (!releaseNotesBranch) console.error(`Building the changelog against ${targetRef}.`);
  if (!resolveCommit(targetRef)) die(`--branch: "${targetRef}" is not a valid ref in this repo.`);
  if (releaseNotesFromRef && !resolveCommit(releaseNotesFromRef))
    die(`--from: "${releaseNotesFromRef}" is not a valid ref in this repo.`);

  const tags = listVersionTags(targetRef);
  const file = releaseNotesOutput || DEFAULT_CHANGELOG_FILE;
  let existing = '';
  try {
    existing = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') die(`Could not read ${file}: ${err.code || err.message}`);
  }

  const common = {
    tags,
    from: releaseNotesFromRef,
    commitsFor: (base, tag) => getCommitsDetailed(base, tag ?? targetRef),
    all: changelogAll,
    unreleasedLabel: releaseVersion,
    today: new Date().toISOString().slice(0, 10),
    combine: changelogCombine || changelogAi,
  };
  let sections;
  if (changelogAi) {
    // The model only sees what will be written: the unreleased section, plus (without --rebuild, and when a
    // file exists) releases that are not in it yet. Everything else keeps its existing text.
    const writesAll = changelogRebuild || changelogStdout || !existing.trim();
    const present = (v) => new RegExp(`^## \\[v?${v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\]`, 'm').test(existing);
    const { aiImproveEntries } = await import('../changelog-ai.mjs');
    let aiUsed = 0;
    sections = await buildChangelogSectionsImproved({
      ...common,
      wants: (r) => r.unreleased || (!changelogUnreleasedOnly && (writesAll || !present(r.version))),
      improve: async (items, { version }) => {
        const res = await aiImproveEntries(items, { version, note: (m) => console.error(`⚠ ${m}`) });
        if (res.ai) aiUsed++;
        return res;
      },
    });
    console.error(`Model tidied ${aiUsed} section(s).`);
  } else {
    sections = buildChangelogSections(common);
  }

  if (tags.length === 0 && !releaseNotesFromRef) {
    console.error('No version tags found — the whole history is shown as unreleased.');
  }

  const wanted = changelogUnreleasedOnly ? sections.slice(0, 1) : sections;

  if (changelogStdout) {
    console.log(changelogUnreleasedOnly ? wanted[0].markdown : renderChangelog(wanted).trimEnd());
    return;
  }

  const content =
    changelogRebuild || !existing.trim() ? renderChangelog(wanted) : mergeChangelogSections(existing, wanted);
  try {
    fs.writeFileSync(file, content, 'utf8');
  } catch (err) {
    die(`Could not write ${file}: ${err.code || err.message}`);
  }
  const releases = wanted.filter((s) => !s.unreleased).length;
  console.error(
    `${existing.trim() ? (changelogRebuild ? 'Rebuilt' : 'Updated') : 'Created'} ${file}: ` +
      `${releaseVersion ? `[${releaseVersion}]` : '[Unreleased]'} plus ${releases} release${releases === 1 ? '' : 's'}.`
  );
}
