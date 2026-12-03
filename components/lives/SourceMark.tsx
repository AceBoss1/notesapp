import { CHAT_SOURCE_LABEL, CHAT_SOURCE_STYLE, type ChatSource } from "@/lib/live-destinations";

// Where a chat message came from, in a live that goes out to more than #NotesApp (docs/CUBE_LIVE.md): #NotesApp, NotesCube or LinkedIn.
export default function SourceMark({ src, className = "" }: { src: ChatSource; className?: string }) {
  return <span className={`inline-block rounded px-1.5 py-px align-middle font-ui text-[9.5px] font-bold uppercase leading-tight tracking-wide ${CHAT_SOURCE_STYLE[src]} ${className}`} title={`From ${CHAT_SOURCE_LABEL[src]}`}>{CHAT_SOURCE_LABEL[src]}</span>;
}
