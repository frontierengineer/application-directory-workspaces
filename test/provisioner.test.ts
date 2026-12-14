import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { Failure, ProvisionedSlots, ProvisionedWorkspace, Slot, WorkspaceMeasure, WorkspaceProvisionerImplementation } from '../../application';
import { registration } from '../worker.ts';
import { directoryOf } from '../src/provisioner.ts';
import { fakeContext, workspace } from './context.ts';

function setup(): { impl: WorkspaceProvisionerImplementation; base: string; directory: string } {
  const { context, base } = fakeContext();
  const impl = registration.workspaceProvisioner.mount(context) as WorkspaceProvisionerImplementation;
  const directory = join(base, 'notes');
  mkdirSync(directory);
  return { impl, base, directory };
}

function slotsOf(answer: unknown): Slot[] {
  assert.ok(answer && typeof answer === 'object' && 'slots' in answer, `expected slots, got ${JSON.stringify(answer)}`);
  return (answer as ProvisionedSlots).slots;
}

function slotOf(answer: unknown): Slot {
  assert.ok(answer && typeof answer === 'object' && 'slotDirectory' in answer, `expected a slot, got ${JSON.stringify(answer)}`);
  return answer as Slot;
}

function failureOf(answer: unknown): Failure {
  assert.ok(answer && typeof answer === 'object' && 'ok' in answer && answer.ok === false, `expected a failure, got ${JSON.stringify(answer)}`);
  return answer as Failure;
}

const holder = { sessionId: 'session-1', name: 'fix-login' };

test('it suits any directory, less than one made for what the directory holds', async () => {
  const { impl, directory } = setup();
  assert.deepEqual(await impl.assess({ directory }), { confidence: 0.5, reason: 'Works in the directory itself' });
});

test('provision answers the directory itself as the one slot, single or unlimited, with nothing made in it or beside it', async () => {
  const { impl, base, directory } = setup();
  writeFileSync(join(directory, 'draft.md'), 'hello');
  const before = readdirSync(base).sort();
  const single = slotsOf(await impl.provision({ workspace: workspace(directory), slotCount: 1, slots: [] }));
  assert.deepEqual(single, [{ slotDirectory: directory, display: [{ label: 'Directory', value: directory }] }]);
  const shared = slotsOf(await impl.provision({ workspace: workspace(directory), slotCount: null, slots: single }));
  assert.deepEqual(shared, single);
  assert.deepEqual(readdirSync(directory), ['draft.md']);
  assert.deepEqual(readdirSync(base).sort(), before);
});

test('a directory that is not there is refused and never made, and so is a workspace that names none', async () => {
  const { impl, base } = setup();
  const misspelt = join(base, 'nots');
  assert.equal(failureOf(await impl.provision({ workspace: workspace(misspelt), slotCount: 1, slots: [] })).message, `The directory ${misspelt} is not on this worker. Put it back, or remove this workspace and set it up again.`);
  assert.equal(existsSync(misspelt), false);
  assert.match(failureOf(await impl.provision({ workspace: workspace(''), slotCount: 1, slots: [] })).message, /^This workspace has no directory/);
});

test('on a Frontier older than directories the one its configuration holds is worked in, and a new workspace is told to update Frontier', async () => {
  const { impl, directory } = setup();
  const older = (configuration: Record<string, string>) => ({ id: 'workspace-1', configuration }) as unknown as ProvisionedWorkspace;
  assert.equal(slotsOf(await impl.provision({ workspace: older({ directory: ` ${directory} ` }), slotCount: 1, slots: [] }))[0]?.slotDirectory, directory);
  assert.equal(directoryOf(older({ directory: '~/notes' })), join(homedir(), 'notes'));
  assert.match(failureOf(await impl.provision({ workspace: older({}), slotCount: 1, slots: [] })).message, /^This Frontier is older than this Application/);
});

test('take answers the slot, release keeps the directory exactly as it is, and a gone directory is a failure', async () => {
  const { impl, directory } = setup();
  const [slot] = slotsOf(await impl.provision({ workspace: workspace(directory), slotCount: 1, slots: [] }));
  const taken = slotOf(await impl.take({ workspace: workspace(directory), slot: slot!, holder }));
  assert.equal(taken.slotDirectory, directory);
  writeFileSync(join(directory, 'work.txt'), 'kept');
  assert.equal(await impl.release({ workspace: workspace(directory), slot: taken, holder }), undefined);
  assert.deepEqual(readdirSync(directory), ['work.txt']);
  rmSync(directory, { recursive: true });
  assert.equal(failureOf(await impl.take({ workspace: workspace(directory), slot: slot!, holder })).retriable, false);
});

test('nothing is torn down: the provisioner has no teardown, so removal never deletes the directory', () => {
  const { impl } = setup();
  assert.equal(impl.teardown, undefined);
  assert.deepEqual(Object.keys(impl).sort(), ['assess', 'measure', 'provision', 'release', 'take']);
});

test('measure reports the directory with its size and last change', async () => {
  const { impl, directory } = setup();
  const [slot] = slotsOf(await impl.provision({ workspace: workspace(directory), slotCount: 1, slots: [] }));
  writeFileSync(join(directory, 'data.bin'), Buffer.alloc(10_000));
  const measured = (await impl.measure!({ workspace: workspace(directory), slot: slot! })) as WorkspaceMeasure;
  assert.ok((measured.sizeBytes ?? 0) >= 10_000);
  assert.ok((measured.lastUsedAt ?? 0) > Date.now() - 60_000);
  const gone = { slotDirectory: join(directory, 'never'), display: [] };
  assert.deepEqual(await impl.measure!({ workspace: workspace(directory), slot: gone }), { sizeBytes: null, lastUsedAt: null });
});
