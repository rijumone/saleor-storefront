import { randomUUID } from "node:crypto";

import { CONTACT_LIMITS, type ContactFieldErrors, type ContactFormValues } from "./contact";

/**
 * Pure parsing and document-building helpers for the contact form.
 *
 * Kept separate from the Server Action so validation and the Editor.js shape
 * can be unit-tested without Saleor.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const IST_TIME_ZONE = "Asia/Kolkata";
const EDITOR_JS_VERSION = "2.28.2";
const MAX_MESSAGE_BLOCKS = 40;

export type ContactSubmissionParseResult =
	| { ok: true; values: ContactFormValues }
	| { ok: false; fieldErrors: ContactFieldErrors };

type EditorBlock =
	| { id: string; type: "paragraph"; data: { text: string } }
	| { id: string; type: "header"; data: { text: string; level: number } };

export interface ContactSubmissionDocument {
	reference: string;
	slug: string;
	title: string;
	/** Editor.js document serialized as a JSON string (Saleor JSONString). */
	content: string;
}

function readTextField(formData: FormData, key: string): string | null {
	const value = formData.get(key);
	// File/Blob values are rejected: this form is text-only.
	return typeof value === "string" ? value.trim() : null;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#39;");
}

/** Fixed-width, sortable timestamp in IST: `2026-11-12 22:15`. */
export function formatContactTimestamp(date: Date): string {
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

export function parseContactSubmission(formData: FormData): ContactSubmissionParseResult {
	const fieldErrors: ContactFieldErrors = {};

	const name = readTextField(formData, "name");
	if (name === null || name.length < CONTACT_LIMITS.name.min) {
		fieldErrors.name = "Enter your name.";
	} else if (name.length > CONTACT_LIMITS.name.max) {
		fieldErrors.name = `Name must be ${CONTACT_LIMITS.name.max} characters or fewer.`;
	}

	const email = readTextField(formData, "email");
	if (email === null || email.length < CONTACT_LIMITS.email.min) {
		fieldErrors.email = "Enter your email address.";
	} else if (email.length > CONTACT_LIMITS.email.max) {
		fieldErrors.email = `Email must be ${CONTACT_LIMITS.email.max} characters or fewer.`;
	} else if (!EMAIL_PATTERN.test(email)) {
		fieldErrors.email = "Enter a valid email address.";
	}

	const subject = readTextField(formData, "subject");
	if (subject === null || subject.length < CONTACT_LIMITS.subject.min) {
		fieldErrors.subject = "Enter a subject.";
	} else if (subject.length > CONTACT_LIMITS.subject.max) {
		fieldErrors.subject = `Subject must be ${CONTACT_LIMITS.subject.max} characters or fewer.`;
	}

	const message = readTextField(formData, "message");
	if (message === null || message.length < CONTACT_LIMITS.message.min) {
		fieldErrors.message = `Enter at least ${CONTACT_LIMITS.message.min} characters.`;
	} else if (message.length > CONTACT_LIMITS.message.max) {
		fieldErrors.message = `Message must be ${CONTACT_LIMITS.message.max} characters or fewer.`;
	}

	if (Object.keys(fieldErrors).length > 0) {
		return { ok: false, fieldErrors };
	}

	return {
		ok: true,
		values: {
			name: name as string,
			email: email as string,
			subject: subject as string,
			message: message as string,
		},
	};
}

function paragraph(id: number, text: string): EditorBlock {
	return { id: `block-${id}`, type: "paragraph", data: { text: escapeHtml(text) } };
}

function header(id: number, text: string, level: number): EditorBlock {
	return { id: `block-${id}`, type: "header", data: { text: escapeHtml(text), level } };
}

/**
 * Build the title, slug and Editor.js content for one submission page.
 *
 * The title starts with a fixed-width timestamp because the Dashboard's Models
 * list sorts by title by default and has no created-date column. The slug is
 * unique and carries no personal data.
 */
export function buildContactSubmission({
	values,
	now = new Date(),
	reference,
}: {
	values: ContactFormValues;
	now?: Date;
	reference?: string;
}): ContactSubmissionDocument {
	const stamp = formatContactTimestamp(now);
	const compactStamp = stamp.replace(/[-: ]/g, "");
	const idSuffix = randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
	const submissionReference = reference ?? `CS-${compactStamp.slice(0, 8)}-${idSuffix}`;
	const slugSuffix = randomUUID().replace(/-/g, "").slice(0, 6);

	const blocks: EditorBlock[] = [
		header(1, "Contact submission", 2),
		paragraph(2, `Reference: ${submissionReference}`),
		paragraph(3, `Received: ${stamp} (Asia/Kolkata)`),
		paragraph(4, "Submitted from the storefront contact form."),
		header(5, "Name", 3),
		paragraph(6, values.name),
		header(7, "Email", 3),
		paragraph(8, values.email),
		header(9, "Subject", 3),
		paragraph(10, values.subject),
		header(11, "Message", 3),
	];

	const messageLines = values.message
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.slice(0, MAX_MESSAGE_BLOCKS);

	let blockId = 12;
	for (const line of messageLines) {
		blocks.push(paragraph(blockId++, line));
	}

	return {
		reference: submissionReference,
		slug: `contact-${compactStamp.toLowerCase()}-${slugSuffix}`,
		title: `${stamp} · ${submissionReference}`,
		content: JSON.stringify({
			time: now.getTime(),
			blocks,
			version: EDITOR_JS_VERSION,
		}),
	};
}
