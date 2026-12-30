// "Live Field Reporting: Elections and Public Events", a free course by Emmanuel Adams (docs/FIELD_REPORTING.md; owner, 30 Dec 2026), a draft
// from Admin → Academy like the others (lib/course-seeds-server.ts). Pure data, client-safe.
//
// What it says about the vote was read on 30 December 2026 in: INEC's guidelines for election observation (a 2014 copy, the newest found),
// reports of INEC's 2026 media handbook and its regulations on phones (paragraph 33), the Electoral Act 2026 (sections 99 and 100 read in the
// Act; 124, 126 and 130 from news reports), the Broadcasting Commission's notice of August 2026, and the Committee to Protect Journalists' safety
// notes. Left out until a lawyer has answered: filming discreetly, and showing any polling unit's figures. Nothing here mentions a reward.
//
// The captioned walk-throughs and the places for the teacher's own recordings are in lib/course-media.ts, by these lessons' ids.
import { REPORTING_KEY, REPORTING_SLUG } from "./course-media";
import type { SeedCourse, SeedLesson } from "./course-seeds";

const LESSONS: SeedLesson[] = [
  {
    id: "er-01-safe", moduleId: "ergo", kind: "text", minutes: 9, title: "Stay safe first",
    body: `Welcome. My name is Emmanuel Adams. This course teaches you to report an election, or any public event, with the phone in your pocket. We begin with safety because nothing you film is worth an injury.

**You come before the picture.** You can stop, leave or refuse a place at any time, and nobody should ask you to explain.

## Before you leave home

- **Tell someone** where you'll be, who you're with and when you'll be back.
- **Go with a partner** if you can. One films while the other watches the crowd.
- **Learn the place.** Know two ways out, the nearest hospital, and a spot to meet if you're separated.
- **Dress to move.** Wear shoes you can run in and plain clothes, with no party colours, slogans or uniform.
- **Charge fully** and carry a power bank. Write two phone numbers on paper, in case your phone is lost.
- **Lock your phone with a code**, not your face or fingerprint. Take off anything private you don't need that day.

## When to leave

Leave at once, without asking a producer, if:

1. someone tells you to stop filming, or asks what's on your phone
2. you see weapons or hear shots
3. a crowd forms around you or around an official
4. security officers order you away
5. you feel unsafe, for any reason

If someone threatens you for your phone, **hand it over**.

## In a crowd

- Stay near the edge, never in the middle, and keep a way out in view.
- Look up from the screen every few seconds.
- If people become angry, keep your hands open, speak softly and step back. Don't argue, and don't film the person who is angry with you.
- If there's tear gas, move to fresh air and higher ground. Don't rub your eyes. Rinse your skin with clean, cold water. If you have asthma, stay well away from any place where it may be used.

## Tell the producers how it is

If you're reporting for a show on #NotesApp, the screen asks **How is it where you are?** Answer when you arrive and whenever it changes. Only the producers see it. **I'm in danger** takes you off air and alerts them at once. Get to safety first and explain later.

In an emergency in Nigeria, call **112**.

## Try this today

Choose a busy place you know, such as a market or a motor park. Write down two ways out, the nearest hospital, and the person you'd call first.`,
  },
  {
    id: "er-02-role", moduleId: "ergo", kind: "text", minutes: 6, title: "What a volunteer reporter is, and isn't",
    body: `A volunteer reporter is a member of the public who tells others, truthfully, what they can see. That is useful work. It also has limits, and knowing them protects you.

## What you are

- **A witness.** You say what is in front of you, where, and at what time.
- **Neutral.** You don't help or oppose any party, candidate, artist, team or faith while you report.
- **Accountable.** You give your name to the producers, and you correct your mistakes.

## What you are not

- **You are not an INEC official.** You don't work for INEC, you can't instruct anyone at a polling unit, and you can't settle a dispute there.
- **You are not the one who announces results.** Only INEC does that.
- **You are not security.** You don't chase, search or question anyone.
- **You are not above the rules.** Being an observer or a reporter doesn't protect anyone from the law.

## What this course gives you, and what it doesn't

You'll learn to film, speak and check facts, and you can claim a certificate that says you finished. **It is not INEC accreditation, a press card or an identity card.** It doesn't let you into a polling unit, a collation centre or any other closed place. Don't show it to anyone as if it did.

## Keep your hands clean

Don't accept money, food, transport or gifts from a party, a candidate, an official or anyone whose story you're telling. If an offer is made, say no politely and tell your group or your producer. If something could make people doubt that you're neutral, such as a relative on the ballot or a past party job, say so before the day.

## Try this today

Finish this sentence in your own words: "I'm here to..., and I'm not here to..." Practise saying it aloud, because somebody will ask.`,
  },
  {
    id: "er-03-yes", moduleId: "ergo", kind: "text", minutes: 7, title: "Who has to say yes",
    body: `Before you report from any event, ask one question: **who has to say yes?** The answer changes with the place.

## On election day

- **Observers.** An observer's tag is for observing with the group INEC accredited. INEC's guidelines tell field observers not to make personal comments to the media, so your group must agree in writing before you speak on any show. If it hasn't, don't go on air.
- **Reporters.** INEC accredits media houses and their people. Its handbook says accredited journalists wear their tag where it can be seen and show it when asked.
- **Voters.** You may bring your phone to your polling unit, but never into the voting cubicle. After voting, you may stay peacefully to watch the count.
- **Collation centres.** Entry is limited. Without the right tag, don't try to go in.

Wear your tag in plain view, and say who you are when asked. Never hide a tag, borrow one or give a false name.

## At other public events

- **A street, park or public square:** you can usually film what everyone can see. Respect any lawful instruction to move.
- **A hall, stadium, school, hospital, shop or office:** it belongs to someone. Ask the organiser or the owner first, and get a message you can show at the door.
- **A place of worship:** ask its leaders what you may film and when.
- **A ticketed concert or match:** the ticket may forbid filming. Read it, and ask.
- **Checkpoints, barracks and other security sites:** don't film them.

## People

Ask before you interview someone or show their face close up. Tell them your name, the show, and that it may be live. "No" means no, even if they said yes a minute ago. For a child, you need a parent's or guardian's yes, and it's better to leave the face out.

## A sentence that works

> "Good morning. I'm Bisi, reporting for a show on NotesApp. May I ask you two questions? It may be live, and you can stop at any time."

## Try this today

Pick an event near you this month. List everyone who has to say yes, and how you'd reach each one.`,
  },
  {
    id: "er-04-film", moduleId: "ersee", kind: "text", minutes: 7, title: "What you may film, and what you may not",
    body: `A good picture shows what's happening without harming anyone in it.

## At a polling unit, you can film

- the queue, from far enough that faces aren't the subject
- materials and officials arriving, and the unit opening and closing
- officials sorting and counting in the open, without getting in their way
- the result sheet once it's posted for everyone to see (send it to the producers, and don't read it out on air)

## Never film

- **anyone marking a ballot, or a ballot that shows a choice.** Voting is secret, and the law protects it
- inside the voting cubicle
- **a child's face**, unless a parent or guardian has agreed
- a voter close up, unless they've said yes
- anyone's voter's card, phone number, bank details or home address

Never ask how anyone voted. If someone starts to tell you on air, change the subject.

## Don't touch, and don't block

Never handle ballot papers, ballot boxes or result sheets. Stay out of the way of voters and officials. If an official gives you a lawful instruction, follow it, then tell your producer.

## At any event

- **Accidents and violence:** don't show the dead, the badly injured or people in shock. Help first, or call for help.
- **Victims:** never name or show someone who has been attacked or abused.
- **Music and performances:** a few seconds show the mood. A whole song belongs to the artist.
- **Drones:** in Nigeria, flying one needs clearance and registration. Don't fly one, or ask someone else to, unless the show has the papers.

## If you filmed something by mistake

Stop, don't send it, and tell your producer. If it went out live, say so at once so that they can cut it.

## Try this today

Film ten seconds of a busy street so that nobody could be recognised. Try from behind, from far away, or showing only hands and feet.`,
  },
  {
    id: "er-05-report", moduleId: "ersee", kind: "text", minutes: 8, title: "The 45-second report",
    body: `Most good live reports are short. Forty-five seconds is enough if you know what you'll say before you start.

## Four things, in this order

1. **Where you are.** "I'm in Mushin, in Lagos."
2. **What you see now.** "About sixty people are in the queue, and it's calm."
3. **What has changed.** "Voting began here at ten past nine. Forty minutes ago the queue was twice as long."
4. **How you know.** "I've been here since eight, and I counted the queue myself."

Then stop. Silence is better than filling time.

## Say what you saw. Say who told you the rest.

- **You saw it:** "I can see..."
- **Someone told you:** "A voter here tells me... I haven't seen that myself."
- **An official said it:** "The presiding officer says..."
- **You're not sure:** "I don't know yet. I'm asking."

"I don't know yet" is a complete answer. A guess on air can start a panic.

## Choose plain, careful words

- Say **"about sixty people"**, not "a massive crowd".
- Say **"two men argued loudly"**, not "thugs attacked", unless you saw an attack.
- Say **"the materials arrived at ten"**, not "INEC failed".
- Say the local government on air. Give the exact unit only to the producers, and never say where you're going next.

## When a presenter asks for your opinion

> "I can only tell you what I'm seeing here."

## Try this today

Go outside and record a 45-second report on something ordinary, like a bus stop. Play it back. Did you say where, what, what has changed and how you know? Record it again, shorter.`,
  },
  {
    id: "er-06-results", moduleId: "ersee", kind: "text", minutes: 8, title: "Results, figures and rumours",
    body: `This is where good reporters get into trouble. The rule is simple.

**Only INEC announces results.** You don't, the show doesn't, and neither does a party.

## Never do these on air or online

- add up figures from polling units
- say who is leading, who has won or who will win
- repeat numbers from a party agent, a WhatsApp message or another page
- report an exit poll or a projection

The Broadcasting Commission has told broadcasters and online publishers to carry only results announced by authorised INEC officials. Publishing a result you know is false is a crime.

## If you hear a figure read out at your unit

Send it to the producers with four things: **the unit, the time, who read it out, and a photo of the posted sheet if you have one.** Don't say it on air. The editor decides what happens next.

When INEC has declared a result, say who declared it and where: "INEC's returning officer for the state has declared..."

## When a rumour reaches you

Stop before you share it, and ask:

1. **Who saw it?** If nobody can name a witness, it's a rumour.
2. **When and where?** Old pictures come back at every election. Look for signs, weather and clothes that don't fit.
3. **Who else confirms it?** For violence, vote buying or missing materials, the show needs two separate sources, and an answer from the police or INEC.
4. **Who benefits if it spreads?**

Until those are answered, send it to the producers marked **"not confirmed"** and don't post it yourself.

## Pictures and voices made by computer

A video of a well-known person saying something shocking may be fake. Look for the first place it was posted, and for the same news from a source you trust. If you can't confirm it, leave it.

## Try this today

Find one forwarded message on your phone. Ask it the four questions, and write down what you'd need before you could report it.`,
  },
  {
    id: "er-07-fair", moduleId: "ersee", kind: "text", minutes: 6, title: "Fair to everyone",
    body: `People will trust your reports if everyone in them is treated the same way.

## Parties and candidates

- Give no opinion about a party or a candidate, on air, in the comments or on your own pages while you're reporting.
- Keep party colours, posters, songs and slogans out of your picture and off your clothes. Campaigning near a polling unit is an offence.
- **From 24 hours before polling day until it ends, the Electoral Act bars publishing anything that promotes or opposes a party or a candidate.** That covers jokes, songs and endorsements in your report.
- If you quote one side's complaint, say that it's a complaint, and tell the producer so that the other side can answer.

## Accusing someone

Never name a person as a thief, a thug or a cheat because someone said so. Describe what you saw, and leave the name to the editor, who will ask that person for an answer first.

## Hate and anger

Don't repeat insults about anyone's tribe, faith, disability or gender, even to report them. Say "he insulted another voter", not the words.

## Everyone counts

Look for the people who are easily missed: older people, women with babies, people with disabilities, and people who speak another language. Can they get in? Is anyone helping them? Speak to a person who uses a wheelchair, not to whoever is pushing it.

## Money and adverts

Don't promote a business in a report, and tell your producer if you know the person you're interviewing.

## Try this today

Write two sentences about an argument you saw recently, so that both people would agree it's fair.`,
  },
  {
    id: "er-08-picture", moduleId: "erphone", kind: "text", minutes: 7, title: "Picture, light and sound",
    body: `Viewers forgive a plain picture. They leave when they can't hear, or when it shakes.

## Sound first

- Speak close to the microphone, about a hand's length away, and across it rather than into it.
- Turn your back to the wind. A simple clip-on microphone helps more than a better camera.
- Move away from generators, loudspeakers and hooting. Ten steps can be enough.
- Record ten seconds and listen before you go on air.

## Hold it still

- Wipe the lens with a clean cloth.
- Turn the phone sideways for a show, unless the producer asks for upright.
- Hold it with both hands, elbows against your body, or lean on a wall.
- **Hold each picture for ten seconds** before you move. Then move slowly.
- Walk closer instead of zooming.

## Light

- Keep the sun behind **you**, not behind the person you're filming.
- At noon, look for open shade. At night, stand near a steady light, facing it.

## Three pictures that tell a story

1. **Wide:** the whole place.
2. **Middle:** the people and what they're doing.
3. **Close:** hands, a sign or a shoe in the mud, with no private details.

## The night before

- Charge the phone and the power bank, and pack both cables.
- Free some space, turn off automatic updates, and close apps you don't need.
- Switch on **Do not disturb**, and let calls from your producer through.

## Try this today

Film the same person twice, once with the window behind them and once with it behind you. Look at both.`,
  },
  {
    id: "er-09-line", moduleId: "erphone", kind: "text", minutes: 7, title: "Join the line and go on air on #NotesApp",
    body: `Here's how you reach a show on #NotesApp, from the link to the live.

## Getting in

1. The show's host sends you a **private link**. Open it, and sign in or make a free #NotesApp account.
2. Choose your state, say **where you'll be**, and add your device, with its tag if it has one.
3. Tap **Ask to join**. You get a notification when the host approves you.

Your access is either **Updates only**, which sends words and pictures and never goes on air, or **Reporter**, which can also be called up.

## Going on air

1. When you're in place, open the link again and tap **I'm ready to report**.
2. If the show asks **How is it where you are?**, answer, and change it whenever it changes.
3. Your phone rings when a producer calls you up. Choose **Video and sound**, **Sound only** or **Video only**.
4. You go **backstage** first. The producers see and hear you, and viewers don't. They'll ask where you are, what you can see, and whether anyone near you is at risk.
5. When the label turns to **ON AIR**, everyone sees and hears you. Give your 45-second report, then wait for the presenter.

Treat your microphone as on from the moment you're backstage. Don't say anything there that you wouldn't say on air.

## Sending an update instead

Tap **Send an update** for words or a photo. Give the place, the time and whether you saw it yourself. Only the producers see it, and they decide whether to use it.

## If the badge applies to you

A volunteer whose identity has been checked may wear the **2027 volunteer election reporter** badge beside their name. It means the check passed. It doesn't make anyone an INEC official.

## Never send these

Your NIN, your voter's card, a password, a code from a text message, or a picture of your INEC tag. Nobody from the show will ask you for them in a chat. If someone does, tell the host.

## Try this today

Open #NotesApp on the phone you'll use, and check that it may use your camera and microphone.`,
  },
  {
    id: "er-10-network", moduleId: "erphone", kind: "text", minutes: 5, title: "When the network drops",
    body: `It will drop. Decide now what you'll do, so that you don't stand in the sun pressing the same button.

## Go down this list until something works

1. **Live video**
2. **Sound only**
3. **A recorded clip**, sent when the signal returns
4. **A photo with a few words** on NotesChat
5. **A WhatsApp message** to the desk, if the show gave you a number
6. **An ordinary phone call** to the desk

Don't wait to be told. A short clip with the place and the time is worth more than a long one that never arrives.

## Before you give up on video

- Switch to your second SIM.
- Move a few metres, away from walls and big crowds, but only where it's safe.
- Close every other app, and turn off the hotspot.

## If you're cut off on air

Stay where you are for a minute. A producer will try to call you back. If nobody does, send one line: "Cut off, I'm fine, ready again."

If you're cut off **and** the place is tense, leave first and write later. When a tense place goes quiet, the producers will worry about you.

## Save data and battery

- Send photos, not videos, when nobody has asked for video.
- Keep the screen dim, and plug in the power bank before you reach 30 percent.

## Try this today

Turn off your mobile data for ten minutes. Record a 20-second clip with the place and time spoken in it, then send it to a friend when you're back.`,
  },
  {
    id: "er-11-events", moduleId: "erevery", kind: "text", minutes: 8, title: "Concerts, rallies, sports and worship",
    body: `The same habits work at every public event. What changes is who's in charge and what could go wrong.

## Before any event

- What time does it really start, and who's the one person who can answer questions?
- Where can you stand, and where can't you?
- Where are the exits and the first-aid point?
- What will people at home most want to know?

## Kinds of event

**A concert or festival.** Show the mood, the crowd from behind and the people who make it work. Don't stream whole songs. Stay away from the front barrier, where people get crushed.

**A rally or a protest.** Stay at the edge. Give the number of people only as your own estimate: "I'd say about three hundred." Report what speakers said, not whether they were right. Never carry a placard or join a chant.

**A match.** Check whether filming is allowed. Give the score, the minute and who's playing before you describe anything.

**A religious service.** Ask first, dress as the place asks, keep still and quiet, and don't film people praying close up.

**A town hall or a launch.** Get names and titles spelled correctly by asking each person. Write down the exact words of anything you'll quote.

**An accident, a fire or a flood.** Stay out of the way of rescuers. Don't give the number of dead or injured until an official does, and say who gave it. Never name a victim.

## The questions that work anywhere

- "What brought you here today?"
- "What's different from last time?"
- "What should people at home know?"

Ask one at a time, then listen. Don't nod out loud over the answer.

## Try this today

Choose one event from this list. Write the first two sentences you'd say on air.`,
  },
  {
    id: "er-12-after", moduleId: "erevery", kind: "text", minutes: 5, title: "Afterwards: correct, save, rest",
    body: `Your work isn't finished when the live ends.

## Correct it

Everyone makes mistakes. What people remember is whether you fixed them.

1. Tell the producer at once, even if it's embarrassing.
2. Say what was wrong and what's right: "Earlier I said voting began at eight. It began at ten past nine."
3. Take the wrong clip down. Don't edit it quietly and hope.

If someone says you got them wrong, listen, pass it to the editor, and let them answer.

## Save it

- Keep your original clips until the show says you can delete them. They show what you really saw.
- Name each one with the date, the place and the time.
- Don't post clips the show held back. There was a reason.
- Delete other people's phone numbers and details that you no longer need.

## Get home

- Leave before dark unless your group says it's safe to stay.
- Send your last check-in when you're home: "Home, all fine."
- Don't post where you live, or your route, while people are still talking about the event.

## Rest

Hard things stay with you. If you saw violence or were threatened, tell someone you trust. Poor sleep, going over it again and again, or feeling numb are common for a while. If they don't ease after a few weeks, or you can't cope, see a doctor or a counsellor. Asking for help is part of doing this work well.

## Try this today

Think of the last thing you posted that turned out to be wrong, or late. Write the one sentence you'd use to correct it.

## What you've learned

You can keep yourself safe, say what you saw, leave results to INEC, hold a steady picture and put right a mistake. Next is the final quiz. You need 12 of 15, and you can try again as often as you like.`,
  },
  {
    id: "er-13-quiz", moduleId: "erevery", kind: "quiz", minutes: 10, title: "Final quiz",
    quiz: { passPercent: 80, questions: [
      { id: "erq01", prompt: "A man tells you to stop filming. What comes first?", options: ["Explain your rights to him", "Stop and leave", "Keep filming with the phone lowered", "Ask a producer what to do"], answer: 1, explain: "You come before the picture. Leave first, then tell the producers." },
      { id: "erq02", prompt: "Someone threatens you for your phone. What do you do?", options: ["Run with it", "Go live so that people can see", "Hand it over"], answer: 2, explain: "Nothing on a phone is worth an injury." },
      { id: "erq03", prompt: "What does this course's certificate show?", options: ["That you're accredited by INEC", "That you finished a course", "That you may enter a collation centre"], answer: 1, explain: "It isn't accreditation, a press card or an identity card." },
      { id: "erq04", prompt: "Who announces election results?", options: ["Only INEC", "The first reporter who has the figures", "The party agents, once they agree"], answer: 0, explain: "Only authorised INEC officials announce results." },
      { id: "erq05", prompt: "You're an accredited observer and a show asks you to speak on air. What do you need first?", options: ["A good network", "Your observer group's written yes", "A party agent's permission"], answer: 1, explain: "INEC's guidelines tell field observers not to make personal comments to the media, so the group must agree." },
      { id: "erq06", prompt: "A voter is marking a ballot and the light is perfect. What do you do?", options: ["Film from behind them", "Ask quickly, then film", "Don't film it"], answer: 2, explain: "Voting is secret. Never film a ballot being marked, even if the person agrees." },
      { id: "erq07", prompt: "Someone in the queue says the ballot papers have run out. How do you report it?", options: ["\"Ballot papers have run out here.\"", "\"A voter here tells me ballot papers have run out. I haven't seen that myself.\"", "\"INEC has failed here.\""], answer: 1, explain: "Say who told you, and that you haven't seen it." },
      { id: "erq08", prompt: "You've written down figures from four polling units near you. What do you say on air?", options: ["The total, marked as provisional", "Who is leading, without figures", "Nothing. You send them to the producers"], answer: 2, explain: "Never add up figures or say who is leading." },
      { id: "erq09", prompt: "Which order makes a good 45-second report?", options: ["Your opinion, the crowd, the weather", "Where you are, what you see now, what has changed, how you know", "Your name, your life story, what might happen next"], answer: 1 },
      { id: "erq10", prompt: "A party's supporter offers to pay for your transport on the day. What do you do?", options: ["Accept, but report fairly", "Accept only if every party pays", "Say no, and tell your group or producer"], answer: 2, explain: "Gifts make people doubt that you're neutral." },
      { id: "erq11", prompt: "A presenter asks where you're going next. What do you say?", options: ["The name of the unit", "Nothing on air. The producers have your route", "The street and the time"], answer: 1, explain: "Saying it on air tells everyone where to find you." },
      { id: "erq12", prompt: "The sun is bright. Where should it be when you film someone?", options: ["Behind them", "Behind you", "It doesn't matter"], answer: 1 },
      { id: "erq13", prompt: "Your live video keeps freezing. What do you try next?", options: ["Sound only", "Go home", "Press the button until it works"], answer: 0, explain: "Go down the list: sound, a recorded clip, a photo with words, a message, a phone call." },
      { id: "erq14", prompt: "There's been an accident at a festival. A bystander says five people died. What do you say?", options: ["\"Five people have died.\"", "\"There's been an accident. I don't have a number from officials yet.\"", "\"Many people have died.\""], answer: 1, explain: "Wait for an official's number, and say who gave it." },
      { id: "erq15", prompt: "You said voting began at eight, and it began at ten past nine. What do you do?", options: ["Hope nobody noticed", "Delete the clip quietly", "Tell the producer at once and correct it on air"], answer: 2 },
    ] },
  },
];

