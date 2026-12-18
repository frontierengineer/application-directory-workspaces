# Directories

Retired. This was a Frontier Workspace Provisioner that let sessions work in
any directory on a worker, one session at a time or every session at once. It
was one of Frontier's Initial Applications, published as
`github.com/frontierengineer/application-directory-workspaces`.

Frontier's Projects replaced Workspace Provisioners. A project is one git
repository on one worker, and Frontier itself gives each session a workspace
there: a worktree of its own, the project's own checkout, or another session's
worktree shared. A session with no project works in a folder its conversation
has to itself. To work in a directory, a person adds it as a project, and
Frontier offers to make it a git repository where it is none. Nothing is left
for this Application to do.

The repository holds no `contributions.json`, so a Source Build no longer
carries it as an Initial Application, and no code. With nothing to check,
`scripts/check.mjs` went too. Its history keeps the provisioner as it last was.

## License

MIT, as `LICENSE` states.
