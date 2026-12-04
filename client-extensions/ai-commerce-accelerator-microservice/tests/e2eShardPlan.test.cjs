const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/**
 * A remote target runs one shard; local runs three.
 *
 * Every shard runs the whole of `run-e2e-ldm.sh`, and under GITHUB_ACTIONS that
 * script names its project `aica-e2e` - the same name for all of them. That was
 * harmless while each shard ran on its own ephemeral runner: three isolated
 * Dockers, three projects that happened to share a name.
 *
 * Threading `--node` through (#1077) made them all target one compute node, so
 * the same three became three concurrent `ldm run aica-e2e` against a single
 * host - all waking it, all provisioning into it, all tearing it down on exit.
 * The first run after that change had all three shards fail inside two minutes,
 * two rejected at SSH authentication and one finding the port closed again.
 *
 * The plan step is executed as the workflow defines it rather than reimplemented
 * here, so this cannot drift from what CI runs. The assertion that matters is
 * the shard count for a remote target: three of anything sharing one node and
 * one project name is the defect, whatever the node is called. See #1079.
 */
const WORKFLOW = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '.github',
  'workflows',
  'e2e-verification.yml'
);

function planFor(requestedNode) {
  // Taken by indentation rather than by a lookahead: a regex ending at "the
  // next key" swallowed the following job header the first time, and a block
  // scalar's extent is defined by indentation anyway.
  const lines = fs.readFileSync(WORKFLOW, 'utf8').split('\n');
  const idAt = lines.findIndex((line) => line.includes('id: plan'));

  if (idAt === -1)
    throw new Error('plan step not found in e2e-verification.yml');

  const runAt = lines.findIndex(
    (line, i) => i > idAt && /run: \|\s*$/.test(line)
  );

  if (runAt === -1) throw new Error('plan step has no run block');

  const indent = lines[runAt].search(/\S/) + 2;
  const body = [];

  for (let i = runAt + 1; i < lines.length; i += 1) {
    const line = lines[i];

    if (line.trim() === '') {
      body.push('');
      continue;
    }
    if (line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }

  const script = body.join('\n');

  const outFile = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'shard-plan-')),
    'out'
  );

  fs.writeFileSync(outFile, '');
  execFileSync('bash', ['-c', script], {
    env: {
      PATH: process.env.PATH,
      GITHUB_OUTPUT: outFile,
      ...(requestedNode === undefined ? {} : { REQUESTED_NODE: requestedNode }),
    },
  });

  const out = fs.readFileSync(outFile, 'utf8');
  const read = (key) => out.match(new RegExp(`^${key}=(.*)$`, 'm'))?.[1];

  return { target: read('target'), matrix: JSON.parse(read('matrix')) };
}

describe('the E2E shard plan (#1077)', () => {
  it('runs a single shard against a remote node', () => {
    const plan = planFor('node-b');

    expect(plan.target).toBe('node-b');
    expect(plan.matrix).toEqual({ shardIndex: [1], shardTotal: [1] });
  });

  it('does so for any remote node, not just the one that broke', () => {
    expect(planFor('node-a').matrix.shardIndex).toHaveLength(1);
  });

  it('keeps three shards for local, where each owns its runner', () => {
    const plan = planFor('local');

    expect(plan.target).toBe('local');
    expect(plan.matrix).toEqual({ shardIndex: [1, 2, 3], shardTotal: [3] });
  });

  it('treats an unset target as local', () => {
    // The resolution chain ends in 'local', but an empty string reaches the
    // step when a dispatch input is present and blank.
    expect(planFor('').target).toBe('local');
    expect(planFor(undefined).target).toBe('local');
  });

  it('never plans more shards than the shard total claims', () => {
    // The pair has to agree: Playwright is told `--shard i/total`, so a total
    // that does not match the number of jobs silently skips or repeats tests.
    for (const node of ['local', 'node-a', 'node-b', '']) {
      const { matrix } = planFor(node);

      expect(matrix.shardTotal).toEqual([matrix.shardIndex.length]);
    }
  });
});

