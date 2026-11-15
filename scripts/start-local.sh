#!/bin/zsh
set -e

cd "$(dirname "$0")/.."

if (( $# > 1 )) || { (( $# == 1 )) && [[ "$1" != "--stripe" ]]; }; then
  echo "Usage: ./scripts/start-local.sh [--stripe]" >&2
  exit 2
fi

if [ ! -d "node_modules" ]; then
  echo "Installing dependencies..."
  npm install
fi

echo "Applying local D1 migrations..."
CI=true npm run migrate:local

if [[ "${1:-}" == "--stripe" ]]; then
  if [[ ! -x node_modules/.bin/stripe ]]; then
    echo "Stripe CLI is missing. Run npm install first." >&2
    exit 1
  fi

  # Use the same sandbox key for Stripe CLI and Wrangler. Never print the key.
  sandbox_key="${STRIPE_SANDBOX_SECRET_KEY:-}"
  if [[ -z "$sandbox_key" && -f .dev.vars ]]; then
    sandbox_key="$(awk '/^STRIPE_SANDBOX_SECRET_KEY=/ {sub(/^[^=]*=/, ""); print; exit}' .dev.vars)"
    sandbox_key="${sandbox_key#\"}"
    sandbox_key="${sandbox_key%\"}"
    sandbox_key="${sandbox_key#\'}"
    sandbox_key="${sandbox_key%\'}"
  fi
  if [[ "$sandbox_key" != sk_test_* ]]; then
    echo "Add STRIPE_SANDBOX_SECRET_KEY=sk_test_... to the ignored .dev.vars file first." >&2
    exit 1
  fi

  events="checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired"
  forward_to="http://localhost:8788/api/stripe/sandbox-webhook"
  webhook_secret="$(STRIPE_API_KEY="$sandbox_key" node_modules/.bin/stripe listen --events "$events" --forward-to "$forward_to" --print-secret)"
  if [[ "$webhook_secret" != whsec_* ]]; then
    echo "Stripe CLI could not obtain a sandbox webhook signing secret." >&2
    exit 1
  fi
  STRIPE_API_KEY="$sandbox_key" node_modules/.bin/stripe listen --events "$events" --forward-to "$forward_to" >/dev/null 2>&1 &
  stripe_pid=$!
  trap 'kill "$stripe_pid" 2>/dev/null || true' EXIT
  sleep 1
  if ! kill -0 "$stripe_pid" 2>/dev/null; then
    echo "Stripe listener did not start. Check that the sandbox key is valid and Stripe is reachable." >&2
    exit 1
  fi
  echo "Forwarding sandbox Stripe events to $forward_to"
  echo "Starting After Hours Crafts at http://localhost:8788"
  node_modules/.bin/wrangler pages dev . --local --port 8788 --binding "STRIPE_SANDBOX_WEBHOOK_SECRET=$webhook_secret"
else
  echo "Starting After Hours Crafts at http://localhost:8788"
  exec npm run dev
fi
