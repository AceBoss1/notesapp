// Public job notices #NotesApp shares on NotesJob (the owner, 30 Dec 2026: UNIZIK's 381 vacancies, "post this all as individual job offers…
// do not open apply button open in notesapp… make it open the university's apply portal… the job archives as past jobs after the due date").
// The employer hasn't posted these: every job says so, names the employer, and Apply opens that job on the employer's own portal. They
// are kept here with the site (one file per notice), not in Firestore, so showing hundreds of them reads nothing. A job is open or past by
// its closing time alone. Nobody gets a bell for them, and they are left out of Nana Jobs' daily shortlists (lib/nana-jobs-server.ts reads
// listJobs); Nana can still find one when asked (lib/jobs-server.ts jobsForNana). Server only: the pages send the browser what they need.
import type { Job } from "./jobs";
import unizik from "./shared-jobs/unizik-2026.json";

export type SharedNotice = {
  slug: string; prefix: string; // /jobs/at/{slug}; job ids are {prefix}{reference}
  employer: string; short: string; kind: string; state: string;
  openedAt: string; closesAt: string; checkedOn: string; // checkedOn: the day we last read every job on the employer's portal
  portal: string; // where its jobs are; a job's own page is {portal}{path}
  duties: string[]; // for the academic jobs, as the portal words them
};
export const NOTICES: SharedNotice[] = [
  {
    slug: "unizik", prefix: "unizik-2026-", employer: "Nnamdi Azikiwe University (UNIZIK)", short: "UNIZIK", kind: "Federal university", state: "Anambra",
    openedAt: "2026-12-18T00:00:00.000Z", closesAt: "2027-01-29T22:59:59.000Z", // 11:59 PM in Lagos
    checkedOn: "2026-12-30", portal: "https://careers.unizik.edu.ng/vacancies/",
    duties: ["Give lectures and run tutorials and practicals", "Supervise student research", "Contribute to academic excellence"],
  },
];

// One row of a notice's file, in this order: reference, title, kind of job, academic rank, department (and course), faculty, salary grade,
// campus, lowest qualification (non-academic jobs), the job's page on the portal.
type Row = [string, string, string, string, string, string, string, string, string, string];
const ROWS: Record<string, Row[]> = { unizik: (unizik as unknown as { rows: Row[] }).rows };

// What each academic rank asks for, as on UNIZIK's portal (every page read on 30 Dec 2026; the wording is the same within a rank).
const RANK_NEEDS: Record<string, string[]> = {
  "Graduate Assistant": ["First degree in a relevant field, 2:1 or above", "NYSC discharge or exemption certificate"],
  "Assistant Lecturer": ["First degree, 2:2 or above, and a Master's degree in a relevant field"],
  "Lecturer II": ["Master's degree or Fellowship in a relevant field"],
  "Lecturer I": ["PhD or Fellowship in a relevant field"],
  "Senior Lecturer": ["PhD or Fellowship in a relevant field", "At least 5 years of teaching experience", "Publications in recognised, peer-reviewed journals"],
  Reader: ["PhD or Fellowship in a relevant field", "At least 8 years of teaching experience", "Publications in recognised, peer-reviewed journals"],
};
const MDCN_FACULTIES = new Set(["Faculty of Medicine", "Faculty of Basic Clinical Sciences", "Faculty of Basic Medical Sciences", "Faculty of Dentistry"]);
const LEVEL: Record<string, string> = { SSCE: "SSCE", OND: "OND", HND: "HND", BSc: "a Bachelor's degree", MSc: "a Master's degree" };

const needsOf = ([, , , rank, , faculty, , , level]: Row): string[] => rank
  ? [...RANK_NEEDS[rank], ...(MDCN_FACULTIES.has(faculty) ? ["Up-to-date registration with the Medical and Dental Council of Nigeria and the right body for your category"] : [])]
  : [`A relevant qualification for the job: at least ${LEVEL[level] ?? level}`, "Professional certification where the job requires it", "Computer literacy"];

