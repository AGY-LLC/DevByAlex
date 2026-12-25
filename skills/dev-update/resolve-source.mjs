import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';

const officialOrigin = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)agy-llc\/devbyalex(?:\.git)?\/?$/i;
const installer = 'install.sh';
const manifest = '.claude-plugin/plugin.json';
const copiedPaths = ['skills', 'agents', 'templates', 'knowledge', 'tools/media', ':(exclude)tools/media/node_modules'];

function git(checkout, ...args) {
  return execFileSync('git', ['-c', 'core.fsmonitor=false', '-C', checkout, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
}

function verifiedCheckout(candidate) {
  if (!candidate) return;
  try {
    const root = realpathSync(candidate);
    if (realpathSync(git(root, 'rev-parse', '--show-toplevel')) !== root) return;
    if (!officialOrigin.test(git(root, 'config', '--get', 'remote.origin.url'))) return;
    if (git(root, 'status', '--porcelain=v1', '--untracked-files=no')) { console.error('Tracked changes in checkout.'); return; }
    if (git(root, 'ls-files', '--others', '--', ...copiedPaths)) { console.error('Untracked content in package directories.'); return; }
    for (const file of [installer, 'installer.mjs', manifest]) {
      const path = join(root, file);
      if (!statSync(path).isFile() || realpathSync(path) !== path) return;
      git(root, 'ls-files', '--error-unmatch', '--', file);
    }
    if (JSON.parse(readFileSync(join(root, manifest), 'utf8')).name === 'devbyalex') return root;
  } catch {
    return;
  }
}

function stampedLocalPath(appRoot) {
  try {
    const { source_path: source } = JSON.parse(readFileSync(join(appRoot, '.claude', '.devbyalex.json'), 'utf8'));
    if (typeof source === 'string' && isAbsolute(source) && statSync(source).isDirectory()) return source;
  } catch {
    return undefined;
  }
}

const [appRoot, explicitPath] = process.argv.slice(2);
if (!appRoot || process.argv.length > 4) {
  console.error('Usage: node resolve-source.mjs <app-root> [DevByAlex-checkout]');
  process.exitCode = 1;
} else {
  const checkout = explicitPath === undefined
    ? verifiedCheckout(stampedLocalPath(resolve(appRoot)))
    : isAbsolute(explicitPath) ? verifiedCheckout(explicitPath) : undefined;
  if (checkout) {
    process.stdout.write(checkout + '\n');
  } else {
    console.error('Provide the absolute path to a clean local checkout of AGY-LLC/DevByAlex with its official installer.');
    process.exitCode = 1;
  }
}
