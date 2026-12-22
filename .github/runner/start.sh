#!/bin/bash
# Se registra la primera vez (con RUNNER_TOKEN, un token de registro que dura una hora) y después
# solo arranca: la configuración queda en el volumen /home/runner/state.
set -euo pipefail
STATE=/home/runner/state
mkdir -p "$STATE"
for file in .runner .credentials .credentials_rsaparams; do
  [ -f "$STATE/$file" ] && ln -sf "$STATE/$file" "/home/runner/$file"
done
if [ ! -f "$STATE/.runner" ]; then
  : "${RUNNER_TOKEN:?Falta RUNNER_TOKEN para registrarlo la primera vez}"
  ./config.sh --unattended --replace \
    --url "https://github.com/${RUNNER_REPO:-DiegoKarlen/micros_backend}" \
    --token "$RUNNER_TOKEN" \
    --name "${RUNNER_NAME:-micros-local}" \
    --labels micros-local \
    --work _work
  for file in .runner .credentials .credentials_rsaparams; do
    mv "/home/runner/$file" "$STATE/$file" && ln -sf "$STATE/$file" "/home/runner/$file"
  done
fi
exec ./run.sh
