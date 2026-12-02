# Agent instructions — PVHMC Slash Commands

## When Henry says “merge”, “squash”, or “merge squash”

Treat that as an order to **finish every remaining open PR onto `main`**, not to explain options.

### Do this every time

1. `gh pr list --state open` (include base/head/draft/mergeable/CI).
2. Skip drafts unless he names them.
3. For each open PR, **oldest number first**:
   - If `base` ≠ `main`, retarget with `gh pr edit <n> --base main`.
   - Update/rebase onto latest `main` (`gh pr update-branch <n> --rebase`, else without `--rebase`).
   - If CI is failing or the PR conflicts, stop on that PR, report it, continue with the rest when safe.
   - **Squash-merge into `main`** and delete the head branch:
     `gh pr merge <n> --squash --delete-branch`
4. Prefer the repo script (same behavior):

   ```bash
   ./scripts/merge-open-prs.sh
   ```

5. Confirm `main` is up to date and list anything still open.

### If merge is blocked in this environment

Cloud Agent `gh` may be read-only. Then:

1. Push any unfinished work / open PRs as usual.
2. Tell Henry to run **Actions → “Merge open PRs (squash → main)” → Run workflow**,  
   or run `./scripts/merge-open-prs.sh` on his machine.
3. Do **not** leave stacked PRs sitting on feature bases.

### PR hygiene (prevents the old stack pain)

- Branch from **`main`**, open PRs **into `main`** — never stack feature → feature unless he explicitly asks.
- Prefer one PR at a time when changes depend on each other; otherwise independent PRs each based on `main`.
- After he asks to merge, don’t ask whether to squash — **squash is the default**.

## Modern Web Guidance & Chrome extension policy

When using the `chrome-extensions` or `modern-web-guidance` skills in `.cursor/skills/`:

- Target **Chrome 114 or newer only**, with no non-Chrome polyfills.
- **Never create `CHROMEWEBSTORE.md`** — distribution is internal only.
- **Keep the `<all_urls>` host permission** in `extension/manifest.json`.
- **Preserve the intentional no-dismiss behavior** in `extension/content/form-modal.js`: backdrop clicks and `Escape` must not close the ticket form.
- Always set **`DISABLE_TELEMETRY=1`** for any `modern-web-guidance` CLI run.