// A dispatch names the nightly's node as `nightly`, not by its name: a name
// typed into an input is shown on the run's page, and the nodes are Peter's
// own (#1383). Empty cannot mean it - GitHub fills an empty input with its
// default. And the two chains that resolve the target must stay one rule:
// #718 was two chains that disagreed.
describe('the target chain (#1383, #718)', () => {
  const {
    withoutHashComments: strip,
  } = require('./fixtures/sourceComments.cjs');
  const chains = () =>
    strip(fs.readFileSync(WORKFLOW, 'utf8')).match(
      /\$\{\{[^}]*github\.event\.inputs\.node_target[^}]*\}\}/g
    ) || [];

  it('is the same expression wherever the target is resolved', () => {
    const found = chains();
    expect(found).toHaveLength(2);
    expect(new Set(found).size).toBe(1);
  });

  it('treats `nightly` as the secret target, never as a node name', () => {
    expect(chains()[0]).toBe(
      "${{ (github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && ((github.event.inputs.node_target != 'nightly' && github.event.inputs.node_target) || vars.LDM_NODE_TARGET || secrets.LDM_NODE_TARGET) || 'local' }}"
    );
  });
});

// A pull request reaches this workflow through e2e-pull-request.yml and has no
// dispatch inputs, so a chain that consults vars and secrets falls through to
// the nightly's node. Only a schedule or a dispatch may name a remote node.
// The shipped expression is evaluated rather than matched, so it is the
// expression's behaviour that is held, not its spelling (#1165).
describe('the target for each event (#1165)', () => {
  const {
    withoutHashComments: strip,
  } = require('./fixtures/sourceComments.cjs');

  function resolveTarget({ eventName, inputs, vars = {}, secrets = {} }) {
    const [chain] =
      strip(fs.readFileSync(WORKFLOW, 'utf8')).match(
        /\$\{\{[^}]*github\.event\.inputs\.node_target[^}]*\}\}/g
      ) || [];
    if (!chain) throw new Error('target chain not found');

    // GitHub's && and || return an operand, as JavaScript's do, and an empty
    // string or a missing property is falsy in both.
    const body = chain.slice(3, -2).replace(/==/g, '===');
    const evaluate = new Function(
      'github',
      'vars',
      'secrets',
      `return ${body};`
    );

    return evaluate(
      // A missing property is null in an expression, never an error.
      { event_name: eventName, event: { inputs: inputs || {} } },
      vars,
      secrets
    );
  }

  const nightlyNode = {
    vars: { LDM_NODE_TARGET: 'node-a' },
    secrets: { LDM_NODE_TARGET: 'node-b' },
  };

  it('is local for a pull request, whatever names a node', () => {
    expect(resolveTarget({ eventName: 'pull_request', ...nightlyNode })).toBe(
      'local'
    );
  });

  it('is local for any event outside the allowlist', () => {
    expect(resolveTarget({ eventName: 'push', ...nightlyNode })).toBe('local');
  });

  it('is the nightly node for the schedule', () => {
    expect(
      resolveTarget({
        eventName: 'schedule',
        secrets: { LDM_NODE_TARGET: 'node-b' },
      })
    ).toBe('node-b');
  });

  it('is the nightly node for a dispatch asking for `nightly`', () => {
    expect(
      resolveTarget({
        eventName: 'workflow_dispatch',
        inputs: { node_target: 'nightly' },
        secrets: { LDM_NODE_TARGET: 'node-b' },
      })
    ).toBe('node-b');
  });

  it('is what a dispatch names', () => {
    expect(
      resolveTarget({
        eventName: 'workflow_dispatch',
        inputs: { node_target: 'local' },
        ...nightlyNode,
      })
    ).toBe('local');
  });

  it('is local for a schedule with no node configured', () => {
    expect(resolveTarget({ eventName: 'schedule' })).toBe('local');
  });
});
