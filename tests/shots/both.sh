# Temporary: the live battle as a viewer sees it, on four phone sizes and a computer, with a check that nothing sits on anything else.
mkdir -p shots
npx -y tsx tests/shots/seed.ts on
timeout 600 node tests/shots/shots.mjs phone main
exit 0
