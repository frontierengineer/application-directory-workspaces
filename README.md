# Directories

A Frontier Workspace Provisioner that lets sessions work in any directory on a
worker. It is one of Frontier's Initial Applications, written
against Frontier's Application Interface (`interfaces/application.d.ts`) like
any other Application.

Its id is `github.com/frontierengineer/application-directory-workspaces`, the repository it
is published from.

## What it does

A person chooses a directory on a worker, and whether sessions share it:

- **One at a time**: one session works in it, and a second is refused until the
  first is released.
- **No limit**: every session works in it at once.

- **Assess** answers 0.5 for every directory, so a provisioner made for what a
  directory holds, such as a git repository, is offered ahead of it.
- **Provision** answers the directory as the workspace's one slot. It makes no
  copy of it, never makes it where it is not there, and never changes what it
  holds.
- **Take** answers the slot, and fails when the directory is gone.
- **Release** keeps the directory exactly as it is. Nothing is copied or reset.
- **Measure** reports the directory's size and the time of its last change. It
  answers within a call's wait: a directory too large to measure in 10 seconds
  is reported with no size.

There is nothing to tear down, so removing a workspace leaves its directory in
place.

## Layout

| Path | What |
| --- | --- |
| `contributions.json` | The Application as data: its provisioner and its slots. |
| `worker.ts` | The worker bundle's registration. |
| `src/provisioner.ts` | The provisioner's hooks. |
| `translations.json` | Every message a person reads, by token. |
| `test/` | Unit tests against real directories in a temporary directory. |

## Developing

The Application is checked the way it ships, against a Frontier checkout:

```sh
npm test            # or: node scripts/check.mjs
```

It type-checks every bundle against the checkout's Application Interface
(`interfaces/application.d.ts`), runs the tests with Node's test runner, and
bundles each entry file the way the Host does. It finds the checkout at
`../../frontier` (a `frontier` beside the directory holding this repository), or
at `FRONTIER_REPO`, and borrows TypeScript, esbuild and Node's types from it,
so that checkout's dependencies must be installed. It needs Node.js 22.6 or
later. No test reaches the network; the tests work on real directories in a temporary directory.

To try it in Frontier itself, put this repository in the `applications`
directory beside a Frontier checkout, as `directory-workspaces`; a Source Build of that
checkout carries every Application there as an Initial Application, so a new
installation starts with it. From the checkout, `bash modcon/scripts/tool.sh ui
--remake --applications <that directory>` makes the Electron app with them and
photographs it.

## License

MIT, as `LICENSE` states.
