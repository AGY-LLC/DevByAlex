// One inventory for Claude and Codex. Compute and validate the whole plan
// before writing any app file. Never delete a managed directory recursively.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync,
  realpathSync, renameSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const registry = join(root, '.onboarded-apps');
const stamp = '.claude/.devbyalex.json';
const source = 'AGY-LLC/DevByAlex';
const stat = file => lstatSync(file, { throwIfNoEntry: false });
const read = file => readFileSync(file, 'utf8');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();

const ignoredFiles = new Set();
function revision() {
  try {
    if (git(root, 'rev-parse', '--show-toplevel') !== root) return 'unknown';
    const inputs = ['install.sh', 'installer.mjs', '.claude-plugin', 'agents', 'skills',
      'knowledge', 'templates', 'tools/media'];
    const ignored = git(root, 'ls-files', '-z', '--others', '--ignored', '--exclude-standard',
      '--', ...inputs, ':(exclude)tools/media/node_modules');
    for (const name of ignored.split('\0').filter(Boolean)) ignoredFiles.add(name);
    if (git(root, 'status', '--porcelain', '--untracked-files=normal', '--', ...inputs)) {
      console.warn('Local package changes. The source revision will be recorded as unknown.');
      return 'unknown';
    }
    return git(root, 'rev-parse', 'HEAD');
  } catch { /* A source archive has no Git metadata. */ }
  return 'unknown';
}
function parse(args) {
  const flags = new Set(['--dry-run', '--with-media', '--with-typescript-checks']);
  const modes = new Set(['--copy', '--symlink', '--update', '--update-all', '--uninstall', '--workflow-only']);
  const options = { dry: args.includes('--dry-run'), media: args.includes('--with-media'),
    checks: args.includes('--with-typescript-checks') };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (flags.has(arg)) continue;
    if (arg === '--previous-sha256' || arg.startsWith('--previous-sha256=')) {
      const hash = arg === '--previous-sha256' ? args[++i] : arg.slice('--previous-sha256='.length);
      if (options.previous || !/^[a-f0-9]{64}$/i.test(hash)) throw Error('Expected one --previous-sha256 HEX digest.');
      options.previous = hash.toLowerCase();
      continue;
    }
    if (modes.has(arg) && !options.mode) options.mode = arg;
    else if (!arg.startsWith('-') && !options.target) options.target = arg;
    else throw Error('Unknown or conflicting argument: ' + arg);
  }
  if (options.previous && options.mode !== '--workflow-only') throw Error('--previous-sha256 requires --workflow-only.');
  if (options.mode === '--workflow-only') {
    if (!options.target || options.media || options.checks)
      throw Error('Usage: ./install.sh APP --workflow-only [--previous-sha256 HEX] [--dry-run]');
  } else if (options.mode === '--update-all') {
    if (options.target || options.media || options.checks) throw Error('--update-all only accepts --dry-run.');
  } else if (!options.target || (options.mode === '--uninstall' && (options.checks || options.media))) {
    throw Error('Usage: ./install.sh APP [--copy|--symlink|--update|--uninstall] [--dry-run] [--with-media] [--with-typescript-checks]');
  }
  return options;
}

// Do not follow an app symlink into another project. A managed link is a leaf.
function destination(app, path) {
  if (isAbsolute(path) || path.split('/').some(s => !s || s === '..' || s === '.')) throw Error('Invalid path: ' + path);
  const file = join(app, path);
  for (let dir = dirname(file); dir !== app; dir = dirname(dir)) {
    const parent = stat(dir);
    if (parent && !parent.isDirectory()) throw Error('Expected a regular directory at ' + dir);
  }
  return file;
}
function contents(file) {
  const info = stat(file);
  if (!info) return;
  if (info.isSymbolicLink()) return { link: readlinkSync(file) };
  if (!info.isFile()) throw Error('Expected a file or managed link at ' + file);
  return { data: readFileSync(file), executable: !!(info.mode & 0o111) };
}
function digest(entry) {
  if (!entry) return;
  const hash = createHash('sha256');
  return hash.update(entry.link !== undefined ? 'link:' : entry.executable ? 'exe:' : 'file:')
    .update(entry.link ?? entry.data).digest('hex');
}

