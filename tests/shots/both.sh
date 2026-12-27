# Temporary: the phone's and the computer's pictures side by side, each with its own accounts.
timeout 780 node tests/shots/shots.mjs phone & a=$!
timeout 780 node tests/shots/shots.mjs desktop & b=$!
wait $a; x=$?; wait $b; y=$?
exit $((x || y))
