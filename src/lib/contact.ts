/**
 * Shared contact-form configuration.
 *
 * The form is rendered on any CMS page that has the public metadata flag
 * `contact_form=true`, so editors can turn it on and off in the Dashboard
 * without a deploy.
 */

export const CONTACT_FORM_METADATA_KEY = "contact_form";

/**
 * Default page type for contact submissions. Each submission is an unpublished
 * page of this type, so the Dashboard can group them in a dedicated tab.
 * Override with SALEOR_CONTACT_PAGE_TYPE_SLUG when an environment uses a
 * different slug.
 */
export const CONTACT_SUBMISSION_PAGE_TYPE_SLUG = "contact-submission";

export const CONTACT_LIMITS = {
	name: { min: 1, max: 100 },
	email: { min: 3, max: 254 },
	subject: { min: 1, max: 150 },
	message: { min: 10, max: 5000 },
} as const;

export type ContactField = keyof typeof CONTACT_LIMITS;

export type ContactFieldErrors = Partial<Record<ContactField, string>>;

export interface ContactFormValues {
	name: string;
	email: string;
	subject: string;
	message: string;
}

export interface ContactFormState {
	status: "idle" | "error" | "success";
	message?: string;
	reference?: string;
	fieldErrors?: ContactFieldErrors;
}

export function isContactFormEnabled(
	metadata: ReadonlyArray<{ key: string; value: string }> | null | undefined,
): boolean {
	return Boolean(metadata?.some((item) => item.key === CONTACT_FORM_METADATA_KEY && item.value === "true"));
}
