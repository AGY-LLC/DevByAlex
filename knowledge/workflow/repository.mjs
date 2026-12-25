// Portable, read-only comparison of two committed trees. Never load code or
// policy from the project being checked, even when invoked by a Git hook.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const usage = 'Usage: node repository.mjs BASE_SHA [HEAD_SHA] or a pull_request / merge_group event.';
const markdown = /\.(?:md|mdx|markdown|mdown|mkd)$/i;
const instruction = /^(.*\/)?(AGENTS|CLAUDE)\.md$/is;
const regular = /^(?:100644|100755) blob /;
const output = /(?:^|\/)(?:maestro-debug(?:-[^/]+)?|test-results|playwright-report|blob-report|verification-artifacts|allure-results|allure-report|\.nyc_output|coverage|cypress\/(?:screenshots|videos))(?:\/|$)/i;
const rawFile = /(?:^|\/)(?:junit(?:[-.][^/]*)?\.xml|trace\.zip|lcov\.info|[^/]+\.log)$/i;
const canonical = /^@AGENTS\.md(?:\r?\n)?$/;
const pluginImport = /^@\.\.\/AGENTS\.md(?:\r?\n)?$/;
const budget = 4096;
const generatedPointer = [
  '## Engineering work in Linear', '',
  'Follow [AGENTS.md](AGENTS.md) and run `node scripts/devbyalex-linear.mjs --help`',
  'from the repo root. Apply its gates, checkpoint every push in Linear and preserve',
  'project approvals. Never fall back to GitHub Issues or legacy queues.',
].join('\n');

