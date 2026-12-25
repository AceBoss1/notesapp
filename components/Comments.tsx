"use client";

import PersonActions from "@/components/gifts/PersonActions";
import { FanChips, useFanBadges, type FanBadge } from "@/components/fans/FanBadges";
import ProfileAvatar from "@/components/ProfileAvatar";
import AppLink from "@/components/AppLink";
import { NameBadgeIcons } from "@/components/PersonName";
import { NO_BADGES } from "@/lib/name-badges";
import { useEffect, useRef, useState } from "react";
import LinkedText from "@/components/LinkedText";
import OwnLinkCard from "@/components/OwnLinkCard";
import MentionPicker from "@/components/MentionPicker";
import Link from "@/components/IntentLink";
import Image from "next/image";
import { mediaLoader } from "@/lib/media-image";
import { onAuthStateChanged, User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { getUserByUid, UserProfile } from "@/lib/users";
import {
  getComments,
  addComment,
  deleteComment,
  hasLikedComment,
  toggleCommentLike,
  Comment,
} from "@/lib/engagement";
import { adminAccess } from "@/lib/admin-claims";
import { hasDept } from "@/lib/admin-access";
import { NA_NOTESAPP_PROFILE } from "@/lib/journals-directory";
import { getSuspendedUids } from "@/lib/moderation";
import { useTurnstile } from "@/components/Turnstile";
import { useActing } from "@/lib/acting-as";

function CommentRow({
  comment,
  noteId,
  user,
  canModerate,
  onReply,
  onDelete,
  replyOpen,
  replyBox,
  isReply,
  suspended,
  linkProfiles,
  fan,
}: {
  comment: Comment;
  noteId: string;
  user: User | null | undefined;
  canModerate: boolean;
  onReply: (id: string) => void;
  onDelete: (id: string) => void;
  replyOpen: boolean;
  replyBox: React.ReactNode;
  isReply: boolean;
  suspended: boolean;
  linkProfiles: boolean;
  fan?: FanBadge;
}) {
  // On a member's own site profiles live on #NotesApp, so the names and avatars there are plain text.
  const ProfileLink = ({ className, children }: { className?: string; children: React.ReactNode }) =>
    linkProfiles ? <Link href={`/u/${comment.authorUsername}`} className={className}>{children}</Link> : <span className={className}>{children}</span>;
  const [liked, setLiked] = useState(false);
  const [likeCount, setLikeCount] = useState(comment.likeCount || 0);

  useEffect(() => {
    if (user) {
      hasLikedComment(noteId, comment.id, user.uid).then(setLiked);
    } else {
      setLiked(false);
    }
  }, [user, noteId, comment.id]);

  async function handleLike() {
    if (!user) {
      window.location.href = "/login";
      return;
    }
    const nowLiked = await toggleCommentLike(noteId, comment.id, user.uid);
    setLiked(nowLiked);
    setLikeCount((c) => c + (nowLiked ? 1 : -1));
  }

  return (
    <div className={isReply ? "flex gap-3 py-4" : "flex gap-3 py-5 first:pt-0"}>
      {linkProfiles && !suspended ? (
        <ProfileAvatar username={comment.authorUsername} src={comment.authorAvatar} alt={comment.authorDisplayName} size={isReply ? 32 : 40} from="comment" />
      ) : (
        <span className="flex-shrink-0">
          <Image
            src={suspended ? "/images/brand/suspended-avatar.png" : comment.authorAvatar} loader={mediaLoader}
            alt={comment.authorDisplayName}
            width={isReply ? 32 : 40}
            height={isReply ? 32 : 40}
            className={`rounded-full object-cover ${isReply ? "w-8 h-8" : "w-10 h-10"}`}
          />
        </span>
      )}
      <div className="flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <ProfileLink className="font-ui text-sm font-semibold text-ink hover:text-crimson-bright">
            {comment.authorDisplayName}
          </ProfileLink>
          <NameBadgeIcons username={comment.authorUsername} size={14} badges={suspended ? NO_BADGES : undefined} />
          <ProfileLink className="font-mono text-xs text-crimson-bright">
            @{comment.authorUsername}
          </ProfileLink>
          <FanChips badge={fan} />
          {comment.authorUsername === NA_NOTESAPP_PROFILE.username && (
            <span className="rounded-full bg-crimson/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wideish text-crimson-bright">
              Official
            </span>
          )}
          {/* Gift · Block · Report the commenter (components/gifts/PersonActions.tsx); not on a member's own site. */}
          {linkProfiles && !suspended && comment.authorUid && comment.authorUsername !== NA_NOTESAPP_PROFILE.username && (
            <PersonActions uid={comment.authorUid} username={comment.authorUsername} name={comment.authorDisplayName} toKind="commenter" context="comment" where="a comment on a journal" text={comment.content} compact />
          )}
          {suspended && (
            <span className="rounded-full bg-red-100 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wideish text-red-800">
              Suspended
            </span>
          )}
        </div>
        {suspended ? (
          <p className="mt-1 text-sm italic text-slate">
            This comment is hidden — the account is temporarily suspended.
          </p>
        ) : (
          <>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-ink font-body"><LinkedText text={comment.content} /></p>
            <OwnLinkCard text={comment.content} />
          </>
        )}

        <div className="mt-2 flex items-center gap-4 text-xs font-ui">
          <button
            onClick={handleLike}
            className={`flex items-center gap-1 transition-colors ${
              liked ? "text-crimson-bright font-semibold" : "text-slate hover:text-crimson-bright"
            }`}
          >
            <span>{liked ? "♥" : "♡"}</span>
            <span>{likeCount > 0 ? likeCount : ""}</span>
          </button>
          {!isReply && (
            <button
              onClick={() => onReply(comment.id)}
              className="text-slate hover:text-crimson-bright transition-colors"
            >
              Reply
            </button>
          )}
          {(user?.uid === comment.authorUid || canModerate) && (
            <button
              onClick={() => onDelete(comment.id)}
              className="text-red-700 hover:text-red-900 transition-colors"
            >
              Delete
            </button>
          )}
        </div>

        {replyOpen && <div className="mt-3">{replyBox}</div>}
      </div>
    </div>
  );
}

export default function Comments({
  noteId,
  slug,
  title,
  noteAuthor,
  linkProfiles = true,
  creatorUsername,
}: {
  noteId: string;
  slug: string;
  title: string;
  noteAuthor: string;
  linkProfiles?: boolean;
  creatorUsername?: string; // the journal's creator: their fans' and subscribers' badges show on comments (lib/fans.ts)
}) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [text, setText] = useState("");
  const [posting, setPosting] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const commentBox = useRef<HTMLTextAreaElement>(null);
  const fanBadges = useFanBadges(creatorUsername, comments.map((c) => c.authorUid).filter(Boolean));
  const replyBoxRef = useRef<HTMLInputElement>(null);
  const [postingReply, setPostingReply] = useState(false);
  // Admin-only: post/reply as @na-notesapp instead of as themselves.
  // authorUid still ends up as the real admin's uid either way — the
  // brand has no login of its own, and firestore.rules' comment
  // create rule requires authorUid == request.auth.uid, so it can't
  // be spoofed to anything else. Only the display identity changes.
  const [postAsBrand, setPostAsBrand] = useState(false);
  // Switched to an organisation (lib/acting-as.ts): the server posts in its name; the box shows whose name it is.
  const acting = useActing();
  const [replyAsBrand, setReplyAsBrand] = useState(false);
  const [suspendedUids, setSuspendedUids] = useState<Set<string>>(new Set());
  const [postError, setPostError] = useState("");
  const [replyError, setReplyError] = useState("");
  // The "are you a person" check (components/Turnstile.tsx): one for the comment box, one for the reply box that's open.
  const commentCheck = useTurnstile("comment");
  const replyCheck = useTurnstile("comment");

  const [canModerate, setCanModerate] = useState(false);
  useEffect(() => {
    adminAccess(user).then((a) => setCanModerate(hasDept(a, "moderation")));
  }, [user]);
  const currentUserSuspended = !!(user && suspendedUids.has(user.uid));

  function authorFor(asBrand: boolean) {
    if (!user) return null;
    if (asBrand && canModerate) {
      return {
        uid: user.uid,
        username: NA_NOTESAPP_PROFILE.username,
        displayName: NA_NOTESAPP_PROFILE.displayName,
        avatar: NA_NOTESAPP_PROFILE.avatar,
      };
    }
    return profile
      ? {
          uid: user.uid,
          username: profile.username,
          displayName: profile.displayName,
          avatar: profile.avatar,
        }
      : null;
  }

  async function load() {
    setComments(await getComments(noteId));
  }

  useEffect(() => {
    load();
    getSuspendedUids()
      .then(setSuspendedUids)
      .catch((err) => console.warn("getSuspendedUids failed:", err));
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setProfile(u ? await getUserByUid(u.uid) : null);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const author = authorFor(postAsBrand);
    if (!author || !text.trim()) return;
    if (!commentCheck.ready) { setPostError(commentCheck.waitMessage); return; }
    setPosting(true);
    setPostError("");
    try {
      await addComment(noteId, text.trim(), null, postAsBrand && canModerate, commentCheck.field);
      setText("");
      await load();
    } catch (err) {
      // Without this catch, a thrown error (most often Firestore
      // "permission-denied" from firestore.rules) left `posting` stuck
      // true forever — the button would just say "Posting…" forever
      // with no visible error and nothing in the UI to explain why.
      console.error("Failed to post comment:", err);
      setPostError(
        err instanceof Error ? err.message : "Couldn't post your comment — try again."
      );
    } finally {
      setPosting(false);
      commentCheck.reset();
    }
  }

  async function handleReplySubmit(parentId: string) {
    const author = authorFor(replyAsBrand);
    if (!author || !replyText.trim()) return;
    if (!replyCheck.ready) { setReplyError(replyCheck.waitMessage); return; }
    setPostingReply(true);
    setReplyError("");
    try {
      await addComment(noteId, replyText.trim(), parentId, replyAsBrand && canModerate, replyCheck.field);
      setReplyText("");
      setReplyingTo(null);
      setReplyAsBrand(false);
      await load();
    } catch (err) {
      console.error("Failed to post reply:", err);
      setReplyError(
        err instanceof Error ? err.message : "Couldn't post your reply — try again."
      );
    } finally {
      setPostingReply(false);
      replyCheck.reset();
    }
  }

  async function handleDelete(commentId: string) {
    if (!confirm("Delete this comment?")) return;
    try {
      await deleteComment(noteId, commentId);
      await load();
    } catch (err) {
      console.error("Failed to delete comment:", err);
      alert(err instanceof Error ? err.message : "Couldn't delete that comment.");
    }
  }

  const topLevel = comments.filter((c) => !c.parentCommentId);
  const repliesFor = (id: string) =>
    comments.filter((c) => c.parentCommentId === id);

  return (
    <div id="comments" className="mt-16 pt-10 border-t-2 border-ink scroll-mt-6">
      <p className="eyebrow">
        Comments {comments.length > 0 && `(${comments.length})`}
      </p>

      {user && profile && !currentUserSuspended ? (
        <form onSubmit={handleSubmit} className="mt-6 flex gap-3">
          <Image
            src={postAsBrand ? NA_NOTESAPP_PROFILE.avatar : acting?.avatar || profile.avatar} loader={mediaLoader}
            alt={postAsBrand ? NA_NOTESAPP_PROFILE.displayName : acting?.name ?? profile.displayName}
            width={40}
            height={40}
            className="rounded-full object-cover w-10 h-10 flex-shrink-0"
          />
          <div className="relative flex-1">
            <MentionPicker target={commentBox} value={text} onChange={setText} />
            <textarea
              ref={commentBox}
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                postAsBrand
                  ? `Reply as @${NA_NOTESAPP_PROFILE.username}…`
                  : "Reply a note…"
              }
              className="w-full border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
            />
            {commentCheck.box && <div className="mt-2">{commentCheck.box}</div>}
            <div className="mt-2 flex items-center justify-between flex-wrap gap-3">
              <button
                type="submit"
                disabled={posting || !text.trim()}
                className="bg-crimson text-paper font-ui text-sm font-semibold px-5 py-2 hover:bg-crimson-bright transition-colors disabled:opacity-50"
              >
                {posting ? "Posting…" : postAsBrand ? "Post as @na-notesapp" : acting ? `Post as ${acting.name}` : "Post Comment"}
              </button>
              {canModerate && (
                <label className="flex items-center gap-2 font-ui text-xs text-slate">
                  <input
                    type="checkbox"
                    checked={postAsBrand}
                    onChange={(e) => setPostAsBrand(e.target.checked)}
                    className="h-3.5 w-3.5 accent-crimson"
                  />
                  Reply as @na-notesapp
                </label>
              )}
            </div>
            {postError && <p className="mt-2 text-sm text-red-700">{postError}</p>}
          </div>
        </form>
      ) : user === null ? (
        <p className="mt-6 text-sm text-slate">
          <AppLink href="/login" className="text-crimson-bright font-semibold">
            Sign in
          </AppLink>{" "}
          to join the conversation.
        </p>
      ) : currentUserSuspended ? (
        <p className="mt-6 text-sm text-slate">
          Your account is temporarily suspended and can't post comments
          right now.{" "}
          <Link href={`/u/${profile?.username}`} className="text-crimson-bright font-semibold">
            View your profile
          </Link>{" "}
          to file an appeal.
        </p>
      ) : null}

      <div className="mt-8 divide-y divide-rule">
        {topLevel.map((c) => {
          const replies = repliesFor(c.id);
          const replyBox = (
            <div>
              <div className="relative flex gap-2">
                <MentionPicker target={replyBoxRef} value={replyText} onChange={setReplyText} />
                <input
                  ref={replyBoxRef}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={
                    replyAsBrand
                      ? `Reply as @${NA_NOTESAPP_PROFILE.username}…`
                      : `Reply a note to ${c.authorDisplayName}…`
                  }
                  className="flex-1 border border-rule bg-card px-3 py-2 text-sm focus:border-crimson outline-none"
                />
                <button
                  onClick={() => handleReplySubmit(c.id)}
                  disabled={postingReply || !replyText.trim()}
                  className="bg-crimson text-paper font-ui text-xs font-semibold px-4 py-2 hover:bg-crimson-bright transition-colors disabled:opacity-50"
                >
                  Reply
                </button>
              </div>
              {replyCheck.box && <div className="mt-2">{replyCheck.box}</div>}
              {canModerate && (
                <label className="mt-1.5 flex items-center gap-2 font-ui text-xs text-slate">
                  <input
                    type="checkbox"
                    checked={replyAsBrand}
                    onChange={(e) => setReplyAsBrand(e.target.checked)}
                    className="h-3.5 w-3.5 accent-crimson"
                  />
                  Reply as @na-notesapp
                </label>
              )}
              {replyError && <p className="mt-1.5 text-xs text-red-700">{replyError}</p>}
            </div>
          );

          return (
            <div key={c.id}>
              <CommentRow
                comment={c}
                noteId={noteId}
                user={user}
                canModerate={canModerate}
                onReply={(id) => {
                  setReplyingTo(replyingTo === id ? null : id);
                  setReplyAsBrand(false);
                  setReplyText("");
                }}
                onDelete={handleDelete}
                replyOpen={replyingTo === c.id && !!user}
                replyBox={replyBox}
                isReply={false}
                linkProfiles={linkProfiles}
                suspended={suspendedUids.has(c.authorUid)}
                fan={fanBadges[c.authorUid]}
              />
              {replies.length > 0 && (
                <div className="ml-11 pl-3 border-l-2 border-rule divide-y divide-rule">
                  {replies.map((r) => (
                    <CommentRow
                      key={r.id}
                      comment={r}
                      noteId={noteId}
                      user={user}
                      canModerate={canModerate}
                      onReply={() => {}}
                      onDelete={handleDelete}
                      replyOpen={false}
                      replyBox={null}
                      isReply={true}
                      linkProfiles={linkProfiles}
                      suspended={suspendedUids.has(r.authorUid)}
                      fan={fanBadges[r.authorUid]}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
