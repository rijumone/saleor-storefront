import { describe, expect, it } from "vitest";

import { isContactFormEnabled } from "./contact";
import { buildContactSubmission, formatContactTimestamp, parseContactSubmission } from "./contact-submission";

function validFormData(overrides: Record<string, string> = {}): FormData {
	const formData = new FormData();
	formData.set("name", "  Asha Rao  ");
	formData.set("email", "  asha@example.com ");
	formData.set("subject", "  Order help  ");
	formData.set("message", "  My order has not arrived yet.  ");
	for (const [key, value] of Object.entries(overrides)) {
		formData.set(key, value);
	}
	return formData;
}

describe("parseContactSubmission", () => {
	it("trims and returns the four text fields", () => {
		const result = parseContactSubmission(validFormData());

		expect(result).toEqual({
			ok: true,
			values: {
				name: "Asha Rao",
				email: "asha@example.com",
				subject: "Order help",
				message: "My order has not arrived yet.",
			},
		});
	});

	it("reports every missing field", () => {
		const result = parseContactSubmission(new FormData());

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(Object.keys(result.fieldErrors).sort()).toEqual(["email", "message", "name", "subject"]);
	});

	it("rejects an invalid email address", () => {
		const result = parseContactSubmission(validFormData({ email: "not-an-email" }));

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.fieldErrors.email).toBe("Enter a valid email address.");
	});

	it("enforces the length limits", () => {
		const result = parseContactSubmission(
			validFormData({ name: "x".repeat(101), subject: "y".repeat(151), message: "short" }),
		);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.fieldErrors.name).toContain("100");
		expect(result.fieldErrors.subject).toContain("150");
		expect(result.fieldErrors.message).toContain("10");
	});

	it("rejects file values because the form is text-only", () => {
		const formData = validFormData();
		formData.set("name", new Blob(["not text"]), "name.txt");

		const result = parseContactSubmission(formData);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.fieldErrors.name).toBe("Enter your name.");
	});
});

describe("formatContactTimestamp", () => {
	it("formats a sortable timestamp in IST", () => {
		expect(formatContactTimestamp(new Date("2026-11-12T16:45:00Z"))).toBe("2026-11-12 22:15");
	});
});

describe("buildContactSubmission", () => {
	const values = {
		name: "Asha Rao",
		email: "asha@example.com",
		subject: "Order help",
		message: "First line.\nSecond <b>line</b>.",
	};
	const now = new Date("2026-11-12T16:45:00Z");

	it("builds a sortable title, unique slug and reference", () => {
		const submission = buildContactSubmission({ values, now, reference: "CS-20261112-ABC123" });

		expect(submission.title).toBe("2026-11-12 22:15 · CS-20261112-ABC123");
		expect(submission.slug).toMatch(/^contact-202611122215-[a-z0-9]{6}$/);
		expect(submission.reference).toBe("CS-20261112-ABC123");
		expect(submission.slug.length).toBeLessThan(255);
		expect(submission.title.length).toBeLessThan(250);
	});

	it("creates valid Editor.js content with escaped text", () => {
		const submission = buildContactSubmission({ values, now, reference: "CS-20261112-ABC123" });
		const document = JSON.parse(submission.content) as {
			time: number;
			version: string;
			blocks: Array<{ id: string; type: string; data: { text: string; level?: number } }>;
		};

		expect(document.time).toBe(now.getTime());
		expect(document.version).toBe("2.28.2");
		expect(document.blocks[0]).toMatchObject({ type: "header", data: { level: 2 } });

		const texts = document.blocks.map((block) => block.data.text);
		expect(texts).toContain("Asha Rao");
		expect(texts).toContain("First line.");
		expect(texts).toContain("Second &lt;b&gt;line&lt;/b&gt;.");
		expect(texts).toContain("Submitted from the storefront contact form.");

		const ids = document.blocks.map((block) => block.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it("generates a reference when one is not supplied", () => {
		const submission = buildContactSubmission({ values, now });

		expect(submission.reference).toMatch(/^CS-20261112-[A-F0-9]{6}$/);
	});
});

describe("isContactFormEnabled", () => {
	it("is true only for the exact flag", () => {
		expect(isContactFormEnabled([{ key: "contact_form", value: "true" }])).toBe(true);
		expect(isContactFormEnabled([{ key: "contact_form", value: "false" }])).toBe(false);
		expect(isContactFormEnabled([{ key: "other", value: "true" }])).toBe(false);
		expect(isContactFormEnabled([])).toBe(false);
		expect(isContactFormEnabled(null)).toBe(false);
	});
});
