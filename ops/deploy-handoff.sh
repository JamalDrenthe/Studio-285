#!/usr/bin/env bash
# Cloud Shell, in the existing project. No billing changes or downloaded signing keys.
set -euo pipefail
cd "$(dirname "$0")"
project=jd-studio-285
service=studio-handoff
principal="$service@$project.iam.gserviceaccount.com"
role=studioHandoffSignJwt
gc() { gcloud --project="$project" "$@"; }
[[ "$(gc projects describe "$project" --format='value(projectNumber)')" == 52725920094 ]]
if [[ "$(gc billing projects describe "$project" --format='value(billingEnabled)')" != True ]]; then
  echo 'Cloud Run needs active billing. No billing changes made.' >&2
  exit 1
fi
gc services enable iamcredentials.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
if ! gc iam service-accounts describe "$principal" >/dev/null; then
  gc iam service-accounts create "$service" --display-name='Studio 285 handoff only'
fi
if ! gc iam roles describe "$role" >/dev/null; then
  gc iam roles create "$role" --title='Studio 285 short JWT signer' --permissions=iam.serviceAccounts.signJwt --stage=GA
fi
[[ "$(gc iam roles describe "$role" --format='value(includedPermissions)')" == iam.serviceAccounts.signJwt ]]
gc iam service-accounts add-iam-policy-binding "$principal" --member="serviceAccount:$principal" --role="projects/$project/roles/$role" --condition=None
gc run deploy "$service" --source=handoff --region=europe-west1 --service-account="$principal" \
  --allow-unauthenticated --min-instances=0 --max-instances=2 --memory=256Mi --timeout=30s
# Only the application verifies caller ID tokens. Anonymous signing must fail.
[[ "$(curl -sS -X POST -o /dev/null -w '%{http_code}' https://studio-handoff-52725920094.europe-west1.run.app/sign)" == 401 ]]
