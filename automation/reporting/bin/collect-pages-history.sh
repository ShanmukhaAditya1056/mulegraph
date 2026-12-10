#!/usr/bin/env bash
set -euo pipefail

data=qa-results/pages-data
download=qa-results/pages-download
mkdir -p "$data" "$download"
since="$(date -u -d '30 days ago' +%F)"

while read -r workflow suite; do
  rows="$(gh api --paginate --method GET "repos/$GITHUB_REPOSITORY/actions/workflows/$workflow/runs" \
    -f "branch=$DEFAULT_BRANCH" -f status=completed -f "created=>=$since" -f per_page=100 \
    --jq '.workflow_runs[] | select(.event == "push" or .event == "workflow_dispatch") | [.id, .run_attempt, .created_at, .run_number, .head_repository.full_name, .head_branch] | @tsv')"
  while IFS=$'\t' read -r id attempt created number source branch; do
    if [[ -z "$id" || "$source" != "$GITHUB_REPOSITORY" || "$branch" != "$DEFAULT_BRANCH" ]]; then continue; fi
    artifact="qa-public-$suite-$attempt"
    available="$(gh api --method GET "repos/$GITHUB_REPOSITORY/actions/runs/$id/artifacts" -f "name=$artifact" \
      --jq '.artifacts[] | select(.expired == false) | .name')"
    if [[ -z "$available" ]]; then continue; fi
    bundle="$download/$suite/$id-$attempt"
    gh run download "$id" --repo "$GITHUB_REPOSITORY" --name "$artifact" --dir "$bundle"
    node automation/reporting/bin/report.mjs history-upsert --suite "$suite" --data "$data" --bundle "$bundle" \
      --run-id "$id" --run-attempt "$attempt" --run-number "$number" --created-at "$created" \
      --run-url "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$id"
  done <<< "$rows"
done <<'WORKFLOWS'
web-e2e.yml selenium
android-e2e.yml appium
api-baseline.yml performance
security-review.yml security
WORKFLOWS
