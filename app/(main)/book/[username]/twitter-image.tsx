// The same card as ./opengraph-image.tsx, for X (summary_large_image). Next reads these settings from each file, so they're repeated here.
import Image from "./opengraph-image";
import { BOOK_CARD_SIZE } from "@/lib/book-card";

export const runtime = "nodejs";
export const revalidate = 300;
export const size = BOOK_CARD_SIZE;
export const contentType = "image/png";
export const alt = "Book a call on #NotesApp";
export default Image;
