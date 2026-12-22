#!/usr/bin/env bash
set -euo pipefail

source_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
pba_dir="$(cd "${1:?Pass the path to a PipelineByAlex checkout with dependencies installed}" && pwd)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
unset GIT_DIR GIT_INDEX_FILE GIT_WORK_TREE GIT_COMMON_DIR
pba_pin="$(git -C "$pba_dir" rev-parse --verify HEAD)"

mkdir -p "$scratch/devbyalex" "$scratch/app"
cp -R "$source_dir"/{install.sh,installer.mjs,templates,agents,knowledge,skills,.claude-plugin} "$scratch/devbyalex/"
git -C "$scratch/app" init -q
printf 'node_modules/\n' > "$scratch/app/.gitignore"
bash "$scratch/devbyalex/install.sh" "$scratch/app" > /dev/null
bash "$scratch/devbyalex/install.sh" "$scratch/app" --update > /dev/null

cd "$scratch/app"
node - "$pba_dir" .claude/templates/ci-laptop-caller.yml "$pba_pin" <<'NODE'
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parse } = require(path.join(process.argv[2], 'node_modules', 'yaml'));
const pin = process.argv[4];
for (const name of fs.readdirSync('.claude/skills')) {
  const skill = fs.readFileSync(path.join('.claude/skills', name, 'SKILL.md'), 'utf8');
  const header = parse(skill.split(/^---$/m)[1]);
  assert.equal(header.name, name);
  assert.ok(header.description?.length > 0 && header.description.length <= 1024, name);
}
for (const file of fs.readdirSync('.claude/knowledge/practices').filter(name => name.endsWith('.yaml'))) {
  const { practice } = parse(fs.readFileSync(path.join('.claude/knowledge/practices', file), 'utf8'));
  for (const skill of practice?.matched_skills ?? [])
    assert.ok(fs.existsSync(path.join('.claude/skills', skill, 'SKILL.md')), skill);
}
const source = fs.readFileSync(process.argv[3], 'utf8').replaceAll('{{PBA_SHA}}', pin);
const workflow = parse(source);
assert.deepEqual(workflow.on.merge_group, { types: ['checks_requested'] });

const { ci, 'hosted-pr': hosted, hybrid, 'pba-pool': worker } = workflow.jobs;
const normalized = (job) => job.if.replace(/\s+/g, ' ');
const pr = "github.event_name == 'pull_request'";
const enabled = "vars.PBA_LAPTOP_ENABLED == 'true'";
const defaultBranch = "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)";
const headRepo = 'github.event.pull_request.head.repo.full_name';
const author = 'github.event.pull_request.user.login';
assert.equal(ci.if, "github.event_name == 'push' || github.event_name == 'merge_group'");
assert.equal(normalized(hosted), `${pr} && (vars.PBA_LAPTOP_ENABLED != 'true' || ${headRepo} != github.repository || ${author} == 'dependabot[bot]')`);
assert.equal(normalized(hybrid), `${pr} && ${enabled} && ${headRepo} == github.repository && ${author} != 'dependabot[bot]'`);
assert.equal(normalized(worker), "github.event_name == 'workflow_dispatch' && github.actor == 'github-actions[bot]' && "
  + `${enabled} && ${defaultBranch} && inputs.pba_laptop_context != ''`);
