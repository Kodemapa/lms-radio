#!/usr/bin/env bash
# Kept so servers whose authorized_keys still point here keep deploying.
# The real script is scripts/deploy.sh (web app, API and database migrations).
exec "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/deploy.sh" "$@"
