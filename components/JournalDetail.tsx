import ProfileAvatar from "@/components/ProfileAvatar";
import Image from "next/image";
import { mediaImage } from "@/lib/media-image";
import Link from "@/components/IntentLink";
import PromoPostBox from "@/components/promos/PromoPostBox";
import { notFound } from "next/navigation";
import { remark } from "remark";
import html from "remark-html";
import { getNoteBySlug, getMoreNotes, getAllNotes } from "@/lib/firestore-notes";
import { getAuthorProfile, getUserByUid, roleLabelFor } from "@/lib/users";
import BadgeToast from "@/components/BadgeToast";
import BoostNudge from "@/components/BoostNudge";
import VideoPlayer from "@/components/VideoPlayer";
import ReplayPlayer from "@/components/replays/ReplayPlayer";
import { videoPublicUrl } from "@/lib/video-rules";
import { NameBadgeIcons } from "@/components/PersonName";
import { badgesOf } from "@/lib/name-badges";
import { NA_NOTESAPP_PROFILE } from "@/lib/journals-directory";
import SocialBar from "@/components/SocialBar";
import SocialPublish from "@/components/SocialPublish";
import Comments from "@/components/Comments";
import PremiumGate from "@/components/PremiumGate";
import { noteAudience } from "@/lib/fans";
import GiftButton from "@/components/GiftButton";
import AdSlot from "@/components/AdSlot";
import { UnverifiedOrgNotice } from "@/components/OrgNotice";
import Avatar from "@/components/Avatar";
import FollowButton from "@/components/FollowButton";
import MessageButton from "@/components/messages/MessageButton";
import { remarkLinkify } from "@/lib/linkify";
import { SITE } from "@/lib/site";
import { hashtag, matchTopic, noteHeading, topicsOf } from "@/lib/topics";
import { BAND_GRADIENT, isCrimsonTheme } from "@/lib/site-themes";
import RecommendationsCard from "@/components/RecommendationsCard";
import { SITE_URL } from "@/lib/host";
import JournalTranslate from "@/components/JournalTranslate";
import { sourceOf } from "@/lib/translate";

