import Link from "@/components/IntentLink";
import type { Metadata } from "next";
import PageHero from "@/components/PageHero";
import { LEGAL_CONTACT } from "@/lib/legal";
import { COMPANY_INFO } from "@/lib/site";
import DeletionStatus from "@/components/DeletionStatus";

export const metadata: Metadata = {
  title: "Delete your data",
  description: "How to delete the data #NotesApp holds about you, including anything Facebook, Instagram, Threads, Messenger or WhatsApp shared with us.",
};

// /data-deletion: Meta's "data deletion instructions" address for our Meta app, and the status page its deletion callback points to
// (/api/meta/data-deletion, lib/meta-deletion.ts). Also linked from the Privacy Policy.
export default function DataDeletionPage({ searchParams }: { searchParams?: { code?: string } }) {
  return (
    <>
      <PageHero eyebrow="Your data" title="Delete your data" max="max-w-3xl" />
      <article className="prose mx-auto max-w-3xl px-4 py-12 sm:px-6">
        {searchParams?.code && <DeletionStatus code={searchParams.code} />}

        <h2>Delete your whole #NotesApp account</h2>
        <ol>
          <li>Sign in and open <Link href="/profile/account">Account</Link>.</li>
          <li>Under <strong>Your data</strong>, tap <strong>Download my data (JSON)</strong> first if you want to keep anything.</li>
          <li>Tap <strong>Delete my account</strong>, type your username and password, and tap <strong>Delete my account for good</strong>.</li>
        </ol>
        <p>Your profile, journals, posts, messages, pictures, videos and anything you connected (Facebook, Instagram, LinkedIn, X and the rest) are deleted. We keep only what the law makes us keep for financial, tax and dispute records, without your name, email, address or phone number. See the <Link href="/privacy">Privacy Policy</Link>.</p>

        <h2>Remove only what Facebook, Instagram, Threads, Messenger or WhatsApp shared</h2>
        <p>You can keep your #NotesApp account and take away only what came from Meta. Either way works:</p>
        <ul>
          <li><strong>In Facebook:</strong> Settings &amp; privacy → Settings → Apps and websites → find <strong>#NotesApp</strong> → Remove. Tick the box to delete what we received too. Facebook then tells us, we take it away straight away, and Facebook shows you a confirmation code you can check on this page.</li>
          <li><strong>In #NotesApp:</strong> disconnect Facebook, Instagram or Threads in the same place you connected it. The saved permission is deleted at once.</li>
        </ul>
        <p>What we may hold from Meta, only if you chose to connect it: your Facebook or Instagram name, email, profile picture and the id Meta gives #NotesApp for you (for <strong>Continue with Facebook</strong>), the permission to read the comments on your lives or post for you on a Page or Instagram account you manage, and messages people send to a Page you answer from #NotesApp. Comments copied into a live&apos;s chat are deleted with the live&apos;s chat.</p>
        <p>When you remove #NotesApp in Facebook, your #NotesApp account stays, because you may also sign in with your email or Google. To close it as well, follow the steps above.</p>

        <h2>Ask us instead</h2>
        <p>Can&apos;t sign in, or want us to do it for you? Email <a href={`mailto:${LEGAL_CONTACT}`}>{LEGAL_CONTACT}</a> from the address on your account, with the subject &ldquo;Delete my data&rdquo;. We reply within 7 days and finish within 30.</p>

        <p className="text-sm text-slate">{COMPANY_INFO.legalName} (RC {COMPANY_INFO.rcNumber})</p>
      </article>
    </>
  );
}