export const REPORTING_COURSE: SeedCourse = {
  key: REPORTING_KEY, ownerUsername: "emmanuel", byline: "Emmanuel Adams", slug: REPORTING_SLUG,
  title: "Live Field Reporting: Elections and Public Events",
  summary: `Learn to report an election, a concert, a rally or any public event with your phone: safely, truthfully and fairly.

Twelve short lessons take you from staying safe and asking permission to holding a steady picture, giving a 45-second report and putting a mistake right. Six short videos with words on the screen show you how, and a final quiz checks what you've learned.

The course is free for everyone. A certificate is there when you finish, at #NotesApp's own certificate fee, and free if our team has selected you as a volunteer. It shows that you finished this course. It isn't INEC accreditation or a press card. #NotesApp isn't INEC, and only INEC announces election results.`,
  cover: "/images/academy/covers/live-field-reporting.webp",
  topics: ["news", "politics"], subtopics: [{ parent: "news", label: "Citizen reporting" }],
  level: "beginner", language: "English", format: "self",
  outcomes: [
    "Stay safe, and know when to stop and leave", "Know who has to say yes before you film or speak on air", "Give a clear 45-second live report",
    "Tell what you saw from what you were told", "Handle results, figures and rumours the right way", "Film steady pictures with clear sound on a phone",
    "Join a show on #NotesApp and go on air", "Report concerts, rallies, matches and worship with care",
  ],
  requirements: ["A smartphone with a camera", "A free #NotesApp account, to save your progress and get the certificate"],
  modules: [{ id: "ergo", title: "Before you go" }, { id: "ersee", title: "Reporting what you see" }, { id: "erphone", title: "Your phone and #NotesApp" }, { id: "erevery", title: "Every public event" }],
  lessons: LESSONS,
};