// The reading page for one note (same Firestore doc as precheks.com.ng/notes/{slug}). Used by /journals/<slug> and a member's own site.
// `site` is set on a member's own site: "more notes" are then only theirs, links stay inside the site
// (`base` is "" on their domain, "/s/<username>" on the preview), and other people's names aren't links to #NotesApp.
export default async function JournalDetail({
  params,
  site,
}: {
  params: { slug: string };
  site?: { uid: string; base: string; theme?: string; bookBelow?: boolean };
}) {
  const note = await getNoteBySlug(params.slug);
  if (!note) return notFound();

  const [processed, moreNotes, authorProfile, coProfiles] = await Promise.all([
    // web addresses and @username become links (on a journal's own domain, @mentions point back to NotesApp)
    remark().use(remarkLinkify, { base: site ? SITE.url : "" }).use(html).process(note.content),
    site
      ? getAllNotes().then((all) => all.filter((n) => n.authorUid === site.uid && n.slug !== note.slug).slice(0, 4))
      : getMoreNotes(note.slug, 4),
    getAuthorProfile(note),
    Promise.all((note.coAuthorUids || []).map((uid) => getUserByUid(uid).catch(() => null))),
  ]);
  const coAuthorProfiles = coProfiles.filter((u): u is NonNullable<typeof u> => !!u && !u.suspended);
  const contentHtml = processed.toString();

  // @na-notesapp has no `users` doc — getUserByDisplayName() can't
  // find it — but its notes are real and should still link to
  // /u/na-notesapp. Real people keep using authorProfile as before;
  // this only fills the gap for that one synthetic channel.
  const linkedUsername =
    note.authorUsername === NA_NOTESAPP_PROFILE.username || note.author === NA_NOTESAPP_PROFILE.displayName
      ? NA_NOTESAPP_PROFILE.username
      : authorProfile?.username;

  const notesBase = site ? `${site.base}/notes` : "/journals";
  // Wide layout with the author rail: the main site, and member sites that chose the Aurora or Maroon theme.
  const wide = !site || isCrimsonTheme(site.theme);
  // Profile links go to #NotesApp, so inside a member's site they're plain text.
  const Who = ({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) =>
    site ? <span className={className}>{children}</span> : <Link href={href} className={className}>{children}</Link>;

  return (
    <div className={!wide ? "mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:px-8" : "mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr),20rem] lg:gap-12 lg:px-8"}>
    <article className="min-w-0">
      <Link
        href={site ? notesBase || "/notes" : "/journals"}
        className="block font-ui text-xs font-semibold uppercase tracking-wideish text-crimson-bright"
      >
        {site ? "← All notes" : "← All Journals"}
      </Link>
      <p className="eyebrow mt-6">
        {noteHeading(note)}
        {note.premium && (
          <span className="ml-2 rounded-full bg-crimson/10 px-2.5 py-0.5 text-crimson">
            🔒 Premium
          </span>
        )}
      </p>
      <h1 className="mt-3 font-display text-4xl leading-[1.05] text-ink sm:text-5xl">
        {note.title}
      </h1>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-y border-rule py-4">
        {linkedUsername ? (
          <div className="group flex items-center gap-3">
            {site ? (
              <Link href={site.base || "/"} className="flex-shrink-0">
                <Image
                  {...mediaImage(authorProfile?.avatar || note.author_avatar, 44)}
                  alt={authorProfile?.displayName || note.author}
                  width={44}
                  height={44}
                  className="h-11 w-11 flex-shrink-0 rounded-full border-2 border-crimson object-cover"
                />
              </Link>
            ) : (
              <ProfileAvatar username={linkedUsername} src={authorProfile?.avatar || note.author_avatar} alt={authorProfile?.displayName || note.author} size={44} square={authorProfile?.accountKind === "organisation"} from="journal" />
            )}
            <Link href={site ? site.base || "/" : `/u/${linkedUsername}`} className="block">
            <div>
              <p className="font-ui text-sm font-semibold text-ink group-hover:text-crimson-bright">
                By {authorProfile?.displayName || note.author}
                <NameBadgeIcons username={linkedUsername} size={14} badges={authorProfile ? badgesOf(authorProfile) : undefined} />{" "}
                <span className="font-mono text-crimson-bright">
                  @{linkedUsername}
                </span>
              </p>
              <p className="mt-0.5 font-mono text-xs uppercase tracking-wide text-slate">
                {authorProfile ? roleLabelFor(authorProfile) : note.author_role}
              </p>
              {note.coAuthors && note.coAuthors.length > 0 && (
                <p className="mt-0.5 text-xs text-slate">with {note.coAuthors.join(", ")}</p>
              )}
            </div>
            </Link>
          </div>
        ) : (
          <div className="flex items-center gap-3">
            <Image
              {...mediaImage(authorProfile?.avatar || note.author_avatar, 44)}
              alt={authorProfile?.displayName || note.author}
              width={44}
              height={44}
              className="h-11 w-11 flex-shrink-0 rounded-full border-2 border-crimson object-cover"
            />
            <div>
              <p className="font-ui text-sm font-semibold text-ink">By {authorProfile?.displayName || note.author}</p>
              <p className="mt-0.5 font-mono text-xs uppercase tracking-wide text-slate">
                {authorProfile ? roleLabelFor(authorProfile) : note.author_role}
              </p>
            </div>
          </div>
        )}
        <p className="font-mono text-xs text-slate sm:whitespace-nowrap">
          {note.date &&
            new Date(note.date).toLocaleDateString("en-NG", {
              year: "numeric",
              month: "long",
              day: "numeric",
            })}{" "}
          &nbsp;|&nbsp; {note.reading_time} min read
        </p>
      </div>

      {note.writerUsername && note.writerUsername !== note.authorUsername && (
        <p className="mt-3 text-xs text-slate">
          Written by <Who href={`/u/${note.writerUsername}`} className="font-mono text-crimson-bright">@{note.writerUsername}</Who> for{" "}
          <Who href={`/u/${linkedUsername || note.authorUsername}`} className="font-semibold text-ink hover:text-crimson-bright">#{authorProfile?.displayName || note.author}</Who>
        </p>
      )}
      <UnverifiedOrgNotice profile={authorProfile} compact />

      {note.featured_image && (
        <Image
          {...mediaImage(note.featured_image, 900)}
          alt={note.title}
          width={900}
          height={520}
          className="mt-8 h-auto w-full object-cover"
        />
      )}

      {authorProfile?.suspended === true ? (
        <div className="mt-10 card border-red-200 bg-red-50 p-8 text-center">
          <p className="font-display text-xl text-red-800">
            This entry is temporarily hidden.
          </p>
          <p className="mt-2 text-sm text-red-700">
            {note.author}'s account is under review.
          </p>
        </div>
      ) : (
        <>
        {note.videoKey && !note.premium && (
          <VideoPlayer src={videoPublicUrl(note.videoKey)} poster={note.videoPoster} duration={note.videoDuration} size={note.videoSize} title={note.title} />
        )}
        {/* A replay of a live (Share to Journal): the player checks who may watch (everyone, or the host's subscribers on a premium post). */}
        {note.replayId && <ReplayPlayer id={note.replayId} compact />}
        {(() => {
          const gate = (
            <PremiumGate
              premium={!!note.premium}
              audience={noteAudience(note)}
              authorUsername={linkedUsername || ""}
              authorName={note.author}
              contentHtml={contentHtml}
            />
          );
          // Translate with Nana (lib/translate.ts) on every journal that is free to read: subscriber-only words stay with subscribers.
          if (note.premium) return gate;
          const src = sourceOf(note.title, note.content);
          return src.blocks.length ? <JournalTranslate title={src.title} blocks={src.blocks} cut={src.cut} original={gate} /> : gate;
        })()}
        </>
      )}

      {(topicsOf(note).length > 0 || note.tags.length > 0) && (
        // Topics link to that topic's journals; the writer's own hashtags search for it. Plain text inside a member's own site.
        <div className="mt-10 flex flex-wrap gap-3 border-t border-rule pt-6">
          {topicsOf(note).map((t) => site
            ? <span key={t} className="font-ui text-xs font-semibold text-crimson">{hashtag(t)}</span>
            : <Link key={t} href={`/journals?topic=${t}`} className="rounded-full border border-crimson/30 px-3 py-1 font-ui text-xs font-semibold text-crimson hover:bg-crimson hover:text-paper">{hashtag(t)}</Link>)}
          {note.tags.filter((t) => !topicsOf(note).includes(matchTopic(t) ?? "")).map((t) => site
            ? <span key={t} className="font-mono text-[11px] uppercase tracking-eyebrow text-slate">#{t}</span>
            : <Link key={t} href={`/journals?q=${encodeURIComponent(t)}`} className="font-mono text-[11px] uppercase tracking-eyebrow text-slate hover:text-crimson">#{t}</Link>)}
        </div>
      )}

      {coAuthorProfiles.length > 0 && (
        <div className="card mt-10 p-6">
          <p className="font-ui text-sm font-bold text-ink">Co-authors — book a session with each</p>
          <p className="mt-1 text-xs text-slate">Sessions are personal: each author has their own calendar, price and payout.</p>
          <ul className="mt-3 space-y-2">
            {coAuthorProfiles.map((c) => (
              <li key={c.uid} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-ink">{c.displayName} <span className="font-mono text-xs text-crimson-bright">@{c.username}</span></span>
                <Link href={`/u/${c.username}`} className="text-xs font-semibold text-crimson underline">View calendar</Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* A post announcing a promo code (lib/promos.ts): where to use it, and the campaign's disclaimer. Not on members' own sites. */}
      {!site && <PromoPostBox slug={note.slug} />}

      {/* Booking under the post: always on #NotesApp; on a member's site when they switched on "Book me" under every post (Your site),
          where it opens the booking card on their own Home. On wide layouts the author rail has it on a computer. */}
      {authorProfile && (!site || site.bookBelow) && (
        <div className={`card mt-10 flex flex-col items-start gap-4 p-7 sm:flex-row sm:items-center sm:justify-between ${wide ? "lg:hidden" : ""}`}>
          <div>
            <p className="font-ui text-base font-bold text-ink">
              {site ? `Book ${note.author}` : `Book a session with ${note.author}`}
            </p>
            <p className="mt-1 text-sm text-slate">
              {site ? "Pick a time that suits you and pay here, without leaving this site." : "Native calendar, no redirect — payment collects inline."}
            </p>
          </div>
          <Link href={site ? `${site.base || ""}/#book` : `/u/${authorProfile.username}`} className="btn-primary shrink-0">
            {site ? "Book me" : "View calendar"}
          </Link>
        </div>
      )}

      <div className="mt-8">
        <SocialBar
          noteId={note.id}
          slug={note.slug}
          title={note.title}
          noteAuthor={note.author}
          excerpt={note.excerpt}
          initialViewCount={note.viewCount || 0}
          initialLikeCount={note.likeCount || 0}
          initialShareCount={note.shareCount || 0}
        />
        {!site && <SocialPublish noteId={note.id} authorUid={note.authorUid} />}
        {authorProfile && linkedUsername && (
          <div className={`mt-4 ${wide ? "lg:hidden" : ""}`}>
            <GiftButton username={linkedUsername} publisherUid={authorProfile.uid} noteId={note.id} toName={authorProfile.displayName} forTitle={note.title} label="🎁 Gift this post" />
          </div>
        )}
      </div>

      {/* The author's recommendations: here on phones and narrow layouts (the sidebar has them on a computer). */}
      {authorProfile?.uid && authorProfile.username && <RecommendationsCard subjectUid={authorProfile.uid} username={authorProfile.username} name={authorProfile.displayName} profileBase={site ? SITE_URL : ""} className={`card mt-8 p-5 ${wide ? "lg:hidden" : ""}`} />}

      <AdSlot placement="post" publisher={authorProfile ?? undefined} publisherUid={authorProfile?.uid} item={{ kind: "post", id: note.id }} />

      <Comments noteId={note.id} slug={note.slug} title={note.title} noteAuthor={note.author} linkProfiles={!site} creatorUsername={linkedUsername || note.authorUsername || undefined} />

      {moreNotes.length > 0 && (
        <div className="mt-16 border-t-2 border-ink pt-10">
          <p className="eyebrow">{site ? "More notes" : "More journals"}</p>
          <div className="mt-6 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2">
            {moreNotes.map((n) => (
              <Link key={n.slug} href={`${notesBase}/${n.slug}`} className="group">
                {n.featured_image && (
                  <Image
                    {...mediaImage(n.featured_image, 400)}
                    alt={n.title}
                    width={400}
                    height={260}
                    className="h-40 w-full object-cover"
                  />
                )}
                <p className="eyebrow mt-3">{noteHeading(n)}</p>
                <h4 className="mt-1.5 font-display text-lg text-ink group-hover:text-crimson-bright">
                  {n.title}
                </h4>
              </Link>
            ))}
          </div>
        </div>
      )}
      <BadgeToast subjectUid={authorProfile?.uid} />
      <BoostNudge
        noteId={note.id}
        title={note.title}
        author={authorProfile?.displayName || note.author}
        authorAvatar={authorProfile?.avatar || note.author_avatar}
        authorUid={authorProfile?.uid}
        views={note.viewCount || 0}
        likes={note.likeCount || 0}
        shares={note.shareCount || 0}
      />
    </article>
    {wide && authorProfile && (
      <aside className="hidden space-y-5 lg:sticky lg:top-24 lg:block lg:self-start" aria-label="About the author">
        {(!site || site.bookBelow) && <div className="rounded-xl2 p-6 text-paper shadow-lg" style={{ backgroundImage: site ? BAND_GRADIENT : "linear-gradient(160deg, #4E0119 0%, #7A0328 100%)" }}>
          <p className="font-mono text-[11px] uppercase tracking-eyebrow text-paper/70">Book a 1:1 session</p>
          <p className="mt-2 font-display text-2xl leading-snug">Book a session with {authorProfile.displayName}</p>
          <p className="mt-2 text-sm text-paper/80">Native calendar, no redirect. Payment collects inline.</p>
          <Link href={site ? `${site.base || ""}/#book` : `/u/${authorProfile.username}`} className="mt-4 inline-block rounded-full bg-paper px-5 py-2.5 font-ui text-sm font-bold text-crimson-deep hover:opacity-90">View calendar</Link>
        </div>}
        <div className="card p-5">
          <div className="flex items-center gap-3">
            <Avatar src={authorProfile.avatar || note.author_avatar} alt={authorProfile.displayName} size={48} square={authorProfile.accountKind === "organisation"} />
            <div className="min-w-0">
              <p className="flex min-w-0 items-center font-ui text-sm font-bold text-ink"><span className="truncate">{authorProfile.displayName}</span><NameBadgeIcons username={authorProfile.username} size={14} badges={badgesOf(authorProfile)} /></p>
              <p className="truncate font-mono text-[11px] uppercase tracking-wide text-slate">{roleLabelFor(authorProfile)}</p>
            </div>
          </div>
          {linkedUsername && !site && (
            <div className="mt-4 flex flex-wrap gap-2">
              <FollowButton username={linkedUsername} />
              <MessageButton username={linkedUsername} profileUid={authorProfile.uid} />
            </div>
          )}
        </div>
        {authorProfile.uid && authorProfile.username && <RecommendationsCard subjectUid={authorProfile.uid} username={authorProfile.username} name={authorProfile.displayName} profileBase={site ? SITE_URL : ""} />}
        {linkedUsername && (
          <div className="card p-5">
            <p className="font-ui text-sm font-bold text-ink">Liked this?</p>
            <p className="mt-1 text-xs text-slate">Say thanks with a gift. It goes to {authorProfile.displayName}&apos;s bank account.</p>
            <div className="mt-3"><GiftButton username={linkedUsername} publisherUid={authorProfile.uid} noteId={note.id} toName={authorProfile.displayName} forTitle={note.title} label="🎁 Gift this post" /></div>
          </div>
        )}
        {moreNotes.length > 0 && (
          <div className="card p-5">
            <p className="font-ui text-sm font-bold text-ink">More journals</p>
            <ul className="mt-3 space-y-3">
              {moreNotes.slice(0, 4).map((n) => (
                <li key={n.slug}><Link href={`${notesBase}/${n.slug}`} className="block text-sm text-ink hover:text-crimson">{n.title}</Link></li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    )}
    </div>
  );
}
