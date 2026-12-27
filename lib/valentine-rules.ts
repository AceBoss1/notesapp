import { KITS, PRIZES, dayOf, naira, timeOf, weekdayOf, type ValentineSettings } from "./valentine";

// The Valentine challenge's rules, for /valentine/rules. A DRAFT: a lawyer checks them before the pages are switched on (docs/VALENTINE.md).
// The dates and numbers come from the settings, so the page never says something the counting doesn't do.
export type RuleGroup = { title: string; rules: string[] };
export function valentineRules(s: ValentineSettings): RuleGroup[] {
  const p = PRIZES;
  return [
    { title: "Who can enter", rules: [
      "The challenge is run by NotesApp Technologies Ltd. It is open to #NotesApp members aged 18 or over who live in Nigeria.",
      "NotesApp staff, contractors, the judges and the people who live with any of them can't win.",
      "Entry is free. Buying a plan, credit, a gift or anything else doesn't improve anyone's chance of a prize.",
    ] },
    { title: "How to enter", rules: [
      `Entries open on ${dayOf(s.opensAt)} and close at ${timeOf(s.closesAt)}, Lagos time, on ${dayOf(s.closesAt)}.`,
      "Post a video on ClockIt-Na or NotesCube, or go live, and tell a story about what love made you do. The story can be happy, funny, sad or a mistake.",
      "Add at least one of #NaLoveDoAm, #ForMyDayOnes and #NaMyPersonBeThis, then press Enter. Using all three earns no extra points.",
      `You can enter up to ${s.maxEntries} videos or lives. They must be your own work and stay up until winners are announced, unless they have to come down for someone's safety or privacy.`,
      "You keep ownership of your story. #NotesApp may show your entry on #NotesApp while the challenge runs. We'll ask you separately before we use it in an advert.",
    ] },
    { title: "Telling a story that involves someone else", rules: [
      "Tell your own story, or one you have permission to tell.",
      "Anyone who can be recognised must have agreed. If they haven't, leave out their name, face, voice, workplace, address, phone number, account names, private messages and pictures.",
      "Don't include anyone under 18 in a way that lets people recognise them.",
      "Don't threaten anyone, ask people to attack or contact someone, or share sexual pictures. Don't praise violence or self-harm. Talking about surviving them is allowed.",
      "If a story is about you and you didn't agree, use \"This story is about me\" on the post, or write to the address on our Contact page. A person will answer within 24 hours. We may hide the post while we look.",
      "We can remove an entry that breaks these rules, and its points go with it. #NotesApp's usual community rules still apply.",
    ] },
    { title: "Points", rules: [
      "Each real, signed-in member aged 18 or over counts once for each creator, however many entries they watch.",
      `Watching a video, or ${s.liveMinutes} minutes of a live, earns ${s.pointsWatch} point. A like adds ${s.pointsLike} and a comment adds ${s.pointsComment}.`,
      `A new member earns ${s.pointsMember} points once we have confirmed them. They must have joined through your link, video or live after the challenge opened. They must also have a confirmed email, a username, and a name or photo, have come back on at least ${s.returnDays} later days, and have done something themselves, like commenting, posting or following.`,
      `Counting ends at ${timeOf(s.countEndsAt)} on ${dayOf(s.countEndsAt)}. Only entries sent in by ${dayOf(s.closesAt)} count.`,
      "You, your other accounts and accounts linked to you earn no points. Fake accounts, bots, paid sign-ups and swapped views don't count, and using them can disqualify you.",
    ] },
    { title: "How winners are chosen", rules: [
      "Top creators: the two creators with the most points.",
      `Rising creators: the two with the most points among creators who had under ${s.risingUnder} followers when they first entered.`,
      "Best story: three judges score the story out of 40, honesty out of 30 and good use of what the creator had out of 30. A sad or bad ending doesn't lose marks. If two stories are level, the one that brings all three tags together best wins.",
      `A creator needs at least ${s.minMembers} confirmed new members to win on points. The Best story prize has no minimum.`,
      "If points are level, the creator with more confirmed new members wins. If they are still level, the one who reached that score first wins.",
      "Each person can win one main prize. If someone qualifies for two, they get the bigger one and the other goes to the next person. If they are the same size, we settle Top creators first, then Rising creators, then Best story.",
      "No winner is chosen by a draw.",
    ] },
    { title: "The closing show", rules: [
      `The show is planned for ${timeOf(s.showAt)} on ${weekdayOf(s.showAt)}, live on #NotesApp. Watching is free.`,
      "Four creators are invited, two days before: the two leading Top creators and the two leading Rising creators. If someone can't come or doesn't pass our checks, we invite the next person.",
      "They meet in battles scored by signed-in members. A tap is free and adds 1 point. Every ₦10 in gifts to a creator adds 1 point to their side.",
      "The winner gets the title Fans' champion, a crown on their profile and a week at the top of the challenge page. Battles and gifts never add challenge points and never decide a prize listed below.",
      "New members who join through a creator's link during the show count for that creator in the usual way.",
      "The show may be recorded and replayed on #NotesApp. We'll tell everyone on stage before it starts.",
    ] },
    { title: "Prizes", rules: [
      `The first Top creator, first Rising creator and Best story winner each get a Phone kit (${KITS["Phone kit"]}), ${p.top1.planMonths} months of the Business plan and ${naira(p.top1.creditKobo)} of ads credit.`,
      `The second Top creator and second Rising creator each get a Starter kit (${KITS["Starter kit"]}), ${p.top2.planMonths} month of the Business plan and ${naira(p.top2.creditKobo)} of ads credit.`,
      "Each main winner also gets one Hail-Na voice message for themselves or someone they love. We may refuse words that are abusive or name someone who hasn't agreed.",
      `The first ${s.thankYouPlaces} creators to reach ${s.minMembers} confirmed new members, who don't win a main prize, each get ${naira(p.thanks.creditKobo)} of ads credit.`,
      "Ads credit is given as Bonus Credits. It can't be cashed out or transferred, and it ends 90 days after we give it.",
      "If an item is out of stock, we'll send one of equal or higher value. Prizes can't be swapped for cash. Delivery inside Nigeria is free.",
    ] },
    { title: "Checks, claims and complaints", rules: [
      `We announce winners on ${dayOf(s.winnersAt)}. Before that, a person checks each winner's new members and account.`,
      "We may ask a winner to confirm their identity. A winner's account must be in good standing.",
      "A winner has 30 days to claim. After that, the prize goes to the next person who qualifies.",
      "To count each person once, we keep who watched an entry until the winners are settled. To find fake and linked accounts, we keep a scrambled code for each browser you sign in from and a scrambled note of the network you signed up from.",
      "If you think a count or decision is wrong, write to the address on our Contact page within 14 days, with your username. We'll reply within 14 days.",
      "Winners are responsible for any tax on their prize, unless the law says we must handle it.",
      ...(s.million ? ["The ₦1m challenge has its own rules. A new member can count in both only if they meet both sets of rules."] : []),
      "If we have to pause, change or end the challenge or the show, we'll say so on its page first. Anything already won is still given.",
    ] },
  ];
}