const idOf = (n: SharedNotice, ref: string) => `${n.prefix}${ref.toLowerCase().replace("/", "-")}`; // ACAD/301 → unizik-2026-acad-301

function toJob(n: SharedNotice, r: Row): Job {
  const [ref, title, cadre, rank, dept, faculty, grade, campus, , path] = r;
  return {
    id: idOf(n, ref), orgUid: SHARED_ORG, orgName: n.employer, orgUsername: "", orgTier: "standard",
    title, summary: `${faculty ? `${faculty}, ` : `${cadre} job, `}${campus} campus. You apply on ${n.short}'s own portal; #NotesApp is sharing its public notice.`,
    about: "", responsibilities: rank ? n.duties : [], requirements: needsOf(r),
    type: "full_time", mode: "onsite", city: campus, state: n.state, industry: "education", topics: [],
    status: "open", createdAt: n.openedAt, updatedAt: `${n.checkedOn}T00:00:00.000Z`, closesAt: n.closesAt, postedByUid: SHARED_ORG,
    applyWithNotesApp: false, applyUrl: `${n.portal}${path}`,
    shared: { slug: n.slug, short: n.short, ref: `UNIZIK/2026/${ref}`, cadre, rank, dept, faculty, grade, campus, checkedOn: n.checkedOn },
  };
}
// Stands where a posting organisation's uid would be. No account has it, so nothing on NotesApp belongs to, or is sent to, the employer.
export const SHARED_ORG = "notesapp-shared";

const built = new Map<string, Job[]>();
export const jobsOfNotice = (n: SharedNotice): Job[] => {
  if (!built.has(n.slug)) built.set(n.slug, ROWS[n.slug].map((r) => toJob(n, r)));
  return built.get(n.slug)!;
};
export const noticeBySlug = (slug: string) => NOTICES.find((n) => n.slug === slug) ?? null;
export const isSharedId = (id: string) => NOTICES.some((n) => id.startsWith(n.prefix));
export const sharedJob = (id: string): Job | null => {
  const n = NOTICES.find((x) => id.startsWith(x.prefix));
  return n ? jobsOfNotice(n).find((j) => j.id === id) ?? null : null;
};
export const noticeOpen = (n: Pick<SharedNotice, "closesAt">, now = new Date()) => n.closesAt > now.toISOString();

// A notice on the Jobs page and in Past jobs: one card for all its jobs, so hundreds of posts don't push other employers' jobs away.
export type NoticeCard = { slug: string; employer: string; short: string; kind: string; places: string[]; closesAt: string; total: number; counts: { cadre: string; n: number }[] };
export function noticeCard(n: SharedNotice, removed: Set<string> = new Set()): NoticeCard {
  const jobs = jobsOfNotice(n).filter((j) => !removed.has(j.id));
  const by = new Map<string, number>(), at = new Map<string, number>();
  for (const j of jobs) { by.set(j.shared!.cadre, (by.get(j.shared!.cadre) ?? 0) + 1); at.set(j.city, (at.get(j.city) ?? 0) + 1); }
  const most = (m: Map<string, number>) => Array.from(m.entries()).sort((a, b) => b[1] - a[1]);
  return { slug: n.slug, employer: n.employer, short: n.short, kind: n.kind, places: most(at).map(([p]) => p), closesAt: n.closesAt, total: jobs.length, counts: most(by).map(([cadre, c]) => ({ cadre, n: c })) };
}

// What a list of a notice's jobs needs in the browser, without the text of each.
export type SharedRow = { id: string; title: string; cadre: string; rank: string; faculty: string; grade: string; campus: string; dept: string };
export const sharedRow = (j: Job): SharedRow => ({ id: j.id, title: j.title, cadre: j.shared!.cadre, rank: j.shared!.rank, faculty: j.shared!.faculty, grade: j.shared!.grade, campus: j.shared!.campus, dept: j.shared!.dept });
