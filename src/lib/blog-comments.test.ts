import { describe, expect, it } from "vitest";

import {
	BLOG_COMMENT_LIMITS,
	getCommentDisplayName,
	getCommentParagraphs,
	getPlainTextAttributeValue,
	getReplyParagraphs,
	normalizeCommentText,
	parseBlogCommentForm,
} from "./blog-comments";
import {
	BLOG_COMMENT_RATE_LIMIT,
	buildBlogCommentPage,
	checkCommentRateLimit,
	getCommenterKey,
} from "./blog-comment-submission";

function form(values: Record<string, string>): FormData {
	const data = new FormData();
	for (const [key, value] of Object.entries(values)) data.set(key, value);
	return data;
}

describe("getCommentDisplayName", () => {
	it("uses first name and last initial", () => {
		expect(getCommentDisplayName({ firstName: "Riju", lastName: "choudhuri" })).toBe("Riju C.");
	});

	it("uses the first name alone when there is no last name", () => {
		expect(getCommentDisplayName({ firstName: " Riju ", lastName: "" })).toBe("Riju");
	});

	it("returns null without a first name", () => {
		expect(getCommentDisplayName({ firstName: "", lastName: "Choudhuri" })).toBeNull();
		expect(getCommentDisplayName({ firstName: null, lastName: null })).toBeNull();
	});

	it("caps the length", () => {
		const name = getCommentDisplayName({ firstName: "a".repeat(100), lastName: "B" });
		expect(name).toHaveLength(BLOG_COMMENT_LIMITS.name.max);
	});
});

describe("normalizeCommentText", () => {
	it("unifies line breaks, trims lines and collapses blank lines", () => {
		expect(normalizeCommentText("  Hi there \r\n\r\n\r\n\r\n second  \rthird\u0007 ")).toBe(
			"Hi there\n\nsecond\nthird",
		);
	});
});

describe("parseBlogCommentForm", () => {
	it("accepts a valid comment", () => {
		const result = parseBlogCommentForm(form({ postSlug: "my-post", comment: " Great read! " }), {
			needsName: false,
		});
		expect(result).toEqual({ ok: true, values: { postSlug: "my-post", comment: "Great read!", name: null } });
	});

	it("ignores a name when the account already has one", () => {
		const result = parseBlogCommentForm(form({ postSlug: "my-post", comment: "Nice", name: "Spoof" }), {
			needsName: false,
		});
		expect(result.ok && result.values.name).toBeNull();
	});

	it("requires a name when the account has none", () => {
		const result = parseBlogCommentForm(form({ postSlug: "my-post", comment: "Nice" }), { needsName: true });
		expect(result.ok).toBe(false);
		expect(!result.ok && result.fieldErrors.name).toBeTruthy();

		const ok = parseBlogCommentForm(form({ postSlug: "my-post", comment: "Nice", name: "  Asha   R " }), {
			needsName: true,
		});
		expect(ok.ok && ok.values.name).toBe("Asha R");
	});

	it("rejects empty and over-long comments", () => {
		const empty = parseBlogCommentForm(form({ postSlug: "my-post", comment: "   " }), { needsName: false });
		expect(!empty.ok && empty.fieldErrors.comment).toBeTruthy();

		const long = parseBlogCommentForm(
			form({ postSlug: "my-post", comment: "x".repeat(BLOG_COMMENT_LIMITS.comment.max + 1) }),
			{ needsName: false },
		);
		expect(!long.ok && long.fieldErrors.comment).toBeTruthy();
	});

	it("rejects a malformed post slug", () => {
		for (const postSlug of ["", "../admin", "Has Spaces", "a/b"]) {
			const result = parseBlogCommentForm(form({ postSlug, comment: "Nice" }), { needsName: false });
			expect(result.ok).toBe(false);
		}
	});

	it("rejects file values", () => {
		const data = new FormData();
		data.set("postSlug", "my-post");
		data.set("comment", new Blob(["hello"]));
		expect(parseBlogCommentForm(data, { needsName: false }).ok).toBe(false);
	});
});