function inventory(linked, media) {
  const entries = new Map();
  const skills = readdirSync(join(root, 'skills')).filter(s =>
    !ignoredFiles.has('skills/' + s + '/SKILL.md') && existsSync(join(root, 'skills', s, 'SKILL.md'))).sort();
  const agents = readdirSync(join(root, 'agents')).filter(s =>
    !ignoredFiles.has('agents/' + s) && s.endsWith('.md')).sort();
  function copy(src, dest) {
    if (ignoredFiles.has(src)) return;
    const file = join(root, src);
    if (linked) entries.set(dest, { link: file });
    else if (stat(file).isDirectory()) {
      for (const name of readdirSync(file).sort()) {
        if (!['node_modules', '.DS_Store', '.git'].includes(name)) copy(src + '/' + name, dest + '/' + name);
      }
    } else {
      const entry = contents(file);
      if (entry.link) throw Error('Unexpected source symlink: ' + src);
      entries.set(dest, entry);
    }
  }
  for (const name of skills) {
    copy('skills/' + name, '.claude/skills/' + name);
    entries.set('.agents/skills/' + name, { link: '../../.claude/skills/' + name });
  }
  for (const dir of ['templates', 'knowledge']) {
    copy(dir, '.claude/' + dir);
    entries.set('.agents/' + dir, { link: '../.claude/' + dir });
  }
  for (const name of agents) {
    const path = '.claude/agents/' + name;
    copy('agents/' + name, path);
    const role = 'dba-' + basename(name, '.md');
    const description = read(join(root, 'agents', name)).match(/^description: (?:>-?\n +)?(.+)$/m)?.[1];
    if (!description) throw Error('Missing role description in ' + name);
    const instructions = 'Read the applicable AGENTS.md and ' + path + ' from the project root. Follow the role body within your available permissions. Ignore Claude frontmatter. Refer nested delegation to the coordinating agent when unavailable.';
    const toml = 'name = ' + JSON.stringify(role) + '\ndescription = ' + JSON.stringify(description) +
      '\ndeveloper_instructions = ' + JSON.stringify(instructions) + '\n';
    entries.set('.codex/agents/' + role + '.toml', { data: Buffer.from(toml) });
  }
  if (media) copy('tools/media', 'tools/media');
  return { entries, skills, agents };
}

// Read only recognized package paths from older manifests. Historical Git
// blobs allow a legacy upgrade to distinguish upstream files from app edits.
function managedPath(path) {
  return /^(?:\.claude\/(?:skills\/[^/]+|agents\/[^/]+\.md|knowledge|templates)|tools\/media)(?:\/.*)?$/.test(path)
    || /^\.agents\/(?:skills\/[^/]+|knowledge|templates)$/.test(path)
    || /^\.codex\/agents\/dba-[\w-]+\.toml$/.test(path);
}

// Before 0.14 the stamp didn't distinguish copies from development links.
// Use the two package roots as hints only. Verify each target against the
// original path and revision below before replacing or unlinking anything.
function linkedInstall(app, old) {
  if (!old || old.managed_files) return old?.linked === true;
  return ['.claude/knowledge', '.claude/templates'].some(path =>
    stat(destination(app, path))?.isSymbolicLink());
}

