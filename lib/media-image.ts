import type { ImageLoader } from "next/image";
import { setting, settingOn } from "@/lib/config";
import { mediaLoaderFrom, sizedFrom } from "./media-sizes";

// sized(url, cssWidth): a media-bucket picture at about the width it is shown, made smaller by Cloudflare (lib/media-sizes.ts).
// Use it where a picture is shown, never for an address that is stored or downloaded.
export function sized(url: string, cssWidth: number): string;
export function sized(url: string | null | undefined, cssWidth: number): string | null | undefined;
export function sized(url: string | null | undefined, cssWidth: number): string | null | undefined {
  return sizedFrom(setting("NEXT_PUBLIC_R2_PUBLIC_URL"), url, cssWidth);
}

// <Image loader={mediaLoader} …/> wherever next/image may show a member's picture from the media bucket (avatars, featured images,
// post pictures). With NEXT_PUBLIC_MEDIA_IMAGES on, those pictures are made smaller by Cloudflare (workers/media-images) instead of
// Vercel's image optimisation, which Vercel bills; every other picture still goes through /_next/image as before. Off or unset it is
// undefined, so next/image uses its own loader exactly as before. docs/CLOUDFLARE_MOVE.md, stage 1.
export const mediaLoader: ImageLoader | undefined = settingOn("NEXT_PUBLIC_MEDIA_IMAGES")
  ? mediaLoaderFrom(setting("NEXT_PUBLIC_R2_PUBLIC_URL"))
  : undefined;

// The same for a Server Component, which can't hand next/image a loader function: <Image {...mediaImage(src, cssWidth)} …/>. With
// NEXT_PUBLIC_MEDIA_IMAGES on, a media-bucket picture comes straight from Cloudflare at about cssWidth (sized(), twice that for sharp
// screens) and next/image leaves it alone (unoptimized); anything else, or with the switch off, is just { src }, as before.
export function mediaImage<T extends string | null | undefined>(src: T, cssWidth: number): { src: T; unoptimized?: true } {
  if (!settingOn("NEXT_PUBLIC_MEDIA_IMAGES")) return { src };
  const small = sized(src, cssWidth);
  return small && small !== src ? { src: small as T, unoptimized: true } : { src };
}
