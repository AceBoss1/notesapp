import { isDept, type Dept } from "./admin-access";
import type { NanaCheck } from "./shortlist";
import { PLAN_MONTHS, PLAN_SHARE } from "./referrals";

// Careers and hiring (owner, 3 Nov 2026: "Nana-HR Spec is OK, build into team hub"). Roles are written in the team hub, opened by a
// super admin, and listed on the public careers page (/careers); people apply with their NotesApp account; Nana-HR summarises each
// application against the role's stated requirements. People make every decision: Nana-HR never ranks, scores or rejects anyone
// (for a shortlist she says who shows the must-haves, unranked: lib/shortlist.ts).

export type RoleStatus = "draft" | "open" | "closed";
export type Arrangement = "salary" | "salary_options" | "options_only" | "affiliate_options" | "volunteer";
export const ARRANGEMENT_LABEL: Record<Arrangement, string> = {
  salary: "Salary",
  salary_options: "Salary and stock options",
  options_only: "Stock options only (contract role)",
  affiliate_options: "Affiliate rewards and employee stock options",
  volunteer: "Volunteer, unpaid",
};
export const isArrangement = (v: unknown): v is Arrangement => typeof v === "string" && v in ARRANGEMENT_LABEL;
// A call for volunteers (owner, 31 Dec 2026: the #NigeriaDecides2027 volunteers): unpaid, so its page says so instead of talking about pay, it comes
// before the paid roles on both pages, and nobody gets an offer letter, an agreement or an option grant for it (HIRE_ARRANGEMENTS).
export const isVolunteer = (r: { arrangement?: unknown }) => r.arrangement === "volunteer";
export const HIRE_ARRANGEMENTS = (Object.keys(ARRANGEMENT_LABEL) as Arrangement[]).filter((a) => a !== "volunteer");
export const UNPAID_TEXT = "This is unpaid volunteer work.";
export const VOLUNTEER_QUESTION = "Which way would you help, in which state or country, on which vote, and why you?";
// Contract roles: no employment offer letter (a contractor or ambassador agreement instead), still an option grant.
export const isContractArrangement = (a: Arrangement) => a === "options_only" || a === "affiliate_options";
// Where a role shows (owner, 26 Dec 2026: "careers is our internal page... notejob is external and we can choose whole publishing a job to
// post on both or only at one"): our own Careers page (/careers), NotesJob (Explore → Jobs, /jobs/{id}), or both. One role and one set of
// applicants whichever page someone applies on (careerApplications/{roleId}_{uid}), so nobody applies twice. A role with no choice saved
// (every role from before) shows on both, as they always did.
export type ShowOn = "both" | "careers" | "jobs";
export type RolePage = "careers" | "jobs";
export const SHOW_ONS: ShowOn[] = ["both", "careers", "jobs"];
export const SHOW_ON_LABEL: Record<ShowOn, string> = { both: "Careers and NotesJob", careers: "Careers only", jobs: "NotesJob only" };
export const SHOW_ON_BLURB: Record<ShowOn, string> = {
  both: "One role, one list of applicants, wherever people apply.", careers: "Our own careers page.", jobs: "The job board, with other organisations' jobs.",
};
export const isShowOn = (v: unknown): v is ShowOn => typeof v === "string" && (SHOW_ONS as string[]).includes(v);
export const showOnOf = (r: { showOn?: unknown }): ShowOn => (isShowOn(r.showOn) ? r.showOn : "both");
export const showsOn = (r: { showOn?: unknown }, page: RolePage) => showOnOf(r) === "both" || showOnOf(r) === page;
// A role's page: on the page asked for when it shows there, otherwise on the one it does.
export const rolePath = (r: { id: string; showOn?: unknown }, page: RolePage = "careers") => `/${showsOn(r, page) ? page : page === "careers" ? "jobs" : "careers"}/${r.id}`;
export const PAGE_NAME: Record<RolePage, string> = { careers: "Careers", jobs: "NotesJob" };
export const pagesOf = (r: { showOn?: unknown }): RolePage[] => (Object.keys(PAGE_NAME) as RolePage[]).filter((p) => showsOn(r, p));
export const pageNames = (r: { showOn?: unknown }) => pagesOf(r).map((p) => PAGE_NAME[p]).join(" and "); // "Careers and NotesJob"
// #NotesApp in the list of organisations on Your jobs (/profile/jobs), for whoever reviews our hiring. Not an account: our roles are above.
export const OWN_ROLES = "notesapp";
export type CareerRole = {
  id: string; title: string; dept: Dept; reportsTo: string; summary: string; about: string;
  responsibilities: string[]; requirements: string[]; hours: string; location: string; arrangement: Arrangement;
  showOn?: ShowOn; // missing = both
  status: RoleStatus; openedAt?: string; closedAt?: string; createdAt: string; updatedAt: string; createdByUid: string; seedKey?: string;
};
export type AppStatus = "new" | "reviewing" | "shortlisted" | "interview" | "offer" | "hired" | "declined" | "withdrawn";
export const APP_STATUS_LABEL: Record<AppStatus, string> = {
  new: "New", reviewing: "Reviewing", shortlisted: "Shortlisted", interview: "Interview", offer: "Offer", hired: "Hired", declined: "Not taken forward", withdrawn: "Withdrawn",
};
export const isAppStatus = (s: unknown): s is AppStatus => typeof s === "string" && s in APP_STATUS_LABEL;
export type Application = {
  id: string; roleId: string; roleTitle: string; uid: string; name: string; email: string; phone: string; city: string;
  coverNote: string; links: string[]; consentAt: string; futureRoles: boolean; status: AppStatus; createdAt: string; updatedAt: string;
  noNana?: boolean; // they asked that people only read it (lib/shortlist.ts NO_NANA_TEXT): Nana-HR never checks or summarises it
  shortlist?: NanaCheck; // Nana-HR's check against the requirements for a shortlist (lib/shortlist-server.ts), for the hiring team only
  summary?: { text: string; at: string }; notes?: string; decidedBy?: string; purgeAt?: unknown;
  // A test application (owner, 14 Dec 2026: "this job was posted by me, it should allow me test the features"): sent by someone who
  // reviews hiring, to try the whole flow on a live role. Marked Test wherever it's listed, left out of a role's application count,
  // its bells go only to the person testing, and it's cleared from the team hub (careers-server clearTestApplication).
  test?: boolean;
};

