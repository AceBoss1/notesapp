# Temporary: first that the pages are really hidden, then the phone's and the computer's pictures side by side, then the winner's.
mkdir -p shots
npx -y tsx tests/shots/seed.ts on
timeout 900 node tests/shots/shots.mjs phone main & a=$!; timeout 900 node tests/shots/shots.mjs desktop main & b=$!; wait $a; wait $b
exit 0