function previousFiles(old, linked) {
  if (!old) return new Map();
  if (old.managed_files) {
    const files = new Map(Object.entries(old.managed_files));
    for (const [path, hash] of files) {
      if (!managedPath(path) || !/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid managed entry: ' + path);
    }
    return files;
  }
  if (!/^[0-9a-f]{7,40}$/.test(old.source_ref)) throw Error('Legacy install lacks a source revision. Reconcile it manually before updating.');
  if (linked && (typeof old.source_path !== 'string' || !isAbsolute(old.source_path)))
    throw Error('Legacy links require their original absolute source path. Reconcile the links manually.');
  const skills = new Set((old.managed_skills || '').split(' '));
  const agents = new Set((old.managed_agents || '').split(' '));
  const files = new Map();
  let tree;
  try {
    tree = git(root, 'ls-tree', '-rz', old.source_ref, '--', 'skills', 'agents', 'templates', 'knowledge', 'tools/media');
  } catch { throw Error('Fetch DevByAlex history for legacy revision ' + old.source_ref + ' before updating.'); }
  for (const line of tree.split('\0').filter(Boolean)) {
    const [meta, path] = line.split('\t');
    const [mode, kind, oid] = meta.split(' ');
    const [dir, name] = path.split('/');
    if (kind !== 'blob' || (dir === 'tools' && old.managed_tools !== 'media')) continue;
    if (dir === 'skills' && old.managed_skills && !skills.has(name)) continue;
    if (dir === 'agents' && old.managed_agents && !agents.has(name)) continue;
    if (linked) {
      const src = dir === 'knowledge' || dir === 'templates' ? dir : dir + '/' + name;
      const dest = dir === 'tools' ? src : '.claude/' + src;
      files.set(dest, digest({ link: join(old.source_path, src) }));
      continue;
    }
    const data = execFileSync('git', ['-C', root, 'cat-file', 'blob', oid]);
    files.set(dir === 'tools' ? path : '.claude/' + path, digest({ data, executable: mode === '100755' }));
  }
  return files;
}

function ignoreChange(app, media) {
  let file = join(app, '.gitignore');
  if (stat(file)?.isSymbolicLink()) {
    if (git(app, 'rev-parse', '--show-toplevel') !== app) throw Error('A linked .gitignore requires an app Git root.');
    file = git(app, 'rev-parse', '--path-format=absolute', '--git-path', 'info/exclude');
    if (stat(dirname(file))?.isSymbolicLink()) throw Error('Unsafe Git exclude directory.');
  }
  if (stat(file) && !stat(file).isFile()) throw Error('Expected a regular ignore file at ' + file);
  const text = existsSync(file) ? read(file) : '';
  const lines = text.split(/\r?\n/);
  const missing = ['/verification-artifacts/', ...(media ? ['/.media/'] : [])]
    .filter(line => {
      const last = lines.lastIndexOf(line);
      if (last < 0) return true;
      if (!lines.slice(last + 1).some(rule => rule.startsWith('!'))) return false;
      // A later negation can undo a literal match. Ask Git to resolve globs.
      if (!stat(join(app, '.git'))) return true;
      try {
        git(app, 'check-ignore', '--no-index', '--', line.slice(1) + 'run.json');
        return false;
      } catch (error) {
        if (error.status === 1) return true;
        throw error;
      }
    });
  if (missing.length) return { file, data: Buffer.from(text + (text && !text.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n') };
}

function write(file, entry) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = file + '.dba-' + process.pid;
  if (entry.link) symlinkSync(entry.link, temp);
  else writeFileSync(temp, entry.data, { flag: 'wx', mode: entry.executable ? 0o755 : 0o644 });
  renameSync(temp, file);
}

function install(app, options) {
  const { ref, version } = options;
  if (app === root || app.startsWith(root + '/') && ['skills', 'agents', 'knowledge', 'templates', 'tools'].includes(relative(root, app).split('/')[0]))
    throw Error('Choose a separate target outside the source package.');
  const record = destination(app, stamp);
  if (stat(record) && !stat(record).isFile()) throw Error('Expected a regular install stamp.');
  const old = existsSync(record) ? JSON.parse(read(record)) : undefined;
  if (old && old.name !== 'devbyalex') throw Error('Unrecognized install stamp at ' + record);
  const remove = options.mode === '--uninstall';
  if (!old && (remove || options.mode === '--update')) {
    throw Error('Missing ' + stamp + '. Preview a first install with ./install.sh APP --dry-run and reconcile legacy files.');
  }
  const linked = old ? linkedInstall(app, old) : options.mode === '--symlink';
  if (old && ((options.mode === '--symlink' && !linked) || (options.mode === '--copy' && linked)))
    throw Error('Preview and uninstall the existing install before switching copy/link modes.');
  const media = options.media || old?.managed_tools === 'media';
  const previous = previousFiles(old, linked);
  const { entries, skills, agents } = remove ? { entries: new Map() } : inventory(linked, media);
  const changes = [];
  const conflicts = [];
  if (!remove) {
    for (const dir of ['.agents', '.claude']) {
      for (const name of ['dev-autopilot', 'dev-schedule']) {
        const path = dir + '/skills/' + name;
        if (stat(destination(app, path)) && ![...previous.keys()].some(p => p === path || p.startsWith(path + '/')))
          console.warn('Review unowned retired skill:', path);
      }
    }
  }
  for (const path of new Set([...previous.keys(), ...entries.keys()])) {
    const file = destination(app, path);
    const actual = digest(contents(file));
    const next = entries.get(path);
    if (actual === digest(next)) {
      if (actual && !previous.has(path)) conflicts.push(path);
      continue;
    }
    if (actual && actual !== previous.get(path)) {
      conflicts.push(path);
      continue;
    }
    changes.push({ file, next, action: !next ? 'remove' : actual ? 'update' : 'add' });
  }

  // App-owned files are seeded once, never overwritten or removed.
  function seed(src, path) {
    const file = destination(app, path);
    if (!stat(file)) changes.push({ file, next: contents(join(root, 'templates', src)), action: 'seed' });
  }
  if (options.checks) {
    for (const name of ['eslint-typescript.mjs', 'tsconfig.strict.json']) seed('quality/' + name, 'config/devbyalex/' + name);
  }
  if (!remove) {
    const ignore = ignoreChange(app, media);
    if (ignore) changes.push({ file: ignore.file, next: ignore, action: 'ignore' });
    if (media) {
      // Older media installs shipped only the toolkit. Complete their
      // first setup once without restoring intentionally removed seeds later.
      if (options.media || !old?.managed_files) {
        seed('media.config.json', 'media.config.json');
        if (!existsSync(join(app, 'video/MEDIA_HANDLING.md'))) seed('MEDIA_HANDLING.md', 'MEDIA_HANDLING.md');
      }
      const config = destination(app, 'media.config.json');
      if (!stat(config)?.isFile() || /<project>|<owner>|<repo>/.test(read(config))) {
        console.warn('Media setup incomplete. Configure media.config.json with the real project, repository and storage prefix.');
      }
      console.log('Media: check the project guide and run media doctor before creating or uploading assets.');
    }
    const next = {
      name: 'devbyalex', version, source_ref: ref, source_path: source, linked,
      managed_skills: skills.join(' '), managed_agents: agents.join(' '), managed_tools: media ? 'media' : '',
      managed_files: Object.fromEntries([...entries].map(([path, entry]) => [path, digest(entry)]))
    };
    const { updated_at, ...before } = old || {};
    if (JSON.stringify(before) !== JSON.stringify(next) || changes.length) {
      const data = JSON.stringify({ ...next, updated_at: new Date().toISOString() }, null, 2) + '\n';
      changes.push({ file: record, next: { data: Buffer.from(data) }, action: 'stamp' });
    }
  } else changes.push({ file: record, action: 'remove' });

  console.log(app, old?.source_ref ?? 'new', '->', remove ? 'uninstall' : ref, options.dry ? '(preview)' : '');
  for (const { file, action } of changes) console.log(action, relative(app, file));
  for (const path of conflicts) console.error('conflict: locally edited or unowned', path);
  if (conflicts.length) throw Error('No files changed. Review conflicts and move or reconcile local edits first.');
  if (options.dry) return;
  for (const { file, next } of changes) {
    if (next) write(file, next);
    else {
      unlinkSync(file);
      // Keep app-owned siblings and all nonempty directories.
      for (let dir = dirname(file); dir !== app; dir = dirname(dir)) {
        if (readdirSync(dir).length) break;
        rmdirSync(dir);
      }
    }
  }
}

// Standalone copies deliberately have no manifest or registry. An upgrade
// needs the SHA-256 of the previous trusted release, not the app's local file.
function installWorkflow(options) {
  const app = resolve(options.target);
  if (realpathSync(app) !== app || !stat(app).isDirectory() || /[\r\n]/.test(app))
    throw Error('Use the canonical path to an existing project directory without symlinks.');
  if (app === root || app.startsWith(root + '/')) throw Error('Choose a target outside the source package.');
  const path = 'scripts/devbyalex-linear.mjs';
  const file = destination(app, path);
  const next = contents(destination(root, 'knowledge/workflow/linear.mjs'));
  if (!next?.data?.length) throw Error('Expected a regular, nonempty Linear source script.');
  const actual = contents(file);
  const sha256 = entry => createHash('sha256').update(entry.data).digest('hex');
  const same = actual?.data?.equals(next.data) && actual.executable === next.executable;
  if (actual && (!actual.data || actual.executable !== next.executable ||
      (!same && sha256(actual) !== options.previous)))
    throw Error('Conflict: locally edited or unowned ' + path + '. Verify the prior release before upgrading.');
  if (!actual && options.previous) throw Error('Expected an existing workflow script for upgrade.');
  console.log(options.dry ? '(preview)' : app, same ? 'unchanged' : actual ? 'update' : 'add', path, 'sha256', sha256(next));
  if (options.dry || same) return;
  if (actual) return write(file, next);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next.data, { flag: 'wx', mode: next.executable ? 0o755 : 0o644 });
}

function main(options) {
  if (options.mode === '--workflow-only') return installWorkflow(options);
  options.ref = revision();
  options.version = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'))).version;
  if (stat(registry) && !stat(registry).isFile()) throw Error('Expected a regular local registry.');
  const apps = new Set(existsSync(registry) ? read(registry).split('\n').filter(Boolean) : []);
  if (options.mode === '--update-all') {
    if (!apps.size) console.log('No registered projects in this checkout.');
    for (const app of apps) {
      try {
        if (!isAbsolute(app) || !existsSync(app) || realpathSync(app) !== app || !stat(destination(app, stamp))) {
          console.log('skip unregistered or moved project', app);
          continue;
        }
        install(app, { ...options, mode: '--update' });
      } catch (error) {
        console.error(app, error.message);
        process.exitCode = 1;
      }
    }
    return;
  }
  const app = realpathSync(resolve(options.target));
  if (!stat(app).isDirectory() || /[\r\n]/.test(app)) throw Error('Expected an existing project directory.');
  install(app, options);
  if (options.dry) return;
  if (options.mode === '--uninstall') apps.delete(app);
  else apps.add(app);
  write(registry, { data: Buffer.from([...apps].map(p => p + '\n').join('')) });
}

try { main(parse(process.argv.slice(2))); }
catch (error) { console.error('DevByAlex:', error.message); process.exitCode = 1; }
