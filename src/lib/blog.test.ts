import { describe, expect, it } from "vitest";

import {
	BLOG_POSTS_PER_PAGE,
	buildBlogPostWhere,
	formatBlogDate,
	getBlogAuthor,
	getBlogCoverImage,
	getBlogDate,
	getBlogExcerpt,
	getBlogPaginationVariables,
	getBlogShareImage,
	getReadingTimeMinutes,
	isBlogPost,
} from "./blog";

function editorJs(...paragraphs: string[]): string {
	return JSON.stringify({
		time: 1,
		version: "2.28.0",
		blocks: paragraphs.map((text) => ({ type: "paragraph", data: { text } })),
	});
}

describe("isBlogPost", () => {
	it("accepts the Blog model type", () => {
		expect(isBlogPost({ pageType: { slug: "blog" }, metadata: [] })).toBe(true);
	});

	it("accepts blog=true on any other type", () => {
		expect(
			isBlogPost({ pageType: { slug: "default-page" }, metadata: [{ key: "blog", value: "true" }] }),
		).toBe(true);
	});

	it("rejects other pages, matching Saleor's exact metadata filter", () => {
		expect(isBlogPost({ pageType: { slug: "default-page" }, metadata: [] })).toBe(false);
		expect(isBlogPost({ metadata: null })).toBe(false);
		expect(isBlogPost({ metadata: [{ key: "blog", value: "false" }] })).toBe(false);
		expect(isBlogPost({ metadata: [{ key: "blog", value: "TRUE" }] })).toBe(false);
		expect(isBlogPost({ metadata: [{ key: "contact_form", value: "true" }] })).toBe(false);
	});
});

describe("buildBlogPostWhere", () => {
	it("matches the Blog type or the metadata flag", () => {
		expect(buildBlogPostWhere("UGFnZVR5cGU6OA==")).toEqual({
			OR: [{ pageType: { eq: "UGFnZVR5cGU6OA==" } }, { metadata: { key: "blog", value: { eq: "true" } } }],
		});
	});

	it("falls back to the flag when the Blog type does not exist", () => {
		expect(buildBlogPostWhere(null)).toEqual({ metadata: { key: "blog", value: { eq: "true" } } });
	});
});

describe("getBlogCoverImage", () => {
	const uploaded = {
		__typename: "AssignedFileAttribute" as const,
		value: { url: "https://cdn.test/up.jpg" },
	};

	it("prefers the uploaded cover attribute", () => {
		expect(
			getBlogCoverImage({
				coverAttribute: uploaded,
				metadata: [
					{ key: "blog_cover_image", value: "https://example.com/meta.jpg" },
					{ key: "blog_cover_alt", value: "A shirt" },
				],
			}),
		).toEqual({ url: "https://cdn.test/up.jpg", alt: "A shirt" });
	});

	it("falls back to the metadata URL", () => {
		expect(
			getBlogCoverImage({
				coverAttribute: { __typename: "AssignedFileAttribute", value: null },
				metadata: [{ key: "blog_cover_image", value: "https://example.com/a.jpg" }],
			}),
		).toEqual({ url: "https://example.com/a.jpg", alt: null });
	});

	it("ignores invalid or non-http URLs", () => {
		expect(getBlogCoverImage({ metadata: [{ key: "blog_cover_image", value: "not a url" }] })).toBeNull();
		expect(
			getBlogCoverImage({ metadata: [{ key: "blog_cover_image", value: "javascript:alert(1)" }] }),
		).toBeNull();
		expect(getBlogCoverImage({ metadata: [{ key: "blog_cover_image", value: "  " }] })).toBeNull();
	});
});

describe("getBlogAuthor", () => {
	it("prefers the author attribute, then metadata", () => {
		expect(
			getBlogAuthor({
				authorAttribute: { __typename: "AssignedPlainTextAttribute", value: " Asha " },
				metadata: [{ key: "blog_author", value: "Meta" }],
			}),
		).toBe("Asha");
		expect(
			getBlogAuthor({
				authorAttribute: { __typename: "AssignedPlainTextAttribute", value: "" },
				metadata: [{ key: "blog_author", value: " Riju " }],
			}),
		).toBe("Riju");
		expect(getBlogAuthor({ metadata: [] })).toBeNull();
	});
});

