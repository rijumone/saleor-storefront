import { decodeEntities } from "./blog";

/**
 * Blog comments: client-safe constants and pure helpers.
 *
 * A comment is a Saleor page of the "blog-comment" type. It goes live as soon
 * as it is posted; staff remove bad ones in the Dashboard (Models → Blog
 * comments) and can answer with the "Store reply" field.
 *
 * Server-only helpers (page building, commenter key, rate limit) live in
 * blog-comment-submission.ts so this file can be imported by the form.
 */

export const BLOG_COMMENT_PAGE_TYPE_SLUG = "blog-comment";
export const BLOG_COMMENT_POST_ATTRIBUTE_SLUG = "blog-comment-post";
export const BLOG_COMMENT_NAME_ATTRIBUTE_SLUG = "blog-comment-name";
export const BLOG_COMMENT_REPLY_ATTRIBUTE_SLUG = "blog-comment-reply";

/** Public metadata: keyed hash of the customer id, used for rate limiting. */
export const BLOG_COMMENTER_METADATA_KEY = "blog_commenter";
/** Private metadata (staff only): who wrote the comment. */
export const BLOG_COMMENT_CUSTOMER_ID_KEY = "customer_id";
export const BLOG_COMMENT_CUSTOMER_EMAIL_KEY = "customer_email";

/** How many comments a post shows (the newest ones). */
export const BLOG_COMMENTS_SHOWN = 100;

export const BLOG_COMMENT_LIMITS = {
	comment: { min: 2, max: 2000 },
	name: { min: 1, max: 60 },
} as const;

export type BlogCommentFieldErrors = Partial<Record<"comment" | "name", string>>;

export type BlogCommentFormState =
	| { status: "idle" }
	| { status: "success"; message: string }
	| { status: "error"; message: string; fieldErrors?: BlogCommentFieldErrors };

export type BlogCommentParseResult =
	| { ok: true; values: { postSlug: string; comment: string; name: string | null } }
	| { ok: false; fieldErrors: BlogCommentFieldErrors; message?: string };

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,254}$/;

/**
 * Public name for a comment: "Riju C." from the account's first and last name.
 * Null when the account has no first name; the form then asks for one.
 */
export function getCommentDisplayName(user: {
	firstName?: string | null;
	lastName?: string | null;
}): string | null {
	const first = user.firstName?.trim().replace(/\s+/g, " ");
	if (!first) return null;
	const lastInitial = user.lastName?.trim().charAt(0).toUpperCase();
	const name = lastInitial ? `${first} ${lastInitial}.` : first;
	return name.slice(0, BLOG_COMMENT_LIMITS.name.max);
}

/**
 * Tidy a comment: unify line breaks, drop control characters, trim each line
 * and keep at most one blank line between paragraphs.
 */
export function normalizeCommentText(raw: string): string {
	return raw
		.replace(/\r\n?/g, "\n")
		.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
		.split("\n")
		.map((line) => line.trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function readText(formData: FormData, key: string): string | null {
	const value = formData.get(key);
	return typeof value === "string" ? value : null;
}

/**
 * Validate the comment form. `needsName` is decided on the server from the
 * account (a name field sent for an account that has a name is ignored).
 */
export function parseBlogCommentForm(
	formData: FormData,
	{ needsName }: { needsName: boolean },
): BlogCommentParseResult {
	const fieldErrors: BlogCommentFieldErrors = {};

	const postSlug = readText(formData, "postSlug")?.trim() ?? "";
	if (!SLUG_PATTERN.test(postSlug)) {
		return { ok: false, fieldErrors, message: "This post can't take comments right now." };
	}

	const rawComment = readText(formData, "comment");
	const comment = rawComment === null ? "" : normalizeCommentText(rawComment);
	if (comment.length < BLOG_COMMENT_LIMITS.comment.min) {
		fieldErrors.comment = "Write a comment first.";
	} else if (comment.length > BLOG_COMMENT_LIMITS.comment.max) {
		fieldErrors.comment = `Comments can be up to ${BLOG_COMMENT_LIMITS.comment.max} characters.`;
	}

	let name: string | null = null;
	if (needsName) {
		name = (readText(formData, "name") ?? "").trim().replace(/\s+/g, " ");
		if (name.length < BLOG_COMMENT_LIMITS.name.min) {
			fieldErrors.name = "Enter the name to show with your comment.";
		} else if (name.length > BLOG_COMMENT_LIMITS.name.max) {
			fieldErrors.name = `Names can be up to ${BLOG_COMMENT_LIMITS.name.max} characters.`;
		}
	}

	if (Object.keys(fieldErrors).length > 0) {
		return { ok: false, fieldErrors };
	}

	return { ok: true, values: { postSlug, comment, name } };
}

/**
 * Paragraphs of a comment as plain text, for rendering as React text (never as
 * HTML). Line breaks inside a paragraph are kept as "\n".
 */
export function getCommentParagraphs(content: string | null | undefined): string[] {
	if (!content) return [];
	try {
		const data = JSON.parse(content) as { blocks?: { data?: { text?: unknown } }[] };
		return (data.blocks ?? [])
			.map((block) => block.data?.text)
			.filter((text): text is string => typeof text === "string")
			.map((html) => decodeEntities(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]*>/g, "")).trim())
			.filter(Boolean);
	} catch {
		return [];
	}
}

/** Value of a plain-text attribute from an `assignedAttribute` union, or null. */
export function getPlainTextAttributeValue(attribute: object | null | undefined): string | null {
	if (!attribute || !("value" in attribute) || typeof attribute.value !== "string") return null;
	return attribute.value.trim() || null;
}

/** Staff reply split into paragraphs on blank lines. */
export function getReplyParagraphs(reply: string | null | undefined): string[] {
	if (!reply) return [];
	return normalizeCommentText(reply)
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean);
}