assert.equal(hosted.name, 'ci');
assert.equal(hybrid.name, 'ci');
const reusable = 'AGY-LLC/PipelineByAlex/.github/workflows/';
const basic = parse(fs.readFileSync('.claude/templates/ci-caller.yml', 'utf8').replaceAll('{{PBA_SHA}}', pin));
assert.equal(basic.jobs.ci.uses, reusable + 'pipeline.yml@' + pin);
assert.equal(basic.jobs.ci.with.pba_ref, pin);
assert.equal(hybrid.uses, reusable + 'ci-with-runner-fallback.yml@' + pin);
for (const job of [ci, hosted, worker]) assert.equal(job.uses, reusable + 'pipeline.yml@' + pin);
for (const job of [ci, hosted, hybrid, worker]) assert.equal(job.with.pba_ref, pin);
for (const job of [hosted, hybrid, worker]) assert.equal(job.secrets, undefined);
assert.equal(hybrid.with.dispatch_ref, '${{ github.event.repository.default_branch }}');
assert.equal(worker.with.runner_mode, 'pool-only');
NODE
grep -Fxq 'node_modules/' .gitignore
test "$(grep -Fxc '/verification-artifacts/' .gitignore)" -eq 1
git check-ignore -q -- verification-artifacts/revision/trace.zip
sed 's/{{APP_NAME}}/Artifact fixture/; s/{{APP_DOMAIN}}/example.test/g' .claude/templates/pba.yml > pba.yml

for event in push pull_request; do
  GITHUB_OUTPUT="$scratch/$event.plan" "$pba_dir/node_modules/.bin/tsx" "$pba_dir/src/index.ts" \
    plan --config pba.yml --ref refs/heads/staging --event "$event" --base-ref staging
  node - "$scratch/$event.plan" "$scratch/$event" <<'NODE'
const fs = require('node:fs');
const plan = fs.readFileSync(process.argv[2], 'utf8').split('\n');
const readOutput = (name) => JSON.parse(plan.find((line) => line.startsWith(name + '=')).slice(name.length + 1));
const gates = readOutput('gates');
if (!plan.includes('deploy_enabled=false')) process.exit(1);
for (const id of ['verification-artifacts', 'local-env-files']) {
  const gate = gates.find((entry) => entry.id === id);
  if (!gate?.script_b64 || gate.setup !== 'none') throw new Error('Missing dependency-free gate: ' + id);
  fs.writeFileSync(process.argv[3] + '.' + id, Buffer.from(gate.script_b64, 'base64'));
}
const components = readOutput('components');
for (const id of ['marketing', 'web']) {
  const component = components.find((entry) => entry.id === id);
  const script = Buffer.from(component.script_b64, 'base64').toString('utf8');
  for (const command of ['pnpm run typecheck', 'pnpm run lint']) {
    if (!script.split('\n').includes(command)) throw new Error(id + ' is missing ' + command);
  }
}
NODE
done

git -c user.name='Installer fixture' -c user.email=fixture@example.test commit --allow-empty -qm 'Prepare runner fixture'
node - "$pba_dir" "$scratch/laptop-pba.yml" "$pba_pin" "$(git rev-parse HEAD)" <<'NODE'
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const [pbaDir, configFile, pipeline, head] = process.argv.slice(2);
const { parse } = require(path.join(pbaDir, 'node_modules', 'yaml'));
const config = parse(fs.readFileSync('pba.yml', 'utf8'));
config.ci.laptop_pool = { gates: ['verification-artifacts'] };
fs.writeFileSync(configFile, JSON.stringify(config));

const ref = 'refs/pull/42/merge';
const event = 'pull_request';
function planned(mode) {
  const env = { ...process.env, GITHUB_REPOSITORY: 'example/fixture', PBA_RUNNER_MODE: mode, PBA_REF: pipeline };
  delete env.GITHUB_OUTPUT;
  delete env.PBA_DISPATCHED_CONTEXT;
  if (mode === 'pool-only') {
    env.GITHUB_EVENT_NAME = 'workflow_dispatch';
    env.GITHUB_ACTOR = 'github-actions[bot]';
    env.PBA_DISPATCHED_CONTEXT = JSON.stringify({
      sha: head, pba_ref: pipeline, event, ref, base_ref: 'staging', base_sha: '',
    });
  }
  const rows = execFileSync(process.execPath, [
    path.join(pbaDir, 'bin/pba.mjs'), 'plan', '--config', configFile, '--ref', ref,
    '--event', event, '--base-ref', 'staging',
  ], { env, encoding: 'utf8' }).split('\n');
  return Object.fromEntries(['components', 'gates'].map((key) => {
    const value = rows.find((row) => row.startsWith(key + '=')).slice(key.length + 1);
    return [key, JSON.parse(value)];
  }));
}
const full = planned('as-configured');
const hosted = planned('without-pool');
const fallback = planned('pool-on-hosted');
const laptop = planned('pool-only');
const selected = full.gates.find(({ id }) => id === 'verification-artifacts');
assert.ok(selected?.script_b64);
assert.deepEqual(hosted.components, full.components);
assert.deepEqual(hosted.gates, full.gates.filter((gate) => gate !== selected));
assert.deepEqual(fallback, { components: [], gates: [selected] });
assert.deepEqual(laptop.components, []);
assert.equal(laptop.gates.length, 1);
assert.ok(laptop.gates[0].runner.includes('self-hosted'));
assert.ok(laptop.gates[0].runner.includes('pba-ci'));
assert.equal(laptop.gates[0].script_b64, selected.script_b64);
console.log('The installed template preserves the full hosted plan and sends the same selected check to the laptop or fallback.');
NODE

