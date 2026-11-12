"use server";

import { ContactSubmissionCreateDocument, PageTypeBySlugDocument } from "@/gql/graphql";
import { CONTACT_SUBMISSION_PAGE_TYPE_SLUG, type ContactFormState } from "@/lib/contact";
import { buildContactSubmission, parseContactSubmission } from "@/lib/contact-submission";
import { executePublicGraphQL } from "@/lib/graphql";

const GENERIC_ERROR = "We couldn't send your message. Please try again.";

/**
 * Creates one unpublished page of the contact-submission page type per
 * message. The page's Editor.js content holds the message, so staff read it in
 * the Dashboard's Models list without a separate submissions service.
 *
 * There is no email step: the page is the record.
 */
export async function submitContactForm(
	_previousState: ContactFormState,
	formData: FormData,
): Promise<ContactFormState> {
	const parsed = parseContactSubmission(formData);

	if (!parsed.ok) {
		return {
			status: "error",
			message: "Please check the highlighted fields.",
			fieldErrors: parsed.fieldErrors,
		};
	}

	const token = process.env.SALEOR_APP_TOKEN?.trim();
	if (!token) {
		console.error("[contact] SALEOR_APP_TOKEN is not set");
		return { status: "error", message: GENERIC_ERROR };
	}

	const pageTypeSlug = process.env.SALEOR_CONTACT_PAGE_TYPE_SLUG?.trim() || CONTACT_SUBMISSION_PAGE_TYPE_SLUG;
	const headers = { Authorization: `Bearer ${token}` };

	const pageTypeResult = await executePublicGraphQL(PageTypeBySlugDocument, {
		variables: { slug: pageTypeSlug },
		headers,
		cache: "no-cache",
	});

	if (!pageTypeResult.ok) {
		console.error("[contact] failed to resolve page type:", pageTypeResult.error.message);
		return { status: "error", message: GENERIC_ERROR };
	}

	const pageTypeId = pageTypeResult.data.pageTypes?.edges.at(0)?.node.id;
	if (!pageTypeId) {
		console.error(`[contact] page type "${pageTypeSlug}" not found`);
		return { status: "error", message: GENERIC_ERROR };
	}

	const submission = buildContactSubmission({ values: parsed.values });

	const result = await executePublicGraphQL(ContactSubmissionCreateDocument, {
		variables: {
			input: {
				pageType: pageTypeId,
				title: submission.title,
				slug: submission.slug,
				isPublished: false,
				content: submission.content,
			},
		},
		headers,
		cache: "no-cache",
	});

	if (!result.ok) {
		console.error("[contact] pageCreate failed:", result.error.message);
		return { status: "error", message: GENERIC_ERROR };
	}

	const createResult = result.data.pageCreate;
	if (createResult?.errors.length) {
		console.error("[contact] pageCreate errors:", createResult.errors.map((error) => error.code).join(", "));
		return { status: "error", message: GENERIC_ERROR };
	}

	if (!createResult?.page) {
		console.error("[contact] pageCreate returned no page");
		return { status: "error", message: GENERIC_ERROR };
	}

	return {
		status: "success",
		message: "Your message has been received.",
		reference: submission.reference,
	};
}
