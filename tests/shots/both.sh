# Temporary: the page that says what's coming, on a phone and a computer, and what the server answers while it does.
mkdir -p shots
B=http://127.0.0.1:3000; T() { curl -s --max-time 240 "$@"; }
for p in "" /enter /points /show /rules /about-me /judge; do echo "/valentine$p $(T -o /dev/null -w '%{http_code}' "$B/valentine$p")"; done | tee shots/answers.txt
echo "GET /api/valentine $(T "$B/api/valentine")" | tee -a shots/answers.txt
echo "GET /api/valentine?me=1 signed out $(T "$B/api/valentine?me=1")" | tee -a shots/answers.txt
TOK=$(T -X POST -H 'Content-Type: application/json' "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x" -d '{"email":"ada@demo.notesapp","password":"demo-password-1","returnSecureToken":true}' | node -pe 'JSON.parse(require("fs").readFileSync(0,"utf8")).idToken')
echo "POST enter as a member $(T -w ' %{http_code}' -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' "$B/api/valentine" -d '{"action":"enter","kind":"clockit","ref":"p1","promises":{"own":true,"consent":true,"rules":true}}')" | tee -a shots/answers.txt
echo "GET me as a member $(T -w ' %{http_code}' -H "Authorization: Bearer $TOK" "$B/api/valentine?me=1")" | tee -a shots/answers.txt
echo "sitemap: $(T "$B/sitemap.xml" | grep -o '/valentine[a-z/-]*' | tr '\n' ' ')" | tee -a shots/answers.txt
timeout 500 node tests/shots/shots.mjs phone main & a=$!; timeout 500 node tests/shots/shots.mjs desktop main & b=$!; wait $a; wait $b
exit 0