mkdir -p .media/runs docs/visual-qa/revision docs/acceptance-runs/revision verification-artifacts/revision "apps/web root"
printf '# Acceptance scenarios\n' > docs/ACCEPTANCE_TESTS.md
printf 'API_KEY=\n' > .env.example
printf 'PUBLIC_MODE=production\n' > "apps/web root/.env.production"
git add -f -- docs/ACCEPTANCE_TESTS.md .env.example "apps/web root/.env.production"
bash "$scratch/push.verification-artifacts"
bash "$scratch/push.local-env-files"
bash "$scratch/devbyalex/install.sh" "$scratch/app" --uninstall > /dev/null
test ! -e .claude/templates
bash "$scratch/pull_request.verification-artifacts"
bash "$scratch/pull_request.local-env-files"

for file in .media/runs/manifest.json verification-artifacts/revision/trace.zip docs/visual-qa/revision/FINDINGS.md docs/acceptance-runs/revision/result.json; do
  printf 'test evidence\n' > "$file"
  git add -f -- "$file"
  if bash "$scratch/pull_request.verification-artifacts" 2>"$scratch/guard.log"; then
    printf 'Tracked verification or media artifact was accepted: %s\n' "$file" >&2
    exit 1
  fi
  grep -Fxq "$file" "$scratch/guard.log"
  git rm --cached -q -- "$file"
done

for file in .env "apps/web root/.env" "apps/web root/.env.local" "apps/web root/.env.production.local"; do
  printf 'API_KEY=fixture-value-that-must-stay-private\n' > "$file"
  git add -f -- "$file"
  if bash "$scratch/pull_request.local-env-files" >"$scratch/guard.log" 2>&1; then
    printf 'Tracked dotenv file was accepted: %s\n' "$file" >&2
    exit 1
  fi
  grep -Fxq "$file" "$scratch/guard.log"
  if grep -Fq 'fixture-value-that-must-stay-private' "$scratch/guard.log"; then
    printf 'Dotenv content appeared in the check output.\n' >&2
    exit 1
  fi
  git rm --cached -q -- "$file"
done
bash "$scratch/pull_request.local-env-files"

git init -q "$scratch/app-with-ignore-link"
printf 'node_modules/\n' > "$scratch/team-ignore"
ln -s "$scratch/team-ignore" "$scratch/app-with-ignore-link/.gitignore"
bash "$scratch/devbyalex/install.sh" "$scratch/app-with-ignore-link" > /dev/null
bash "$scratch/devbyalex/install.sh" "$scratch/app-with-ignore-link" --update > /dev/null
test -L "$scratch/app-with-ignore-link/.gitignore"
test "$(cat "$scratch/team-ignore")" = 'node_modules/'
test "$(grep -Fxc '/verification-artifacts/' "$scratch/app-with-ignore-link/.git/info/exclude")" -eq 1
git -C "$scratch/app-with-ignore-link" check-ignore -q -- verification-artifacts/revision/trace.zip 2> /dev/null
