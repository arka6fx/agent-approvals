# Changelog

## Unreleased

### Added

- Known recipients: `gate.turn(owner, { known })` marks on the card, as `unknownTargets`, whoever `targets()` says it reaches who isn't on your list. It never approves or blocks anything.
- **SQL store:** before passing `known`, run `PENDING_ACTIONS_KNOWN_SQL` on an existing table (it only adds a column). Without `known`, nothing needs changing. A custom store has to keep `unknownTargets`.

## 0.2.0

### Upgrading from 0.1.0

- **SQL store:** run `PENDING_ACTIONS_UPGRADE_SQL` on your table before deploying. It only adds two columns. Without them, making a card throws before anything runs.

  ```sql
  ALTER TABLE pending_actions ADD COLUMN ran_at INTEGER;
  ALTER TABLE pending_actions ADD COLUMN via TEXT;
  ```

- Cards still waiting from 0.1.0 report `changed` when approved, and need to be asked again.
- A reversible write that fails now returns `failed`, not `refused`.
- A write with an `undo` asks first if its tool's `targets()` says it reaches someone.
- Arguments reach your tools in their JSON form, also when a write runs at once (a `Date` arrives as a string).
- A custom store: `finish` gets an optional `ranAt`, `claim` an optional `via`, and `waiting()` is new and optional. A custom `D1Like` adapter needs `all()`.

### Added

- Approval levels and standing rules: `gate.turn(owner, { level, rules })`, and `targets()` on tools. Rules don't apply after outside content unless a rule naming recipients sets `afterOutside: true`.
- Asking again for a card that's already waiting returns it instead of making a second one.
- `gate.waiting(owner)` lists the cards waiting for a yes.
- `mayHaveRun` on a run that timed out, and an `onStoreError` hook.

### Fixed

- Installing from GitHub failed in Node, which won't load TypeScript from `node_modules`. The package now ships built JavaScript.
- An action that ran could be recorded and reported as `failed` when its result couldn't be saved.
- The yes was bound to the arguments only. It now covers the tool, risk, title and detail too.
- Canonical JSON dropped a `__proto__` argument and turned a `URL` into `{}`.
- Bidi overrides and zero-width spaces could reorder or hide text on a card.
- The undo window started when the card was made instead of when the action ran.
- Disguised `<untrusted>` markers (invisible characters, HTML entities, look-alike letters) passed through.
- Saying no to an expired card reported `already_decided`.

## 0.1.0

First release.
