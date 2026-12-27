// On both application forms: how an application is read, and the choice to have people only read it.
export function HowItsRead({ lines }: { lines: string[] }) {
  return <div className="rounded-xl border border-rule bg-paper p-3 text-xs text-ink"><p className="font-ui text-sm font-semibold">How your application is read</p>{lines.map((l) => <p key={l} className="mt-1.5">{l}</p>)}</div>;
}
