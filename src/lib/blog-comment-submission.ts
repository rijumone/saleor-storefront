import { createHmac, randomUUID } from "node:crypto";

import { truncateAtWord } from "./blog";

/**
 * Server-only helpers for posting a blog comment: the Saleor page it becomes,
 * the commenter key and the rate limit. Pure, so they are unit-tested without
 * Saleor.
 */

const IST_TIME_ZONE = "Asia/Kolkata";
const EDITOR_JS_VERSION = "2.28.2";
const MAX_PARAGRAPHS = 40;

export const BLOG_COMMENT_RATE_LIMIT = {
	/** Minimum gap between two comments from one customer. */
	minIntervalMs: 30_000,
	/** Most comments one customer can post in an hour. */
	maxPerHour: 5,
} as const;

export interface BlogCommentPageDocument {
	slug: string;
	title: string;
	/** Editor.js document serialized as a JSON string (Saleor JSONString). */
	content: string;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** Fixed-width, sortable timestamp in IST: `2026-12-21 14:05`. */
function formatTimestamp(date: Date): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: IST_TIME_ZONE,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
	})
		.format(date)
		.replace(/,\s*/, " ");
}

/**
 * Title, slug and Editor.js content for one comment page.
 *
 * The title starts with the time and names the commenter and the post, so the
 * Dashboard's Models list reads as a moderation queue. The slug is unique and
 * carries no personal data. Each paragraph of the comment is one block;
 * single line breaks become `<br>`.
 */
export function buildBlogCommentPage({
	postTitle,
	name,
	comment,
	now = new Date(),
}: {
	postTitle: string;
	name: string;
	comment: string;
	now?: Date;
}): BlogCommentPageDocument {
	const stamp = formatTimestamp(now);
	const compactStamp = stamp.replace(/[-: ]/g, "");
	const suffix = randomUUID().replace(/-/g, "").slice(0, 8);

	const paragraphs = comment
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean)
		.slice(0, MAX_PARAGRAPHS);

	return {
		slug: `comment-${compactStamp}-${suffix}`,
		title: `${stamp} · ${name} on ${truncateAtWord(postTitle, 60)}`,
		content: JSON.stringify({
			time: now.getTime(),
			blocks: paragraphs.map((paragraph, index) => ({
				id: `comment-${index + 1}`,
				type: "paragraph",
				data: { text: escapeHtml(paragraph).replace(/\n/g, "<br>") },
			})),
			version: EDITOR_JS_VERSION,
		}),
	};
}

/**
 * Keyed hash of the customer id, stored in public metadata so the rate limit
 * can find a customer's comments without exposing who wrote them.
 */
export function getCommenterKey(customerId: string, secret: string): string {
	return createHmac("sha256", secret).update(`blog-commenter:${customerId}`).digest("hex").slice(0, 32);
}

/**
 * Null when the customer may comment now, otherwise the message to show.
 * `recentCreated` is the customer's latest comment times, newest first.
 */
export function checkCommentRateLimit(recentCreated: readonly string[], now = new Date()): string | null {
	const times = recentCreated.map((iso) => new Date(iso).getTime()).filter((time) => !Number.isNaN(time));
	const nowMs = now.getTime();

	const latest = times.length ? Math.max(...times) : null;
	if (latest !== null && nowMs - latest < BLOG_COMMENT_RATE_LIMIT.minIntervalMs) {
		return "You just posted a comment. Please wait a moment before posting another.";
	}

	const lastHour = times.filter((time) => nowMs - time < 60 * 60 * 1000).length;
	if (lastHour >= BLOG_COMMENT_RATE_LIMIT.maxPerHour) {
		return "You've posted several comments in the last hour. Please try again later.";
	}

	return null;
}
