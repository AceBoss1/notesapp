# Picture size: 720p, the viewer's choice, and 480p for all under strain (v0.352.0)

Owner, 30 Dec 2026: "maybe we select accounts that can have these features and approve them"; "give a choice of view... 480 for slow connections
and 720 for good connections... if our end suffers it pushes everyone to 480"; "volunteer cameras input should be least 720p or 1080p"; "If
volunteer cant hold 720p... it would be allowed in with 480p if they have valuable report, they will be merges sideways or quarter inset with
another report by producer". The 1080p screens are in docs/EVENT_SCREEN.md.

**It starts switched off.** Admin → Picture size, super admins only. Until then every live is as it was: cameras held to Admin → Limits (480p).

## Who has it

`lib/picture-size.ts` is the rules (pure), `lib/picture-size-server.ts` the store: `serverConfig/pictureSize` (switches and the list, read through a
30-second cache), `pictureSizeLog` (every change) and `pictureUse/{uid}` (hours used). No rule in `firestore.rules` opens them.

- An account is approved for **720p online**, **1080p screens**, or both, between two dates and for at most so many hours. Hosts on the election
  list get 720p by themselves while its dates run (a switch).
- The heartbeats of the host and of anyone sending a camera (`keepPicture`) write or remove `room.sharp`, and count the hours while a camera is on.
  When the hours or dates end the live carries on at 480p, and its usual video minutes start from the beginning.

## What a camera sends

One track in up to three sizes (WebRTC simulcast; `sharpEncodings`): `c` 480p at Admin's bitrate, `b` 720p at 2,000 kbps, `a` 1080p at 4,500 kbps.
All three are agreed when the camera goes up; which are sent changes later without it going down (`tuneVideo` in `AudioRoom.tsx`).

- **Every camera**: the host's, a reporter's, a caller's, a phone camera's. A producer, or the person sending, can hold one at 480p
  (`room.sharpSeats[uid] === false`), because it's the sender's data.
- **1080p** only from a camera on air, while an approved screen is watching (`room.wideAt`).
- **A weak network** drops the biggest first; the browser does that. The sender's browser reads what it's really sending and tells the room
  (`room.camSize`), so the producer sees 480p or 720p on each camera. A soft one can go **side by side** or in a **Quarter inset** (a layout,
  `quarter`): 480p already fills those.
- **An app's feed** (Larix, DJI Fly) sends one size. It's set to 720p in an approved live, and everyone who sees it gets that size, whatever they
  chose: there's no smaller one to send them.
- What a phone needs: 480p 1 Mbps up and 0.3 GB an hour; 720p 4 Mbps and 1.2 GB; 1080p 10 Mbps and 3.2 GB (`sendingNeeds`).

## What a viewer gets

The server decides (`viewCap`), whatever the browser asks for: 480p, or 720p of the camera that fills the picture for someone who chose it. Side by
side they get 480p, which fills each half. The choice is kept on the device; with none made, a connection known to be good starts at 720p, and a
slow one, mobile data or one the browser says nothing about at 480p (`startsBig`). A line that can't carry 720p goes back to 480p by itself.
Guests without an account get 480p. The recorder takes 720p, so YouTube and Facebook get it too, at 4,000 kbps instead of 2,500.

The election page has its own choice (Best for my connection, 720p, 480p, Save data, Sound only). Its files cost the same for ten people as for a
hundred thousand, so cost never moves it.

## Strain

`room.saver` puts a live's viewers on 480p. Their browsers ask the relay for the smaller size of the same track, so nothing stops.

| What | When | Until |
|---|---|---|
| Cost | the live's 720p viewers pass Admin's figure in dollars an hour ($5 is about 110 people) | a fifth of those watching have left |
| Producer's switch | Put all viewers on 480p, in the studio | they switch it off |
| Admin's switch | Everyone on 480p now, every live | it's switched off |
| Recorder behind (election page only) | its 720p encoder is two pieces late, or the machine is 10 seconds late | the next recording |

On the election page 720p's own list then points at the 480p pieces (`CrowdPiece.low` in `lib/crowd.ts`), so a player on 720p carries on with no gap.
`services/room-recorder/hls.mjs` makes 720p in an ffmpeg of its own, so it can stop alone. **Deploy the recorder again** for that part.

## Cost

Cloudflare Realtime: $0.05 a GB sent out after 1,000 GB a month free (read 30 Dec 2026). One camera to one viewer for an hour: 1.4 cents at 480p,
4.5 at 720p, 10 at 1080p. What cameras send in is free.

## Not tried

Real phones on real networks, and simulcast against the real Cloudflare: do both in a rehearsal before switching it on for a big live.
Tests: `npm run test:limits`, `npm run test:picture-server`, `npm run test:crowd`, and in a browser `tests/smoke/picture.spec.ts`.
