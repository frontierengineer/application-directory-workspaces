import { existsSync } from 'node:fs';
import { lstat, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import type {
  DirectoryAssessment,
  Failure,
  ProvisionedSlots,
  ProvisionedWorkspace,
  ProvisionerMeasureInput,
  ProvisionerProvisionInput,
  ProvisionerReleaseInput,
  ProvisionerTakeInput,
  Slot,
  Unavailable,
  WorkspaceMeasure,
  WorkspaceProvisionerContext,
  WorkspaceProvisionerImplementation,
} from '../../application';
import { failure, text } from './text.ts';

type Answer<T> = T | Failure | Unavailable;

// The workspace's directory: empty when it names none, and null on a Frontier
// older than workspaces' directories where its configuration has none either.
// Such a Frontier hands no directory, and keeps it where this Application once
// declared a field for it.
export function directoryOf(workspace: ProvisionedWorkspace): string | null {
  const { directory, configuration } = workspace as { directory?: string; configuration: ProvisionedWorkspace['configuration'] };
  if (directory !== undefined) return directory;
  const kept = configuration['directory'];
  const path = typeof kept === 'string' ? kept.trim() : '';
  if (path === '') return null;
  return resolve(path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : path);
}

// Any directory will do, so one made for a kind of directory, such as a git
// repository, is offered ahead of this.
const confidence = 0.5;

// measure() answers within a call's wait, so a directory too large to
// measure in this long is reported with no size.
const measureTimeoutMilliseconds = 10_000;

function sizeBytes(path: string): Promise<number | null> {
  return new Promise((done) => {
    const child = spawn('du', ['-sk', path], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    const deadline = setTimeout(() => child.kill('SIGKILL'), measureTimeoutMilliseconds);
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')));
    child.on('error', () => {
      clearTimeout(deadline);
      done(null);
    });
    child.on('close', (code) => {
      clearTimeout(deadline);
      const kib = Number(out.split('\t')[0]);
      done(code !== null && out.trim() !== '' && Number.isFinite(kib) ? kib * 1024 : null);
    });
  });
}

async function newestChange(path: string, budget = { entries: 20_000 }): Promise<number | null> {
  let newest: number | null = null;
  const queue = [path];
  while (queue.length > 0 && budget.entries > 0) {
    const directory = queue.shift()!;
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      budget.entries -= 1;
      const full = join(directory, entry.name);
      try {
        const info = await lstat(full);
        newest = Math.max(newest ?? 0, info.mtimeMs);
      } catch {
        continue;
      }
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') queue.push(full);
    }
  }
  if (newest === null) {
    try {
      newest = (await stat(path)).mtimeMs;
    } catch {
      return null;
    }
  }
  return Math.round(newest);
}

export function createDirectoryProvisioner(context: WorkspaceProvisionerContext): WorkspaceProvisionerImplementation {
  const t = (token: string, values: Record<string, string | number> = {}) => text(context, token, values);
  const cache = new Map<string, { at: number; measure: WorkspaceMeasure }>();

  const slotAt = (directory: string): Slot => ({ slotDirectory: directory, display: [{ label: t('display.directory'), value: directory }] });

  async function assess(): Promise<Answer<DirectoryAssessment>> {
    return { confidence, reason: t('assessed.reason') };
  }

  async function provision(input: ProvisionerProvisionInput): Promise<Answer<ProvisionedSlots>> {
    const directory = directoryOf(input.workspace);
    if (directory === null) return failure(t('error.older_frontier'), false);
    if (directory === '') return failure(t('error.no_directory'), false);
    return existsSync(directory) ? { slots: [slotAt(directory)] } : failure(t('error.gone', { directory }), false);
  }

  async function take(input: ProvisionerTakeInput): Promise<Answer<Slot>> {
    const directory = input.slot.slotDirectory;
    if (directory === '' || !existsSync(directory)) return failure(t('error.gone', { directory }), false);
    return slotAt(directory);
  }

  async function release(input: ProvisionerReleaseInput): Promise<Answer<void>> {
    cache.delete(input.slot.slotDirectory);
  }

  async function measure(input: ProvisionerMeasureInput): Promise<Answer<WorkspaceMeasure>> {
    const path = input.slot.slotDirectory;
    const cached = cache.get(path);
    if (cached && Date.now() - cached.at < 60_000) return cached.measure;
    const measured = path !== '' && existsSync(path)
      ? { sizeBytes: await sizeBytes(path), lastUsedAt: await newestChange(path) }
      : { sizeBytes: null, lastUsedAt: null };
    cache.set(path, { at: Date.now(), measure: measured });
    return measured;
  }

  return { assess, provision, take, release, measure };
}
