import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Failure, ProvisionedSlots, Slot, WorkspaceMeasure, WorkspaceProvisionerImplementation } from '../../application';
import { registration } from '../worker.ts';
import { fakeContext, workspace } from './context.ts';

function setup(): { impl: WorkspaceProvisionerImplementation; base: string; directory: string } {
  const { context, base } = fakeContext();
  const impl = registration.workspaceProvisioner.mount(context) as WorkspaceProvisionerImplementation;
  return { impl, base, directory: join(base, 'notes') };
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

test('provision answers the one directory as the one slot, single or unlimited, making it when it is not there', async () => {
  const { impl, directory } = setup();
  const single = slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: 1, slots: [] }));
  assert.deepEqual(single, [{ slotDirectory: directory, display: [{ label: 'Directory', value: directory }] }]);
  assert.equal(existsSync(directory), true);
  const shared = slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: null, slots: single }));
  assert.deepEqual(shared, single);
});

test('provision makes no copy and no scratch directory, and keeps what the directory already holds', async () => {
  const { impl, base, directory } = setup();
  const before = readdirSync(base).sort();
  slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: 1, slots: [] }));
  writeFileSync(join(directory, 'draft.md'), 'hello');
  slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: 1, slots: [] }));
  assert.deepEqual(readdirSync(directory), ['draft.md']);
  assert.deepEqual(readdirSync(base).sort(), [...before, 'notes'].sort());
});

test('provision refuses a file as the directory, and no directory at all, naming the field', async () => {
  const { impl, base } = setup();
  writeFileSync(join(base, 'file'), 'x');
  const file = failureOf(await impl.provision({ workspace: workspace({ directory: join(base, 'file') }), slotCount: 1, slots: [] }));
  assert.match(file.message, /is a file, not a directory/);
  assert.equal(file.field, 'directory');
  assert.equal(failureOf(await impl.provision({ workspace: workspace({}), slotCount: 1, slots: [] })).field, 'directory');
  const home = slotsOf(await impl.provision({ workspace: workspace({ directory: '~/.frontier-directory-workspaces-test' }), slotCount: null, slots: [] }));
  assert.ok(!home[0]!.slotDirectory.includes('~'));
  rmSync(home[0]!.slotDirectory, { recursive: true, force: true });
});

test('take answers the slot, release keeps the directory exactly as it is, and a gone directory is a failure', async () => {
  const { impl, directory } = setup();
  const [slot] = slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: 1, slots: [] }));
  const taken = slotOf(await impl.take({ workspace: workspace({ directory }), slot: slot!, holder }));
  assert.equal(taken.slotDirectory, directory);
  writeFileSync(join(directory, 'work.txt'), 'kept');
  assert.equal(await impl.release({ workspace: workspace({ directory }), slot: taken, holder }), undefined);
  assert.deepEqual(readdirSync(directory), ['work.txt']);
  rmSync(directory, { recursive: true });
  assert.equal(failureOf(await impl.take({ workspace: workspace({ directory }), slot: slot!, holder })).retriable, false);
});

test('nothing is torn down: the provisioner has no teardown, so removal never deletes the directory', () => {
  const { impl } = setup();
  assert.equal(impl.teardown, undefined);
  assert.deepEqual(Object.keys(impl).sort(), ['measure', 'provision', 'release', 'take']);
});

test('measure reports the directory with its size and last change', async () => {
  const { impl, directory } = setup();
  const [slot] = slotsOf(await impl.provision({ workspace: workspace({ directory }), slotCount: 1, slots: [] }));
  writeFileSync(join(directory, 'data.bin'), Buffer.alloc(10_000));
  const measured = (await impl.measure!({ workspace: workspace({ directory }), slot: slot! })) as WorkspaceMeasure;
  assert.ok((measured.sizeBytes ?? 0) >= 10_000);
  assert.ok((measured.lastUsedAt ?? 0) > Date.now() - 60_000);
  const gone = { slotDirectory: join(directory, 'never'), display: [] };
  assert.deepEqual(await impl.measure!({ workspace: workspace({ directory }), slot: gone }), { sizeBytes: null, lastUsedAt: null });
});