describe("buildBlogCommentPage", () => {
	const now = new Date("2026-12-21T08:35:00Z"); // 14:05 IST

	it("builds a sortable title and a slug without personal data", () => {
		const page = buildBlogCommentPage({
			postTitle: "Jurassic Park and systems",
			name: "Riju C.",
			comment: "Hi",
			now,
		});
		expect(page.title).toBe("2026-12-21 14:05 · Riju C. on Jurassic Park and systems");
		expect(page.slug).toMatch(/^comment-202612211405-[0-9a-f]{8}$/);
		expect(page.slug).not.toContain("riju");
	});

	it("escapes HTML and keeps paragraphs and line breaks", () => {
		const page = buildBlogCommentPage({
			postTitle: "Post",
			name: "A",
			comment: "<script>alert(1)</script> & more\nline two\n\nSecond paragraph",
			now,
		});
		const content = JSON.parse(page.content) as { blocks: { type: string; data: { text: string } }[] };
		expect(content.blocks.map((block) => block.type)).toEqual(["paragraph", "paragraph"]);
		expect(content.blocks[0].data.text).toBe("&lt;script&gt;alert(1)&lt;/script&gt; &amp; more<br>line two");
		expect(content.blocks[1].data.text).toBe("Second paragraph");
	});

	it("round-trips through getCommentParagraphs as plain text", () => {
		const comment = "Tom & Jerry's <b>best</b> bit\nnext line\n\nBye";
		const page = buildBlogCommentPage({ postTitle: "Post", name: "A", comment, now });
		expect(getCommentParagraphs(page.content)).toEqual(["Tom & Jerry's <b>best</b> bit\nnext line", "Bye"]);
	});

	it("truncates long post titles", () => {
		const page = buildBlogCommentPage({ postTitle: "word ".repeat(40), name: "A", comment: "Hi", now });
		expect(page.title.length).toBeLessThan(100);
		expect(page.title.endsWith("…")).toBe(true);
	});
});

describe("getCommentParagraphs", () => {
	it("strips staff formatting and ignores bad content", () => {
		const content = JSON.stringify({
			blocks: [{ data: { text: "<i>Edited</i> by staff" } }, { data: {} }, { data: { text: "  " } }],
		});
		expect(getCommentParagraphs(content)).toEqual(["Edited by staff"]);
		expect(getCommentParagraphs("not json")).toEqual([]);
		expect(getCommentParagraphs(null)).toEqual([]);
	});
});

describe("getPlainTextAttributeValue", () => {
	it("reads plain-text values only", () => {
		expect(getPlainTextAttributeValue({ value: " Riju C. " })).toBe("Riju C.");
		expect(getPlainTextAttributeValue({ value: "  " })).toBeNull();
		expect(getPlainTextAttributeValue({ value: { url: "x" } })).toBeNull();
		expect(getPlainTextAttributeValue({})).toBeNull();
		expect(getPlainTextAttributeValue(null)).toBeNull();
	});
});

describe("getReplyParagraphs", () => {
	it("splits a reply on blank lines", () => {
		expect(getReplyParagraphs("Thanks!\r\n\r\nSee you soon\nTeam")).toEqual([
			"Thanks!",
			"See you soon\nTeam",
		]);
		expect(getReplyParagraphs("  ")).toEqual([]);
		expect(getReplyParagraphs(null)).toEqual([]);
	});
});

describe("getCommenterKey", () => {
	it("is stable per customer and secret, and hides the id", () => {
		const key = getCommenterKey("VXNlcjo0Mg==", "secret");
		expect(key).toMatch(/^[0-9a-f]{32}$/);
		expect(getCommenterKey("VXNlcjo0Mg==", "secret")).toBe(key);
		expect(getCommenterKey("VXNlcjo0Mw==", "secret")).not.toBe(key);
		expect(getCommenterKey("VXNlcjo0Mg==", "other")).not.toBe(key);
	});
});

describe("checkCommentRateLimit", () => {
	const now = new Date("2026-12-21T10:00:00Z");
	const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();

	it("allows a first comment", () => {
		expect(checkCommentRateLimit([], now)).toBeNull();
	});

	it("blocks a comment right after another", () => {
		expect(checkCommentRateLimit([ago(BLOG_COMMENT_RATE_LIMIT.minIntervalMs - 1000)], now)).toMatch(/wait/);
		expect(checkCommentRateLimit([ago(BLOG_COMMENT_RATE_LIMIT.minIntervalMs + 1000)], now)).toBeNull();
	});

	it("caps comments per hour", () => {
		const full = Array.from({ length: BLOG_COMMENT_RATE_LIMIT.maxPerHour }, (_, i) =>
			ago((i + 1) * 5 * 60_000),
		);
		expect(checkCommentRateLimit(full, now)).toMatch(/last hour/);

		const older = full.map((_, i) => ago(61 * 60_000 + i * 60_000));
		expect(checkCommentRateLimit(older, now)).toBeNull();
	});

	it("ignores unparseable dates", () => {
		expect(checkCommentRateLimit(["nope"], now)).toBeNull();
	});
});
