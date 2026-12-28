import "server-only";
import sharp from "sharp";
import { site } from "./config";

const MAX_BYTES = 8 * 1024 * 1024;

/** Only fetch public web images, never addresses inside a private network. */
function resolvePosterUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw, site.url);
    const local = u.origin === new URL(site.url).origin;
    if (u.protocol !== "https:" && !local) return null;
    const h = u.hostname;
    if (!local && (h === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(":") || h.endsWith(".internal") || h.endsWith(".local"))) {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

/**
 * The organiser's poster as a ticket banner (JPEG). Any poster shape works: the poster sits
 * whole in the middle, over a blurred, darkened copy of itself that fills the banner.
 * Returns null when there's no poster or it can't be read, so the ticket uses its own design.
 */
export async function posterBanner(imageUrl: string | null, width = 1200, height = 750): Promise<Buffer | null> {
  const url = resolvePosterUrl(imageUrl);
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), cache: "no-store" });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) return null;

    const source = sharp(buf, { limitInputPixels: 40_000_000 }).rotate();
    const bg = await source.clone().resize(width, height, { fit: "cover" }).blur(28).modulate({ brightness: 0.5, saturation: 1.15 }).toBuffer();
    const fg = await source.clone().resize(width, height, { fit: "inside", withoutEnlargement: false }).toBuffer();
    return await sharp(bg)
      .composite([{ input: fg, gravity: "center" }])
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
  } catch (err) {
    console.error("[poster] could not prepare banner", err instanceof Error ? err.message : err);
    return null;
  }
}
