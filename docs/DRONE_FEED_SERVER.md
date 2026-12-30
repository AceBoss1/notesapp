# The drone feed server

Owner, 30 Dec 2026: "Build dji". DJI Fly can livestream by itself, but only to an RTMP address, and a website can't answer RTMP. This small
server does, and hands the picture on to a Media Studio Pro live, backstage, without re-encoding it. **It isn't running. Nothing starts it but
you.** Everything else (other drones, any phone's screen) works without it: docs/MEDIA_STUDIO_PRO.md "A drone without a laptop".

## What it costs

Seen on Google's own price pages, 30 Dec 2026. Check them again before a long run.

| | |
| --- | --- |
| The machine (e2-small) while it's on | about 1.8 US cents an hour |
| Its address while it's on | 0.5 US cents an hour |
| What it sends to Cloudflare | the first 200 GiB a month free, then 8.5 US cents a GiB. One drone at 3 megabits a second is about 1.3 GiB an hour, so about 150 drone hours are free |
| While it's off | nothing for the machine; its stored image is a few cents a month |

So three days without a break is about 1.70 US dollars. Cloudflare then bills what viewers receive, as for any camera (1,000 GB a month free,
then 5 cents a GB). DJI Fly's picture isn't re-encoded, so ask pilots for 720p at the lower speed: a 5 megabit picture costs every viewer that much data.

## Set it up, once (about 10 minutes)

It uses the room recorder's setup (docs/OWNER_SETUP.md), so the recorder must have been deployed at least once.

1. Google Cloud console, IAM: give the service account behind `GCP_SA_KEY` one more role, **Compute Admin**.
2. GitHub, Actions, **Drone feed server**, Run workflow, **status**. It should say the server is off.

## On the day

1. Actions, **Drone feed server**, Run workflow: **start**, and how many hours. The first start takes about 5 minutes, later ones about 2.
2. In the studio, **Add feed** now offers **A DJI drone, straight from DJI Fly**. Make the QR code, and scan it with the pilot's phone.
3. The pilot copies the address into DJI Fly: three dots, Transmission, Live Streaming Platforms, RTMP; 720p; Start Livestream.
4. After the show: **stop**. If you forget, it switches itself off an hour after the last picture once no live has a DJI feed, and Google deletes
   it when its hours are over, whatever happens.

Never start or stop it while a drone is on air: each start gives it a new address, and pilots must copy it again.

## Which drones

From guides that quote DJI, because DJI's own support page wouldn't open for us; check it for your model.

- With a phone on an RC-N1, N2 or N3 controller: Mini 2 and later, Air 2S and later, Mavic 3 and 4, Flip, Neo, Avata 2 and more.
- DJI RC 2 and RC Pro: 720p, on Wi-Fi, with a microphone plugged in, and the address typed by hand. The first DJI RC can't livestream.
- iPhone sends 1 or 2 megabits a second, Android 3 or 5.

## How it works

`services/feed-server`, Node 22 and one library (werift).

- `rtmp.mjs`: just enough RTMP to take one H.264 stream. Sound is dropped. H.265 is refused, in words DJI Fly can show.
- `whip.mjs`: the H.264 goes into RTP unchanged (RFC 6184) and out by WHIP to `/api/studio/whip`, with the feed's key. The site checks the key,
  so the server knows nothing about shows. If that connection drops, it's opened again while the drone still sends.
- `server.mjs`: `rtmp://address/live/KEY`. Every 20 seconds it calls `/api/studio/feed-server`, signed with `RECORDER_SECRET`: its address, and
  which keys are sending. The site answers with keys whose show has ended (they're cut) and whether a live still wants the server.
- The site keeps the address in `serverConfig/feedServer` and offers DJI only while the last call is under 90 seconds old. No DNS, no fixed address.
- `startup.sh` runs on the machine; `.github/workflows/feed-server.yml` makes and deletes it.
- Anyone can reach the port, but a stream with no valid key is refused before any picture is read. Six connections an address, twelve feeds.
- RTMP isn't encrypted (DJI Fly offers nothing else), so on a hostile network the picture and its key could be seen. The key only sends backstage.

## Tests

`cd services/feed-server && npm install && npm test`: ffmpeg publishes as DJI Fly would; the test receives the WebRTC side and checks that every
picture is the one that was sent, bit for bit, that ffmpeg decodes it, that an unknown key is refused, that the end of a show cuts the drone, and
that a dropped connection comes back. It needs ffmpeg. The site's side: `npm run test:studio-feeds-server`.

**Not tried:** a real DJI drone, the real Cloudflare, and the workflow itself (running it would have cost money). Rehearse all three together.
