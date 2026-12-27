# Temporary: first that the pages are really hidden, then the phone's and the computer's pictures side by side, then the winner's.
mkdir -p shots
code() { curl -s -o /dev/null -w "%{http_code}" --max-time 240 "http://127.0.0.1:3000$1"; }
for p in /valentine /valentine/enter /valentine/points /valentine/show /valentine/rules /valentine/about-me /valentine/judge; do echo "hidden $p $(code $p)"; done | tee shots/hidden.txt
curl -s http://127.0.0.1:3000/ | grep -ci "love did what" | sed 's/^/home mentions while hidden: /' | tee -a shots/hidden.txt; curl -s http://127.0.0.1:3000/sitemap.xml | grep -c "/valentine" | sed 's/^/sitemap mentions while hidden: /' | tee -a shots/hidden.txt
npx -y tsx tests/shots/seed.ts on; sleep 32
for p in /valentine /valentine/show; do echo "shown $p $(code $p)"; done | tee -a shots/hidden.txt
timeout 900 node tests/shots/shots.mjs phone main & a=$!; timeout 900 node tests/shots/shots.mjs desktop main & b=$!; wait $a; wait $b
npx -y tsx tests/shots/seed.ts champion; sleep 32
timeout 200 node tests/shots/shots.mjs phone after; timeout 200 node tests/shots/shots.mjs desktop after
exit 0
