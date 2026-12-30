#!/bin/bash
# Runs on the machine each time it starts (Container-Optimized OS): opens the port, reads the shared secret, and runs the server. When the
# server exits by itself because no show needs it, the machine switches off. Any other end starts it again.
set -u
meta() { curl -sf --retry 5 -H 'Metadata-Flavor: Google' "http://metadata.google.internal/computeMetadata/v1/$1"; }
iptables -w -C INPUT -p tcp --dport 1935 -j ACCEPT 2>/dev/null || iptables -w -A INPUT -p tcp --dport 1935 -j ACCEPT
image="$(meta instance/attributes/feed-image)"; origin="$(meta instance/attributes/app-origin)"; idle="$(meta instance/attributes/idle-minutes)"; project="$(meta project/project-id)"
export HOME=/var/lib/feed-server; mkdir -p "$HOME"
docker-credential-gcr configure-docker --registries="${image%%/*}" >/dev/null 2>&1
while :; do
  token="$(meta instance/service-accounts/default/token | sed -n 's/.*"access_token" *: *"\([^"]*\)".*/\1/p')"
  secret="$(curl -sf -H "Authorization: Bearer $token" "https://secretmanager.googleapis.com/v1/projects/$project/secrets/recorder-secret/versions/latest:access" | tr -d '\n' | sed -n 's/.*"data" *: *"\([^"]*\)".*/\1/p' | base64 -d)"
  if [ -n "$secret" ]; then
    ( umask 077; printf 'RECORDER_SECRET=%s\n' "$secret" > /run/feed-server.env )
    docker rm -f feed-server >/dev/null 2>&1
    docker run --rm --init --name feed-server --network host --memory 1200m --log-opt max-size=20m --env-file /run/feed-server.env -e "APP_ORIGIN=$origin" -e "IDLE_MINUTES=$idle" "$image"
    code=$?; rm -f /run/feed-server.env
    if [ "$code" = 0 ]; then echo "feed-server: nothing to do, switching the machine off"; shutdown -h now; exit 0; fi
    echo "feed-server: ended with $code, starting again"
  else echo "feed-server: the secret couldn't be read, trying again"; fi
  sleep 5
done