function git(cwd, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
  Object.assign(env, { GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: '',
    GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_OPTIONAL_LOCKS: '0' });
  const data = execFileSync('git', ['--no-pager', '-c', 'core.fsmonitor=false', ...args],
    { cwd, env, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
}

function commit(cwd, sha, label) {
  if (typeof sha !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(sha) || /^0+$/.test(sha))
    throw Error('Expected a full, nonzero ' + label + ' commit SHA. ' + usage);
  try {
    const value = git(cwd, 'rev-parse', '--verify', '--end-of-options', sha + '^{commit}').trim();
    if (value === sha.toLowerCase()) return value;
  } catch { /* Include a recovery step without printing Git diagnostics from the target. */ }
  throw Error('Missing or invalid ' + label + ' commit ' + sha + '. Fetch both commits and their history.');
}

function revisions(args, env) {
  if (args.length > 2) throw Error(usage);
  if (args.length) return args;
  if (!env.GITHUB_EVENT_PATH) throw Error(usage);
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  // The source branch can predate the current base. Check the actual merge
  // candidate, including conflict resolutions, rather than the branch tip.
  const base = env.GITHUB_EVENT_NAME === 'pull_request' ? event.pull_request?.base?.sha
    : env.GITHUB_EVENT_NAME === 'merge_group' ? event.merge_group?.base_sha : null;
  if (!base || !env.GITHUB_SHA || env.GITHUB_SHA === base ||
      (env.GITHUB_EVENT_NAME === 'merge_group' && event.merge_group.head_sha !== env.GITHUB_SHA))
    throw Error('Missing or inconsistent GitHub base and candidate SHAs. ' + usage);
  return [base, env.GITHUB_SHA];
}

// Diff NUL-delimited tree entries by exact path, mode and object ID. No
// rename heuristics, textconv, smudge filters, worktree files or external diff.
function tree(cwd, sha) {
  const entries = new Map();
  const rows = git(cwd, 'ls-tree', '-r', '-z', '--full-tree', sha).split('\0');
  for (const row of rows) {
    if (!row) continue;
    const tab = row.indexOf('\t');
    if (tab < 0) throw Error('Malformed Git tree entry.');
    entries.set(row.slice(tab + 1), row.slice(0, tab));
  }
  return entries;
}

function allowedDocument(file, collections) {
  if (/(?:^|\/)(?:README|LICENSE|LICENCE|NOTICE|COPYING|CHANGELOG|SECURITY|CONTRIBUTING|CODE_OF_CONDUCT)(?:\.[a-z]{2}(?:-[a-z]{2})?)?\.(?:md|markdown)$/i.test(file)) return true;
  if (/^(?:docs\/)?(?:(?:(?:PRODUCT|PROJECT)[_-])?SPECS?|PRD|DESIGN|BRAND|STACK|ARCHITECTURE|IMPLEMENTATION_GUIDE|ACCEPTANCE_TESTS|DECISIONS|MEDIA_HANDLING)\.md$/i.test(file)) return true;
  if (/^docs\/(?:adrs?|features)\/[^/]+\.md$/i.test(file)) return true;
  if (/^(?:docs\/)?(?:specs?|brand|design|wireframes|references?|stack|architecture)\//i.test(file)) return true;
  if (/^(?:(?:\.claude|\.agents)\/)?(?:skills|agents|templates|knowledge)\//.test(file)) return true;
  if (/^\.github\/(?:pull_request_template(?:\/.*)?\.md|prompts\/.+\.prompt\.md)$/i.test(file)) return true;
  if (/(?:^|\/)(?:content|blog|help|help-center|lessons?|articles|posts|tutorials|journal)\//i.test(file)) return true;
  if (/^(?:src\/)?app\/(?:.*\/)?page\.mdx$/i.test(file)) return true;
  // Preserve existing product catalogs without making a new reports or
  // research directory an escape hatch in projects that never published one.
  if (collections.has('standalone skills') && /^[^/]+\/(?:references|examples|rules)\//.test(file)) return true;
  const collection = productCollection(file);
  return Boolean(collection && collections.has(collection));
}

function productCollection(file) {
  if (/^reports\/\d{4}-\d\d-\d\d-summary\.md$/.test(file)) return 'daily summaries';
  if (/^apps\/[^/]+\.brand\.md$/.test(file)) return 'brand briefs';
  if (/^queue\/(?:draft|pending|approved|scheduled|published)\//.test(file)) return 'editorial queue';
  if (/^[^/]+\/SKILL\.md$/.test(file)) return 'standalone skills';
  return /^(archive|ideas|research|docs\/research|brain|campaigns|data\/(?:reports|trends)|editorial|evaluation|corpus|integration|store|review)\//.exec(file)?.[1];
}

function governedClaude(text, destination = '') {
  const prior = text.replaceAll('\r\n', '\n').trim();
  const title = prior.match(/^# [^\n]+\n\n/)?.[0] ?? '';
  const withoutTitle = prior.slice(title.length);
  if (withoutTitle === generatedPointer) return '';
  if (!withoutTitle.startsWith(generatedPointer + '\n\n')) return prior;
  const rest = withoutTitle.slice(generatedPointer.length).trim();
  if (canonical.test(rest)) return '';
  const titled = title + rest;
  return destination.includes(titled) ? titled : rest;
}

function checkInstructions(cwd, before, after, report) {
  const blobs = new Map();
  function read(entry) {
    if (!regular.test(entry ?? '')) return '';
    if (!blobs.has(entry)) blobs.set(entry, git(cwd, 'cat-file', 'blob', entry.split(' ')[2]));
    return blobs.get(entry);
  }
  // Claude plugins reserve the root for distributable files. A project
  // import in .claude/ still points to the same governed instructions.
  const project = '.claude/CLAUDE.md';
  const manifest = '.claude-plugin/plugin.json';
  const relocating = !before.has(project) && canonical.test(read(before.get('CLAUDE.md'))) &&
    before.get('AGENTS.md') === after.get('AGENTS.md');
  const retained = !before.has('CLAUDE.md') && regular.test(before.get(manifest) ?? '') &&
    pluginImport.test(read(before.get(project)));
  const plugin = (relocating || retained) && !after.has('CLAUDE.md') &&
    regular.test(before.get(manifest) ?? '') && regular.test(after.get(manifest) ?? '') &&
    regular.test(after.get('AGENTS.md') ?? '') && pluginImport.test(read(after.get(project)));
  if (retained && !plugin) report(project, 'keep the plugin project import pointing to the root AGENTS.md');
  for (const file of new Set([...before.keys(), ...after.keys()])) {
    if (plugin && (file === 'CLAUDE.md' || file === project)) continue;
    const match = instruction.exec(file);
    if (!match) continue;
    const [, dir = '', role] = match;
    const old = before.get(file), next = after.get(file);
    if (!next || !regular.test(next)) {
      report(file, 'keep the tracked instructions as a regular file');
      continue;
    }
    if (!old && (file !== dir + role.toUpperCase() + '.md' || (dir && role === 'AGENTS'))) {
      report(file, 'use the existing project instructions instead of a new nested or alternate instruction file');
      continue;
    }
    const text = read(next);
    const prior = read(old);
    if (!text.trim() || text.includes('\0')) {
      report(file, 'empty or binary instructions');
      continue;
    }
    if (role.toUpperCase() === 'CLAUDE') {
      if (canonical.test(text)) {
        const sibling = after.get(dir + 'AGENTS.md');
        if (!regular.test(sibling ?? '')) report(file, '@AGENTS.md requires a regular sibling AGENTS.md');
        else if (prior && !canonical.test(prior) && !read(sibling).replaceAll('\r\n', '\n').includes(governedClaude(prior)))
          report(file, 'preserve the previous instructions in AGENTS.md before switching to the pointer');
      } else if (!old || canonical.test(prior) || /^@\S+$/.test(text.trim())) {
        report(file, 'use the canonical @AGENTS.md pointer');
      } else if (Buffer.byteLength(text) > Buffer.byteLength(prior)) {
        report(file, 'do not expand legacy Claude instructions. Consolidate them in AGENTS.md');
      }
    } else {
      if (/^@\S+$/.test(text.trim())) report(file, 'keep the governed instructions in AGENTS.md');
      // Transferring a long Claude policy intact can exceed one file's cap.
      // Credit only newly moved text and its separator, never a blanket waiver.
      const claude = dir + 'CLAUDE.md';
      const legacy = read(before.get(claude));
      const moved = legacy && !canonical.test(legacy) && canonical.test(read(after.get(claude)))
        ? governedClaude(legacy, text) : '';
      let transfer = 0;
      if (moved && !prior.includes(moved) && text.includes(moved)) {
        if (!text.includes(prior.trim())) report(file, 'retain the existing AGENTS.md policy during consolidation');
        transfer = Buffer.byteLength(moved) + 2;
      }
      const limit = Math.max(budget, Buffer.byteLength(prior) + transfer);
      if (Buffer.byteLength(text) > limit) report(file, 'instructions exceed the ' + limit + '-byte budget');
    }
  }
}

export function checkRepositoryFiles(cwd, base, head = git(cwd, 'rev-parse', '--verify', 'HEAD').trim()) {
  const before = tree(cwd, commit(cwd, base, 'base'));
  const after = tree(cwd, commit(cwd, head, 'head'));
  const issues = [];
  const report = (file, reason) => issues.push(JSON.stringify(file) + ': ' + reason);
  const collections = new Set();
  for (const [file, entry] of before) {
    if (regular.test(entry) && markdown.test(file)) collections.add(productCollection(file));
  }
  for (const [file, next] of after) {
    const old = before.get(file);
    if (old === next) continue;
    if (output.test(file) || rawFile.test(file)) {
      report(file, 'publish raw output as a run artifact');
    } else if (markdown.test(file) && !instruction.test(file) &&
      (!regular.test(next) || (!regular.test(old ?? '') && !allowedDocument(file, collections)))) {
      report(file, 'use an existing document, project reference, product source, feature card, ADR or Linear issue');
    }
  }
  checkInstructions(cwd, before, after, report);
  return issues;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const issues = checkRepositoryFiles(process.cwd(), ...revisions(process.argv.slice(2), process.env));
    for (const issue of issues) console.error(issue);
    if (issues.length) process.exitCode = 1;
    else console.log('Repository file policy passed.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
