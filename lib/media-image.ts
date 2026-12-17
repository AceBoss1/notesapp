import { setting } from "@/lib/config";
import { sizedFrom } from "./media-sizes";

// sized(url, cssWidth): a media-bucket picture at about the width it is shown, made smaller by Cloudflare (lib/media-sizes.ts).
// Use it where a picture is shown, never for an address that is stored or downloaded.
export function sized(url: string, cssWidth: number): string;
export function sized(url: string | null | undefined, cssWidth: number): string | null | undefined;
export function sized(url: string | null | undefined, cssWidth: number): string | null | undefined {
  return sizedFrom(setting("NEXT_PUBLIC_R2_PUBLIC_URL"), url, cssWidth);
}
