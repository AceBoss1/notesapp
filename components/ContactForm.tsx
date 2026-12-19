"use client";

import { useEffect, useState } from "react";
import { submitLead, LeadCategory, LEAD_CATEGORIES } from "@/lib/leads";
import FeedbackForm from "@/components/FeedbackForm";

// The Anya topic points people to the free reservation form on Notes Smart Devices, where Admin → Leads → Smart devices counts them
// (a message on this topic is counted there too, by the models it names).
const RESERVE_ANYA = "/devices?model=anya-display#reserve";


export default function ContactForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<LeadCategory>("support");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  // /contact?topic=api (linked from the API Docs and Console) opens the form on the right topic with a starter message.
  // ?message= fills in a starter message too (the Notes Life partner page uses it); the visitor can edit it before sending.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const match = LEAD_CATEGORIES.find((c) => c.value === q.get("topic"));
    if (match) setCategory(match.value);
    const starter = (q.get("message") ?? "").slice(0, 1500);
    if (starter) setMessage((m) => m || starter);
    else if (match?.value === "api") setMessage((m) => m || "Please switch on API access for my account.\n\nUsername: @\nWhat we want to build: ");
  }, []);

  // Feedback (the one-month survey) is its own form, sent through /api/feedback with its scores.
  if (category === "feedback") return <FeedbackForm onBack={() => setCategory("support")} />;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (category === "feedback" || category === "volunteer" || category === "books-waitlist" || category === "hotel-setup" || category === "device-reservation") return;
    setError("");
    setSending(true);
    try {
      await submitLead({ name, email, category, message });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong — try again.");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="card mt-8 p-8 text-center">
        <p className="font-display text-2xl text-ink">Message sent.</p>
        <p className="mt-2 text-sm text-slate">
          It's landed directly with the team — we'll get back to you at{" "}
          <span className="font-mono text-crimson-bright">{email}</span>.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="card mt-8 grid gap-5 p-7">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block">
          <span className="eyebrow">Name</span>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="mt-2 w-full border border-rule bg-paper px-4 py-3 font-body focus:border-crimson outline-none"
          />
        </label>
        <label className="block">
          <span className="eyebrow">Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-2 w-full border border-rule bg-paper px-4 py-3 font-body focus:border-crimson outline-none"
          />
        </label>
      </div>

      <label className="block">
        <span className="eyebrow">What's this about?</span>
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as LeadCategory)}
          className="mt-2 w-full border border-rule bg-paper px-4 py-3 font-body focus:border-crimson outline-none"
        >
          {LEAD_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      {category === "anya" && (
        <p className="border border-crimson/30 bg-crimson/5 px-4 py-3 text-sm text-ink">
          Want to be among the first to try Anya? <a href={RESERVE_ANYA} className="font-semibold text-crimson underline">Reserve the model you&apos;d like on Notes Smart Devices</a>: it&apos;s free and doesn&apos;t commit you to buy. You can still send us a message below; tell us which model (Display, Nana or Audio).
        </p>
      )}

      <label className="block">
        <span className="eyebrow">Message</span>
        <textarea
          required
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="mt-2 w-full border border-rule bg-paper px-4 py-3 font-body focus:border-crimson outline-none"
        />
      </label>

      {error && <p className="text-sm text-red-700">{error}</p>}

      <button
        type="submit"
        disabled={sending}
        className="bg-crimson text-paper font-ui font-semibold px-6 py-3 hover:bg-crimson-bright transition-colors disabled:opacity-50"
      >
        {sending ? "Sending…" : "Send Message"}
      </button>
    </form>
  );
}
