"use server";

import { updateTag } from "next/cache";
import {
	BlogCommentCreateDocument,
	BlogCommentPublishDocument,
	BlogCommentRecentDocument,
	CurrentUserDocument,
} from "@/gql/graphql";
import {
	BLOG_COMMENTER_METADATA_KEY,
	BLOG_COMMENT_CUSTOMER_EMAIL_KEY,
	BLOG_COMMENT_CUSTOMER_ID_KEY,
	BLOG_COMMENT_NAME_ATTRIBUTE_SLUG,
	BLOG_COMMENT_POST_ATTRIBUTE_SLUG,
	type BlogCommentFormState,
	getCommentDisplayName,
	parseBlogCommentForm,
} from "@/lib/blog-comments";
import {
	BLOG_COMMENT_RATE_LIMIT,
	buildBlogCommentPage,
	checkCommentRateLimit,
	getCommenterKey,
} from "@/lib/blog-comment-submission";
import { blogCommentsTag, getBlogCommentPageType, getBlogPost } from "@/lib/blog-data";
import { executeAuthenticatedGraphQL, executePublicGraphQL } from "@/lib/graphql";

const GENERIC_ERROR = "We couldn't post your comment. Please try again.";

/**
 * Post a comment as the logged-in customer.
 *
 * The comment is created unpublished with the app token, then its metadata is
 * saved and it is published in one request, so it goes live straight away.
 * Staff remove unwanted comments in the Dashboard.
 */
export async function submitBlogComment(
	_previousState: BlogCommentFormState,
	formData: FormData,
): Promise<BlogCommentFormState> {
	const userResult = await executeAuthenticatedGraphQL(CurrentUserDocument, { cache: "no-cache" });
	const user = userResult.ok ? userResult.data.me : null;
	if (!user) {
		return { status: "error", message: "Please log in again to post a comment." };
	}

	const accountName = getCommentDisplayName(user);
	const parsed = parseBlogCommentForm(formData, { needsName: !accountName });
	if (!parsed.ok) {
		return {
			status: "error",
			message: parsed.message ?? "Please check your comment.",
			fieldErrors: parsed.fieldErrors,
		};
	}

	const { postSlug, comment } = parsed.values;
	const name = accountName ?? parsed.values.name ?? "";

	const token = process.env.SALEOR_APP_TOKEN?.trim();
	if (!token) {
		console.error("[blog-comment] SALEOR_APP_TOKEN is not set");
		return { status: "error", message: GENERIC_ERROR };
	}
	const headers = { Authorization: `Bearer ${token}` };

	const [post, pageType] = await Promise.all([getBlogPost(postSlug), getBlogCommentPageType()]);
	if (!post) {
		return { status: "error", message: "This post can't take comments right now." };
	}

	const postAttributeId = pageType?.attributeIds[BLOG_COMMENT_POST_ATTRIBUTE_SLUG];
	const nameAttributeId = pageType?.attributeIds[BLOG_COMMENT_NAME_ATTRIBUTE_SLUG];
	if (!pageType || !postAttributeId || !nameAttributeId) {
		console.error(
			"[blog-comment] comment page type or its attributes are missing; run setup-blog-model-type.sh",
		);
		return { status: "error", message: GENERIC_ERROR };
	}

	// The key is an HMAC keyed by the app token: rotating the token only resets
	// the rate-limit history.
	const commenter = getCommenterKey(user.id, token);

	const recent = await executePublicGraphQL(BlogCommentRecentDocument, {
		variables: { pageTypeId: pageType.id, commenter, first: BLOG_COMMENT_RATE_LIMIT.maxPerHour },
		headers,
		cache: "no-cache",
	});
	if (!recent.ok) {
		console.error("[blog-comment] rate-limit lookup failed:", recent.error.message);
		return { status: "error", message: GENERIC_ERROR };
	}

	const limitMessage = checkCommentRateLimit(
		(recent.data.pages?.edges ?? []).map((edge) => edge.node.created as string),
	);
	if (limitMessage) {
		return { status: "error", message: limitMessage };
	}

	const page = buildBlogCommentPage({ postTitle: post.title, name, comment });

	const created = await executePublicGraphQL(BlogCommentCreateDocument, {
		variables: {
			input: {
				pageType: pageType.id,
				title: page.title,
				slug: page.slug,
				content: page.content,
				isPublished: false,
				attributes: [
					{ id: postAttributeId, references: [post.id] },
					{ id: nameAttributeId, plainText: name },
				],
			},
		},
		headers,
		cache: "no-cache",
	});

	if (!created.ok || created.data.pageCreate?.errors.length || !created.data.pageCreate?.page) {
		console.error(
			"[blog-comment] pageCreate failed:",
			created.ok
				? created.data.pageCreate?.errors.map((error) => error.code).join(", ")
				: created.error.message,
		);
		return { status: "error", message: GENERIC_ERROR };
	}

	const commentId = created.data.pageCreate.page.id;
	const published = await executePublicGraphQL(BlogCommentPublishDocument, {
		variables: {
			id: commentId,
			metadata: [{ key: BLOG_COMMENTER_METADATA_KEY, value: commenter }],
			privateMetadata: [
				{ key: BLOG_COMMENT_CUSTOMER_ID_KEY, value: user.id },
				{ key: BLOG_COMMENT_CUSTOMER_EMAIL_KEY, value: user.email },
			],
		},
		headers,
		cache: "no-cache",
	});

	const publishErrors = published.ok
		? [
				...(published.data.updateMetadata?.errors ?? []),
				...(published.data.updatePrivateMetadata?.errors ?? []),
				...(published.data.pageUpdate?.errors ?? []),
			]
		: [];
	if (!published.ok || publishErrors.length || !published.data.pageUpdate?.page?.isPublished) {
		// The comment stays unpublished, so nothing half-saved is shown.
		console.error(
			`[blog-comment] publishing ${commentId} failed:`,
			published.ok ? publishErrors.map((error) => error.code).join(", ") : published.error.message,
		);
		return { status: "error", message: GENERIC_ERROR };
	}

	// Read-your-writes: the commenter sees the new comment in this response.
	updateTag(blogCommentsTag(postSlug));

	return { status: "success", message: "Thanks, your comment is posted." };
}
