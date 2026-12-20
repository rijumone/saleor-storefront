import sharp from "sharp";
import { type NextRequest } from "next/server";
import { getBlogCoverImage } from "@/lib/blog";
import { getBlogPost } from "@/lib/blog-data";

/**
 * Share (Open Graph) image for a blog post: the cover, cropped to 1200x630 and
 * re-encoded as a JPEG of roughly 100-200 KB.
 *
 * Editors upload covers at any size (often multi-megabyte PNG screenshots).
 * WhatsApp and some other chat apps silently drop previews above ~300 KB, and
 * the declared og:image size (1200x630) should match the real image.
 */

const WIDTH = 1200;
const HEIGHT = 630;
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 10_000;

/**
 * In local Docker the browser reaches Saleor at NEXT_PUBLIC_SALEOR_MEDIA_ORIGIN
 * (localhost:8000) but this container reaches it at SALEOR_API_URL (api:8000), so
 * a media URL stored with the browser origin must be fetched via the internal one.
 * In production NEXT_PUBLIC_SALEOR_MEDIA_ORIGIN is unset and URLs are used as-is.
 */
function toServerFetchUrl(url: string): string {
	const mediaOrigin = process.env.NEXT_PUBLIC_SALEOR_MEDIA_ORIGIN?.replace(/\/$/, "");
	const apiUrl = process.env.SALEOR_API_URL;
	if (!mediaOrigin || !apiUrl) return url;

	try {
		const parsed = new URL(url);
		if (parsed.origin !== new URL(mediaOrigin).origin) return url;
		return `${new URL(apiUrl).origin}${parsed.pathname}${parsed.search}`;
	} catch {
		return url;
	}
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
	const { slug } = await params;
	const post = await getBlogPost(slug);
	const cover = post ? getBlogCoverImage(post) : null;

	if (!cover) {
		return new Response("Not found", { status: 404 });
	}

	try {
		const source = await fetch(toServerFetchUrl(cover.url), {
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
		});
		const length = Number(source.headers.get("content-length") ?? 0);
		if (
			!source.ok ||
			!source.headers.get("content-type")?.startsWith("image/") ||
			length > MAX_SOURCE_BYTES
		) {
			throw new Error(`cover fetch: ${source.status} ${source.headers.get("content-type")} ${length}B`);
		}

		const input = Buffer.from(await source.arrayBuffer());
		if (input.byteLength > MAX_SOURCE_BYTES) {
			throw new Error(`cover too large: ${input.byteLength}B`);
		}

		const jpeg = await sharp(input, { limitInputPixels: 100_000_000 })
			.rotate() // respect EXIF orientation
			.resize(WIDTH, HEIGHT, { fit: "cover", position: "attention" })
			.flatten({ background: "#ffffff" }) // JPEG has no alpha
			.jpeg({ quality: 80, mozjpeg: true })
			.toBuffer();

		return new Response(new Uint8Array(jpeg), {
			headers: {
				"Content-Type": "image/jpeg",
				"Content-Length": String(jpeg.byteLength),
				// The URL carries ?v=<cover hash>, so a cached copy never goes stale.
				"Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800",
			},
		});
	} catch (error) {
		console.error(`[og/blog] Failed to render share image for ${slug}:`, error);
		return new Response("Share image unavailable", { status: 502 });
	}
}
