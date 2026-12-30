import { ELECTION_PATH } from "./election-page";
import { CHANNEL_NAME, CROWD_CHANNELS, CROWD_QUIET_MS, type CrowdLinks } from "./crowd";

// The backup page (owner, 30 Dec 2026: visitors who come when we're overloaded "get options of pages we are streaming same content live at
// on other platforms"). One HTML file with nothing to load but itself, kept in the public bucket beside the video, so it opens when the app
// is slow or down. It reads the live's now.json from the same place, plays the video where the browser can by itself (iPhones, Android,
// Safari, newer Chrome), and always shows the buttons to the other channels, even with scripts off: they're written into the file.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function standbyHtml({ site, tag, links }: { site: string; tag: string; links: CrowdLinks }): string {
  const buttons = CROWD_CHANNELS.map((k) => `<a class="b" data-k="${k}" href="${esc(links[k] ?? "#")}"${links[k] ? "" : " hidden"}>Watch on ${CHANNEL_NAME[k]}<span aria-hidden="true">&rsaquo;</span></a>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Watch live on #NotesApp</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#1A1210 radial-gradient(120% 22rem at 50% 0,#5c0820,transparent);color:#fff;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:40rem;margin:0 auto;padding:1.75rem 1.25rem 3rem}.e{margin:0;font-size:.75rem;letter-spacing:.16em;color:#cdb9bd}.g{margin:0 0 1rem;color:#ffb9c8;font-weight:600}h1{margin:.25rem 0 .35rem;font:400 1.75rem/1.2 Georgia,serif}
video{display:block;width:100%;aspect-ratio:16/9;background:#000;border-radius:1rem}p{color:#dccfd2}.b{display:flex;justify-content:space-between;align-items:center;margin-top:.75rem;padding:1rem 1.15rem;border-radius:1rem;background:#ffffff1f;color:#fff;text-decoration:none;font-weight:600}
.b:focus-visible,.m:focus-visible{outline:3px solid #ffd7df;outline-offset:2px}.m{display:block;margin-top:1.5rem;padding:.9rem;border-radius:99px;background:#fff;color:#1A1210;text-align:center;text-decoration:none;font-weight:700}[hidden]{display:none!important}
</style></head><body><main>
<p class="e">#NOTESAPP LIVE</p><h1 id="t">Watch the live</h1>
<p class="g">${esc(tag)}</p>
<video id="v" controls playsinline hidden></video>
<p id="s" role="status">The same live is on our other channels.</p>
<nav aria-label="Where else to watch">${buttons}</nav>
<a class="m" id="a" href="${esc(site + ELECTION_PATH)}">Try NotesApp again</a>
</main><script>
(function(){
var q=new URLSearchParams(location.search).get("live"),id=/^[A-Za-z0-9_-]{1,80}$/.test(q||"")?q:"",$=function(i){return document.getElementById(i)},v=$("v"),on="";
function hide(){v.hidden=true;on="";try{v.pause()}catch(e){}v.removeAttribute("src")}
function show(n){
$("t").textContent=n.title||"Watch the live";
$("a").href=${JSON.stringify(site).replace(/</g, "\\u003c")}+${JSON.stringify(ELECTION_PATH)};
document.querySelectorAll("[data-k]").forEach(function(b){var u=(n.links||{})[b.dataset.k];if(/^https:\\/\\//.test(u||"")){b.href=u;b.hidden=false}else b.hidden=true});
var quiet=Date.now()-Date.parse(n.at)>${CROWD_QUIET_MS};
if(n.status==="ended"){hide();$("s").textContent="This live has ended.";return}
if(quiet){hide();$("s").textContent="Our own picture has stopped for now. The same live is on our other channels.";return}
if(v.canPlayType("application/vnd.apple.mpegurl")){if(on!==n.id){on=n.id;v.hidden=false;v.src=encodeURIComponent(n.id)+"/master.m3u8"}$("s").textContent="Also live on our other channels."}
else $("s").textContent="The same live is on our other channels."}
function load(){fetch(id?id+"/now.json":"latest.json",{cache:"no-cache"}).then(function(r){if(!r.ok)throw 0;return r.json()}).then(show).catch(function(){}).then(function(){setTimeout(load,15000+Math.random()*10000)})}
v.addEventListener("error",hide);load();
})();
</script></body></html>
`;
}
