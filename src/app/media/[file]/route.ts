import { resizedImage } from "@/lib/media/resize";
import { parseWidth } from "@/lib/media/sizes";
import { readImage } from "@/lib/media/uploads";

/** A stored photo. `?w=` serves a smaller WebP copy; only the widths in lib/media/sizes.ts count. */
export async function GET(req: Request, ctx: RouteContext<"/media/[file]">) {
  const { file } = await ctx.params;
  const width = parseWidth(new URL(req.url).searchParams.get("w"));
  const small = width ? await resizedImage(file, width) : null;
  const img = small ? { buf: small, mediaType: "image/webp" } : await readImage(file);
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img.buf), {
    headers: {
      "content-type": img.mediaType,
      // The original stands in when a copy can't be made: don't pin that for a year.
      "cache-control": width && !small ? "public, max-age=300" : "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
