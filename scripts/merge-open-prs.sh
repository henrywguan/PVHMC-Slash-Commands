#!/usr/bin/env bash
# Squash-merge every open PR onto main (oldest first).
# Usage:
#   ./scripts/merge-open-prs.sh
#   ./scripts/merge-open-prs.sh --dry-run
#
# Intended for: "please merge" / "please squash" from Henry.

set -euo pipefail

DRY_RUN=0
if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

if ! command -v gh >/dev/null 2>&1; then
  echo "error: GitHub CLI (gh) is required" >&2
  exit 1
fi

if ! command -v jq >/dev/null 2>&1; then
  echo "error: jq is required" >&2
  exit 1
fi

REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner)"
DEFAULT_BASE="main"

echo "==> Repo: $REPO"
echo "==> Target base: $DEFAULT_BASE"

mapfile -t PRS < <(
  gh pr list --repo "$REPO" --state open --json number,title,baseRefName,headRefName,isDraft,url \
    --jq "sort_by(.number)[] | select(.isDraft|not) | [.number,.baseRefName,.headRefName,.title,.url] | @tsv"
)

if [[ ${#PRS[@]} -eq 0 ]]; then
  echo "No open (non-draft) pull requests."
  exit 0
fi

echo "==> Found ${#PRS[@]} open PR(s)"
echo

failures=0

for row in "${PRS[@]}"; do
  IFS=$'\t' read -r num base head title url <<<"$row"
  echo "--------"
  echo "PR #$num  $title"
  echo "  $url"
  echo "  $head → $base"

  if [[ "$base" != "$DEFAULT_BASE" ]]; then
    echo "  Retargeting base $base → $DEFAULT_BASE"
    if [[ "$DRY_RUN" -eq 0 ]]; then
      gh pr edit "$num" --repo "$REPO" --base "$DEFAULT_BASE"
    fi
  fi

  echo "  Updating branch onto $DEFAULT_BASE (rebase when possible)"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    # Prefer rebase update; fall back to merge update; ignore if already current.
    gh pr update-branch "$num" --repo "$REPO" --rebase 2>/dev/null \
      || gh pr update-branch "$num" --repo "$REPO" 2>/dev/null \
      || true
  fi

  echo "  Checking mergeability / CI"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    # Brief poll for GitHub to recompute mergeable after retarget/update.
    for _ in 1 2 3 4 5; do
      state="$(gh pr view "$num" --repo "$REPO" --json mergeable,mergeStateStatus,statusCheckRollup \
        --jq '{mergeable,mergeStateStatus,checks:(.statusCheckRollup // [])}')"
      mergeable="$(jq -r .mergeable <<<"$state")"
      merge_state="$(jq -r .mergeStateStatus <<<"$state")"
      pending="$(jq '[.checks[]? | select(.state == "PENDING" or .conclusion == null or .conclusion == "")] | length' <<<"$state")"
      failing="$(jq '[.checks[]? | select(.conclusion == "FAILURE" or .conclusion == "CANCELLED" or .conclusion == "TIMED_OUT")] | length' <<<"$state")"

      if [[ "$failing" != "0" ]]; then
        echo "  ✗ CI failing — skip PR #$num"
        echo "$state" | jq .
        failures=$((failures + 1))
        continue 2
      fi
      if [[ "$pending" == "0" && "$mergeable" == "MERGEABLE" ]]; then
        break
      fi
      if [[ "$merge_state" == "DIRTY" || "$mergeable" == "CONFLICTING" ]]; then
        echo "  ✗ Conflicts with $DEFAULT_BASE — skip PR #$num"
        failures=$((failures + 1))
        continue 2
      fi
      sleep 3
    done
  fi

  echo "  Squash-merging into $DEFAULT_BASE"
  if [[ "$DRY_RUN" -eq 0 ]]; then
    if ! gh pr merge "$num" --repo "$REPO" --squash --delete-branch; then
      echo "  ✗ Merge failed for PR #$num"
      failures=$((failures + 1))
      continue
    fi
    echo "  ✓ Merged #$num"
  else
    echo "  (dry-run) would squash-merge #$num and delete $head"
  fi
  echo
done

echo "==> Done"
if [[ "$failures" -gt 0 ]]; then
  echo "Completed with $failures failure(s)." >&2
  exit 1
fi
