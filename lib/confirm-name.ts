// Deleting a group or a community asks for its name to be typed first (components/ConfirmDelete.tsx, checked again on the server). Capital
// letters, extra spaces and a phone's curly quotes don't matter.
const plain = (v: unknown) => String(v ?? "").normalize("NFKC").replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
export const nameMatches = (typed: unknown, name: string): boolean => plain(typed) !== "" && plain(typed) === plain(name);
