# ABOUTME: Maps Scaleway credentials and bucket settings to OpenTofu's S3 backend.
# ABOUTME: Runs OpenTofu against the bootstrap or deployment stack.
# shellcheck shell=bash
set -euo pipefail

case "${1:-}" in
  bootstrap) tofu=(tofu -chdir=bootstrap) ;;
  deploy) tofu=(tofu) ;;
  *) printf 'Usage: %s <bootstrap|deploy> <tofu command> [args...]\n' "$0" >&2; exit 2 ;;
esac
stack=$1
shift

export AWS_ACCESS_KEY_ID="${SCW_ACCESS_KEY:?Set SCW_ACCESS_KEY}"
export AWS_SECRET_ACCESS_KEY="${SCW_SECRET_KEY:?Set SCW_SECRET_KEY}"
unset AWS_SESSION_TOKEN

if [[ ${1:-} == init && ( $stack == deploy || -f bootstrap/backend.tf ) ]]; then
  shift
  region=${TF_VAR_region:-fr-par}
  if [[ ! $region =~ ^[a-z]{2}-[a-z]{3}$ ]]; then
    printf 'Invalid Scaleway region: %s\n' "$region" >&2
    exit 2
  fi
  exec "${tofu[@]}" init \
    "-backend-config=bucket=${STATE_BUCKET:?Set STATE_BUCKET}" \
    "-backend-config=region=$region" \
    "-backend-config=endpoints={s3=\"https://s3.$region.scw.cloud\"}" \
    -backend-config=use_path_style=true \
    -backend-config=skip_credentials_validation=true \
    -backend-config=skip_requesting_account_id=true \
    -backend-config=skip_region_validation=true \
    -backend-config=skip_s3_checksum=true \
    "$@"
fi

exec "${tofu[@]}" "$@"