describe("getBlogExcerpt", () => {
	it("prefers the SEO description", () => {
		expect(getBlogExcerpt({ seoDescription: "Short summary", content: editorJs("Body") })).toBe(
			"Short summary",
		);
	});

	it("falls back to the body text without HTML or entities", () => {
		expect(getBlogExcerpt({ content: editorJs("Hello <b>world</b>&nbsp;&amp; friends") })).toBe(
			"Hello world & friends",
		);
	});

	it("truncates long bodies at a word boundary", () => {
		const excerpt = getBlogExcerpt({ content: editorJs("word ".repeat(100)) });
		expect(excerpt?.length).toBeLessThanOrEqual(201);
		expect(excerpt?.endsWith("word…")).toBe(true);
	});

	it("skips headings and lists so the excerpt reads as prose", () => {
		const content = JSON.stringify({
			blocks: [
				{ type: "paragraph", data: { text: "Intro." } },
				{ type: "header", data: { text: "Heading", level: 2 } },
				{ type: "list", data: { style: "unordered", items: ["one", "two"] } },
				{ type: "paragraph", data: { text: "Outro." } },
			],
		});
		expect(getBlogExcerpt({ content })).toBe("Intro. Outro.");
	});

	it("handles plain-text content that is not Editor.js JSON", () => {
		expect(getBlogExcerpt({ content: "Just <i>text</i>" })).toBe("Just text");
	});

	it("returns null for an empty post", () => {
		expect(getBlogExcerpt({ content: null })).toBeNull();
	});
});

describe("getReadingTimeMinutes", () => {
	it("is at least one minute and rounds at 200 words a minute", () => {
		expect(getReadingTimeMinutes(editorJs("one two"))).toBe(1);
		expect(getReadingTimeMinutes(editorJs("word ".repeat(600)))).toBe(3);
	});

	it("counts list items, including nested ones", () => {
		const content = JSON.stringify({
			blocks: [
				{
					type: "list",
					data: {
						items: [{ content: "word ".repeat(150), items: [{ content: "word ".repeat(150), items: [] }] }],
					},
				},
			],
		});
		expect(getReadingTimeMinutes(content)).toBe(2);
	});
});

describe("dates", () => {
	it("uses publishedAt, falling back to created", () => {
		expect(getBlogDate({ publishedAt: "2026-12-01T00:00:00Z", created: "2026-11-01T00:00:00Z" })).toBe(
			"2026-12-01T00:00:00Z",
		);
		expect(getBlogDate({ publishedAt: null, created: "2026-11-01T00:00:00Z" })).toBe("2026-11-01T00:00:00Z");
	});

	it("formats in IST", () => {
		// 20:00 UTC on 19 Dec is 01:30 IST on 20 Dec.
		expect(formatBlogDate("2026-12-19T20:00:00Z")).toBe("20 December 2026");
	});
});

describe("getBlogPaginationVariables", () => {
	it("pages forward by default and backward only with a cursor", () => {
		expect(getBlogPaginationVariables({})).toEqual({ first: BLOG_POSTS_PER_PAGE, after: null });
		expect(getBlogPaginationVariables({ cursor: "abc", direction: "prev" })).toEqual({
			last: BLOG_POSTS_PER_PAGE,
			before: "abc",
		});
		expect(getBlogPaginationVariables({ direction: "prev" })).toEqual({
			first: BLOG_POSTS_PER_PAGE,
			after: null,
		});
	});
});

describe("getBlogShareImage", () => {
	const withCover = (url: string) => ({
		slug: "my post",
		coverAttribute: { __typename: "AssignedFileAttribute" as const, value: { url } },
		metadata: [],
	});

	it("points at the resized share image, versioned by the cover URL", () => {
		const a = getBlogShareImage(withCover("https://cdn.test/a.png"));
		const b = getBlogShareImage(withCover("https://cdn.test/b.png"));
		expect(a).toMatch(/^\/api\/og\/blog\/my%20post\?v=[0-9a-z]+$/);
		expect(a).toBe(getBlogShareImage(withCover("https://cdn.test/a.png")));
		expect(a).not.toBe(b);
	});

	it("falls back to the site's default image without a cover", () => {
		expect(getBlogShareImage({ slug: "x", metadata: [] })).toBe("/opengraph-image.png");
	});
});
