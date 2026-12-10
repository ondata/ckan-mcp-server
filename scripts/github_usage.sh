#!/usr/bin/env bash
# Report who uses or copies ckan-mcp-server on GitHub in the last N days (default 7).
# Usage: scripts/github_usage.sh [days]
# Output: Markdown on stdout. Needs `gh` (authenticated) and `jq`.
#
# Three sources:
# - code search for strings only this project has: the npm package, the MCP Registry name,
#   the Worker URL, the HTTP User-Agent and a distinctive function name. A copy of the
#   source keeps the last two; a client config keeps the first three. Code search has no
#   date filter, so each hit is kept only if its file changed in the window.
# - issues and PRs created in the window that mention the project (bots excluded);
# - forks created in the window, with the commits they have of their own.
#
# Limits: code search sees only default branches of public repositories and skips forks;
# private use stays invisible. Vulnerability databases mention the package for its
# advisories: hits whose repository or path looks like one are counted, not listed.
# A failed request, or a search that reaches GitHub's 1,000-result cap, is listed under
# "Incomplete" at the end of the report, and the script exits 1.

set -euo pipefail

DAYS="${1:-7}"
REPO="ondata/ckan-mcp-server"
SINCE=$(date -u -d "${DAYS} days ago" +%Y-%m-%d)
NOISE='cve|vuln|advisor|ghsa|nvd|osv|exploit|kev'
# GitHub search returns at most 1,000 results per query.
LIMIT=1000
ERR=$(mktemp)
trap 'rm -f "$ERR"' EXIT

CODE_QUERIES=(
  '"@aborruso/ckan-mcp-server"'
  '"io.github.aborruso/ckan-mcp-server"'
  '"ckan-mcp-server.andy-pr.workers.dev"'
  '"CKAN-MCP-Server/1.0"'
  'escapeForTextWrapping'
)

# A failed or capped request must not read as "no activity": every one is listed at
# the end of the report, and the script exits 1.
problems=()

echo "# ckan-mcp-server on GitHub, ${SINCE} to $(date -u +%Y-%m-%d)"
echo

echo "## Code that changed in the window"
echo
declare -A seen=()
noise=0
found=0
for q in "${CODE_QUERIES[@]}"; do
  # Code search allows about 10 requests a minute.
  sleep 7
  if ! hits=$(gh search code "$q" --limit "$LIMIT" --json repository,path \
                -q '.[]|"\(.repository.nameWithOwner)\t\(.path)"' 2>"$ERR"); then
    problems+=("code search ${q} failed: $(head -c 200 "$ERR")")
    continue
  fi
  [[ $(grep -c . <<<"$hits") -ge $LIMIT ]] && problems+=("code search ${q} reached ${LIMIT} results: more may exist")
  while IFS=$'\t' read -r repo path; do
    [[ -z "$repo" || "$repo" == "$REPO" ]] && continue
    key="${repo}:${path}"
    [[ -n "${seen[$key]:-}" ]] && continue
    seen[$key]=1
    if grep -qiE "$NOISE" <<<"$key"; then
      noise=$((noise + 1))
      continue
    fi
    if ! changed=$(gh api "repos/${repo}/commits?path=$(jq -rn --arg p "$path" '$p|@uri')&per_page=1" \
                     -q '.[0].commit.committer.date // empty' 2>"$ERR"); then
      problems+=("history of ${key} not read: $(head -c 200 "$ERR")")
      continue
    fi
    [[ -z "$changed" || "${changed:0:10}" < "$SINCE" ]] && continue
    found=$((found + 1))
    echo "- ${changed:0:10} [${repo}](https://github.com/${repo}) \`${path}\` (match: ${q})"
  done <<<"$hits"
done
[[ $found -eq 0 ]] && echo "- none"
echo
echo "Skipped as vulnerability-database noise: ${noise} files."
echo

echo "## Issues and PRs created in the window"
echo
issues=""
for q in '"ckan-mcp-server"' '"@aborruso/ckan-mcp-server"'; do
  if ! out=$(gh search issues "$q" --include-prs --created ">=${SINCE}" --limit "$LIMIT" \
               --json repository,number,title,author,createdAt,isPullRequest,url \
               -q ".[]|\"\(.repository.nameWithOwner)\t\(.author.login)\t- \(.createdAt[0:10]) [\(.repository.nameWithOwner)#\(.number)](\(.url)) \(if .isPullRequest then \"PR\" else \"issue\" end) by @\(.author.login): \(.title)\"" 2>"$ERR"); then
    problems+=("issue search ${q} failed: $(head -c 200 "$ERR")")
    continue
  fi
  [[ $(grep -c . <<<"$out") -ge $LIMIT ]] && problems+=("issue search ${q} reached ${LIMIT} results: more may exist")
  # The count above includes this repository and bots; only the list drops them.
  issues+=$(awk -F'\t' -v r="$REPO" '$1 != r && $2 !~ /\[bot\]$/ {print $3}' <<<"$out")$'\n'
done
issues=$(sort -u <<<"$issues" | grep . || true)
echo "${issues:-- none}"
echo

echo "## Forks created in the window"
echo
if ! forks=$(gh api --paginate "repos/${REPO}/forks?sort=newest&per_page=100" \
               -q ".[]|select(.created_at[0:10] >= \"${SINCE}\")|\"\(.full_name)\t\(.default_branch)\t\(.created_at[0:10])\"" 2>"$ERR"); then
  problems+=("fork list failed: $(head -c 200 "$ERR")")
  forks=""
fi
if [[ -z "$forks" ]]; then
  echo "- none"
else
  while IFS=$'\t' read -r fork branch created; do
    owner="${fork%%/*}"
    ahead=$(gh api "repos/${REPO}/compare/main...${owner}:${fork#*/}:${branch}" -q '.ahead_by' 2>"$ERR") \
      || { problems+=("compare with ${fork} failed: $(head -c 200 "$ERR")"); ahead="?"; }
    echo "- ${created} [${fork}](https://github.com/${fork}), own commits on ${branch}: ${ahead}"
  done <<<"$forks"
fi

if [[ ${#problems[@]} -gt 0 ]]; then
  echo
  echo "## Incomplete"
  echo
  echo "The sections above may miss results:"
  echo
  for p in "${problems[@]}"; do echo "- ${p//$'\n'/ }"; done
  exit 1
fi