export class CareersError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

// Applications are kept 6 months after their role closes, then deleted (TTL on purgeAt), unless the applicant agreed to be kept.
export const KEEP_DAYS = 183;
export const CONSENT_TEXT = "I agree that #NotesApp keeps my application, my answers and my public NotesApp profile to consider me for this role, that a person reads it with help from Nana-HR, our AI helper, as described above, and that it's deleted 6 months after the role closes unless I tick the box below.";
export const FUTURE_TEXT = "Keep my application for future roles at #NotesApp.";
// What a test application's bells start with, so the person testing never mistakes one for a real applicant's.
export const TEST_PREFIX = "Test: ";

const line = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "");
const list = (v: unknown, max: number, n: number) =>
  (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map((x) => line(String(x).replace(/^[-*•]\s*/, ""), max)).filter(Boolean).slice(0, n);

export function cleanRole(b: Record<string, unknown>): Omit<CareerRole, "id" | "status" | "createdAt" | "updatedAt" | "createdByUid" | "openedAt" | "closedAt" | "seedKey"> {
  const title = line(b.title, 100);
  if (!title) throw new CareersError("Give the role a title.");
  if (!isDept(b.dept)) throw new CareersError("Choose the role's department.");
  const arrangement: Arrangement = isArrangement(b.arrangement) ? b.arrangement : "salary_options";
  const requirements = list(b.requirements, 200, 12);
  if (!requirements.length) throw new CareersError("List the requirements: Nana-HR summarises applications against them.");
  if (b.showOn !== undefined && !isShowOn(b.showOn)) throw new CareersError("Choose where the role shows: Careers, NotesJob or both.");
  return {
    title, dept: b.dept, reportsTo: line(b.reportsTo, 100), summary: line(b.summary, 300), about: text(b.about, 3000),
    responsibilities: list(b.responsibilities, 240, 12), requirements, hours: line(b.hours, 100) || "20 hours a week, Monday to Friday",
    location: line(b.location, 100) || "Remote, anywhere in Nigeria", arrangement, ...(isShowOn(b.showOn) ? { showOn: b.showOn } : {}),
  };
}

export function cleanApplication(b: Record<string, unknown>): Pick<Application, "phone" | "city" | "coverNote" | "links" | "futureRoles" | "noNana"> {
  const coverNote = text(b.coverNote, 4000);
  if (coverNote.length < 40) throw new CareersError("Tell us in a few sentences why this role, and what you'd bring to it.");
  if (b.consent !== true) throw new CareersError("Please read and agree to how we handle your application.");
  const links = list(b.links, 300, 5).filter((l) => /^https:\/\/[^\s]+\.[^\s]+/i.test(l));
  return { phone: line(b.phone, 30), city: line(b.city, 80), coverNote, links, futureRoles: b.futureRoles === true, ...(b.noNana === true ? { noNana: true } : {}) };
}

// Who decides a role's status: a super admin opens (approves) and closes it; the Chief of Staff drafts and edits it.
export const nextStatusAllowed = (from: RoleStatus, to: RoleStatus) => from !== to && (to === "open" || to === "closed" || (to === "draft" && from === "closed"));

// The open vacancies seeded on the first run (owner, 3 Nov 2026).
const LEADER = { hours: "20 hours a week, Monday to Friday, at times agreed with your manager", location: "Remote, anywhere in Nigeria", arrangement: "salary_options" as Arrangement };
const SHARED_REQS = [
  "Lives and works in Nigeria, aged 18 or over, with a NIN and a Nigerian bank account",
  "Writes short, plain, specific English, and works from a phone or laptop on Nigerian data",
];
export const SEED_ROLES: (Omit<CareerRole, "id" | "status" | "createdAt" | "updatedAt" | "createdByUid"> & { seedKey: string })[] = [
  {
    seedKey: "cmo", title: "Chief Marketing Officer (CMO)", dept: "marketing", reportsTo: "The CEO", ...LEADER,
    summary: "Own #NotesApp's marketing: the brand, the north star (naira earned by members each month), the #1MillionNaira challenge, communities and every door of the product.",
    about: "You'll lead marketing across NotesApp, Notes Academy, Naija Exam Prep, Notes Life and our communities, with the Marketing Brief as your starting point and the team hub as your desk. You set the targets, the budget and the plan, build the team, and report the numbers every week.",
    responsibilities: [
      "Own the Marketing Brief, the brand and the guardrails, and keep them current",
      "Set quarterly targets for the north star, daily active members and activation by door",
      "Run the #1MillionNaira challenge and the communities flagship with the leads",
      "Hire and lead the user-acquisition, content and partnerships people",
      "Report weekly in the team hub, and help the CEO and CFO with funding numbers",
    ],
    requirements: [
      "5+ years in marketing, with at least 2 leading a team or a brand",
      "A track record of growing a consumer or creator product in Nigeria, with numbers to show it",
      "Has run influencer or creator campaigns and community marketing",
      "Comfortable owning a budget, targets and a weekly report",
      ...SHARED_REQS,
    ],
  },
  {
    seedKey: "ua-lead", title: "User Acquisition Lead", dept: "marketing", reportsTo: "The CMO", ...LEADER,
    summary: "Own the funnel from first visit to first payment: channels, campaign codes, referral links and the weekly numbers.",
    about: "You'll grow sign-ups and, more importantly, activated members for each NotesApp door, using the growth engines we've already built (referral links, affiliates, discount codes, free trials, sites, share cards) before paid media.",
    responsibilities: [
      "Own sign-ups and activation by door, and the weekly report",
      "Give every campaign its own discount code or referral link, and read the results",
      "Run and test paid media in Nigeria, mobile and Android first",
      "Work with creators, communities and partners on sign-ups",
      "Keep every campaign inside the guardrails: no promised earnings, no ads to teens",
    ],
    requirements: [
      "3+ years in user acquisition or performance marketing",
      "Has run paid social or search with a budget and reported cost per activated user",
      "Confident with funnels, cohorts and spreadsheets",
      ...SHARED_REQS,
    ],
  },
  {
    seedKey: "partnerships-lead", title: "Growth & partnerships team lead (Sales and partnerships)", dept: "growth", reportsTo: "The CMO", ...LEADER,
    summary: "Sign the churches, mosques, NGOs, schools, businesses and Enterprise partners that bring whole audiences to NotesApp, and get them live in a week.",
    about: "You'll lead sales and partnerships: communities with live services and giving, Naija Exam Prep for schools, businesses on Business plans, Enterprise and API partners, and partner brands in Notes Life.",
    responsibilities: [
      "Build and run the pipeline in the team hub, from lead to live",
      "Demo NotesApp on a phone to leaders and decision makers",
      "Get every signed organisation live within 7 days, with Customer care",
      "Agree proposals and contracts through the CEO or CFO and Legal",
      "Report organisations live and members brought in each month",
    ],
    requirements: [
      "3+ years in sales, partnerships or business development, ideally with churches, NGOs, schools or SMEs",
      "Has closed deals and kept accounts growing after the sale",
      "Confident presenting to leaders in person and on calls",
      ...SHARED_REQS,
    ],
  },
  {
    seedKey: "care-lead", title: "Customer care team lead", dept: "support", reportsTo: "The Chief of Staff", ...LEADER,
    summary: "Make every member feel looked after: answer quickly and kindly, keep the help centre right, and run the care rota.",
    about: "You'll lead customer care for members, sellers, organisations and partners: contact messages, leads, refunds with Finance, and the questions Nana couldn't answer, all in the team hub.",
    responsibilities: [
      "Run the care rota and first replies within one working day",
      "Keep saved replies and help articles right, in our voice",
      "Pass refunds, data requests and safety concerns to the right team the same day",
      "Send Product the top reasons members wrote in, every week",
    ],
    requirements: [
      "3+ years in customer support, with at least 1 leading or training others",
      "Writes warm, clear answers and stays calm with upset customers",
      "Organised: rotas, queues, follow-ups",
      ...SHARED_REQS,
    ],
  },
  {
    seedKey: "safety-lead", title: "Trust & safety team lead", dept: "moderation", reportsTo: "The Chief of Staff", ...LEADER,
    summary: "Keep NotesApp safe: reports, suspensions and appeals, scams, and above all young members' safety.",
    about: "You'll lead trust and safety across journals, Media, lives, communities and Notes Life, working with Legal & compliance on takedowns and with Customer care on members' reports.",
    responsibilities: [
      "Review reports fairly and consistently against our terms, and decide appeals with someone new",
      "Act within the hour on any risk to a child or young member",
      "Find and remove scams, look-alike accounts and fake giving appeals",
      "Keep the safety playbooks current and train the team",
    ],
    requirements: [
      "2+ years in trust and safety, content moderation, safeguarding or a related field",
      "Sound judgement, written down: can explain every decision",
      "Understands safeguarding for children and teens, and data protection basics",
      ...SHARED_REQS,
    ],
  },
  {
    // Added 5 Nov 2026 (the owner): Customer care grows to look after communities (the Customer care brief and SOP, "Communities").
    seedKey: "community-strategist", title: "Community Strategist", dept: "support", reportsTo: "The Customer care team lead",
    hours: LEADER.hours, location: LEADER.location, arrangement: "salary",
    summary: "Help churches, mosques, NGOs, schools, creators and businesses build thriving, safe communities on NotesApp.",
    about: "Communities are where groups gather their people on NotesApp (/c/name), hold lives and services, and collect giving. You'll help them succeed: onboarding new communities and their admins, setting up healthy rules and roles, planning events and lives with hosts, and bringing what they ask for to Product. You'll work with Trust & safety on safe giving, Marketing on community campaigns, and Sales & partnerships when an organisation joins.",
    responsibilities: [
      "Welcome every new community within 2 working days and take its admins through onboarding: rules, roles, moderators and a first event",
      "Plan lives, audio rooms and series with active hosts, and help quiet communities get going",
      "Check giving appeals with Trust & safety before they're promoted, and report scams the same day",
      "Bring admins' requests to Product in their own words, and report each month on active communities and first events",
    ],
    requirements: [
      "2+ years running or growing online communities, a church or NGO's members, or a creator's audience",
      "Warm, organised and persistent: you follow up until things happen",
      "Comfortable with lives, group chats and social media, and with numbers in a simple report",
      ...SHARED_REQS,
    ],
  },
  {
    // Added 8 Nov 2026 (the owner): the Chief of Staff and Senior Executive Assistant is one role, and an open vacancy. It leads the
    // executive office and, until there is an HR team, the people side. Terms follow the executive offer template (ROLE_PRESETS["chief-of-staff"]).
    seedKey: "chief-of-staff", title: "Chief of Staff and Senior Executive Assistant", dept: "executive", reportsTo: "The CEO",
    hours: LEADER.hours, location: LEADER.location, arrangement: "salary_options",
    summary: "Be the CEO's right hand: turn the leadership's decisions into action across #NotesApp, run the executive office, and look after our people until we have an HR team.",
    about: "The executive office turns the founder's decisions into action across the company. As Chief of Staff and Senior Executive Assistant you lead it, supporting the CEO and the C-suite: the leadership agenda and its follow-up, coordination between product, operations, finance and compliance, the 90-day plan, meeting packs, and board and investor paperwork with the Board Secretary. Until we hire a head of HR you also run the people side (hiring, onboarding, department assignments) with Nana-HR's help, and you lead the Executive Assistants. Everything happens in our own team hub, and everything you see stays confidential.",
    responsibilities: [
      "Run the leadership rhythm: the Monday leadership week, agendas with an owner and a decision for each item, and the CEO's Friday week in review",
      "Put every leadership decision on a team hub task with an owner and a date, and follow it up until it's done",
      "Keep the 90-day plan current with the C-suite, and coordinate product, operations, finance and compliance so nothing falls between departments",
      "Prepare board and investor papers with the CFO and the Board Secretary, keeping pay, equity and funding figures with the people named",
      "Act as HR until we hire one: post approved roles, run interviews and onboarding, draft offers with Nana-HR for Legal and the CEO, and assign departments in the team hub",
      "Lead and train the Executive Assistants",
    ],
    requirements: [
      "4+ years as a chief of staff, executive assistant to a CEO or founder, operations manager or in a similar senior support role",
      "Has run a leadership team's agenda, decisions and follow-up, with results to show",
      "Exceptionally organised and discreet: confidential pay, equity, funding and people matters are safe with you",
      "Writes short, clear papers, minutes and summaries; confident with board and investor documents",
      "Has hired or onboarded people, or is ready to learn the people side with Nana-HR",
      ...SHARED_REQS,
    ],
  },
  {
    // Added 8 Nov 2026 (the owner): the executive office is the Chief of Staff and Senior Executive Assistant (one person, one role),
    // with Executive Assistants under them. Terms follow the executive offer template (lib/hr-drafts.ts, ROLE_PRESETS["executive-assistant"]).
    seedKey: "executive-assistant", title: "Executive Assistant", dept: "executive", reportsTo: "The Chief of Staff and Senior Executive Assistant",
    hours: LEADER.hours, location: LEADER.location, arrangement: "salary_options",
    summary: "Keep the leadership's diaries, meetings and follow-ups running on time, so every decision turns into action.",
    about: "The executive office turns the founder's decisions into action across #NotesApp and, until we have an HR team, looks after our people. You'll work in it with the Chief of Staff and Senior Executive Assistant, supporting the CEO and the C-suite: diaries and meetings, agendas and minutes, follow-ups on every decision, board and investor paperwork, and the practical side of hiring and onboarding. Everything happens in our own team hub, and everything you see stays confidential.",
    responsibilities: [
      "Run the diaries and meetings of the leaders you support: agendas in the team hub 24 hours ahead, the right people invited",
      "Take notes in every leadership meeting, and within 2 hours turn each decision and action into a team hub task with an owner and a due date",
      "Chase follow-ups until they're done, and prepare the CEO's Friday week in review with the Chief of Staff",
      "Format and file board and investor papers, and keep pay, equity and funding figures with the people named",
      "Support hiring and onboarding: interviews booked, first-week checklists, logins ready before day one",
    ],
    requirements: [
      "2+ years as an executive or personal assistant, office manager or in a similar role supporting senior leaders",
      "Organised and reliable: diaries, deadlines and follow-ups never slip",
      "Discreet with confidential information: pay, equity, funding and people matters",
      "Takes clear notes and writes short, accurate minutes and summaries",
      ...SHARED_REQS,
    ],
  },
  {
    // Added 9 Nov 2026 (the owner): students who bring NotesApp to their campus. Rewarded with affiliate earnings (lib/referrals.ts) and
    // employee stock options; a contract role (an ambassador agreement and an option grant, no employment offer letter).
    seedKey: "campus-ambassador", title: "Campus Ambassador", dept: "marketing", reportsTo: "The User Acquisition Lead",
    hours: "About 5 hours a week, around your lectures", location: "Your campus: any university, polytechnic or college of education in Nigeria",
    arrangement: "affiliate_options",
    summary: "Bring NotesApp to your campus: help students, lecturers, clubs and student businesses publish, teach, sell and get paid, and earn as they join.",
    about: `You'll be NotesApp on your campus. Students and lecturers share notes, run tutorials and study groups, sell what they make and earn from what they know, and NotesApp puts all of that in one place. You'll introduce it to departments, clubs, fellowships, student businesses and lecturers, help them set up, and grow a NotesApp community for your campus. You earn affiliate rewards through your own link (${Math.round(PLAN_SHARE * 100)}% of each person's plan payments for ${PLAN_MONTHS} months, plus a share of course and product sales you refer where the seller offers one) and employee stock options in NotesApp, vesting as the platform grows.`,
    responsibilities: [
      "Introduce NotesApp to departments, clubs, fellowships, student businesses and lecturers on your campus, and help each one set up",
      "Run your campus's NotesApp community: announcements, study groups, events and lives",
      "Hold at least one short workshop or demo a month (in person or as a live), and share what students ask for with the team",
      "Report each month on who joined, who started publishing or teaching, and what's working",
    ],
    requirements: [
      "A current student (18 or over) at a university, polytechnic or college of education in Nigeria",
      "Well connected on campus: in clubs, a fellowship, a student union or a student business",
      "Confident talking to groups and in group chats, and active on social media",
      "Honest with people about what NotesApp does: never promises earnings, and never pushes anyone to pay",
      "Has a NotesApp account in good standing",
    ],
  },
  {
    // Added 31 Dec 2026 (the owner: "Put the call for volunteers for the #NigeriaDecides2027 on notesapp careers and notesjob", then "Put it live
    // with all three"). Unpaid, so it says so and promises nothing in return. It points to no page that is still closed (the observers' portal and
    // viewing centre sign-up): people apply here, and the team takes them on. It has no closing date of its own: close it after 6 February.
    seedKey: "election-volunteers", title: "Volunteers for #NigeriaDecides2027", dept: "content", reportsTo: "the editor in charge",
    hours: "January 16 and February 6, 2027", location: "From home, or in your area", arrangement: "volunteer", showOn: "both",
    summary: "Help people follow Nigeria's 2027 elections live on notesapp.name.ng. We need helpers at home, accredited observers in the field, and hosts for viewing centres abroad. It's unpaid, and for people aged 18 or over.",
    about: [
      "#NigeriaDecides2027 is our live show for the elections of January 16 (President and National Assembly) and February 6 (governors and state assemblies). There are three ways to help. Tell us which one when you apply.",
      "1. At the desk, from home: note key moments as reports come in, cut short clips, keep the comments civil, or join our round-ups in Hausa, Yoruba, Igbo or Pidgin.",
      "2. In the field, if you're already an accredited observer: send updates, photos or live video from your area. Your observer group must agree in writing first. If we choose you, you'll do a free ID check with our partner, Dojah.",
      "3. At a viewing centre outside Nigeria: bring people together around a big screen, free and open to every side, and help those who want to speak on the show.",
      "Apply by January 8 to help on January 16, or by January 22 to help on February 6. Applying doesn't mean you've been chosen. We'll tell you either way.",
      "#NotesApp isn't INEC, and this isn't INEC recruitment. Volunteering with us doesn't make you an INEC observer or give you accreditation.",
      "Please don't send us your NIN, your voter's card or a picture of an INEC tag, and don't tell us how you vote. We'll never ask you to pay.",
    ].join("\n\n"),
    responsibilities: [
      "Join a short training and a rehearsal before the day",
      "Report only what you can see or check, and leave results to INEC",
      "Stay neutral: nothing for or against a party or a candidate, on air or in the comments",
      "Put safety first: stop or leave whenever you feel unsafe, with no reason needed",
    ],
    requirements: [
      "Aged 18 or over",
      "Not a candidate, party agent or party worker",
      "A phone or laptop with good internet",
      "For the desk: free for at least one eight-hour shift",
      "For the field: accredited with a group on INEC's list that agrees to you taking part",
      "For a viewing centre: a venue outside Nigeria that has said yes, with a big screen",
    ],
  },
];
