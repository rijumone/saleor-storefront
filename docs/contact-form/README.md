# Contact form

The contact page (`/pages/contact`) can render a message form. Each submission
is stored as one **unpublished page** of the `contact-submission` page type in
Saleor, so staff review submissions in the Dashboard's Models list. No email is
sent.

## Setup

The page needs two things in Saleor:

1. The `contact-submission` page type (the Dashboard tab for submissions).
2. Public metadata `contact_form=true` on the `contact` page (the render flag).

Run the idempotent setup script against the target Saleor instance:

```bash
node scripts/setup-contact-form.mjs
```

It reads `NEXT_PUBLIC_SALEOR_API_URL` (or `SALEOR_API_URL`) and
`SALEOR_APP_TOKEN` from the environment, falling back to `.env`. The token needs:

- `MANAGE_PAGES` — create submission pages and read/update page metadata.
- `MANAGE_PAGE_TYPES_AND_ATTRIBUTES` — create the page type if missing.

Overrides: `CONTACT_PAGE_SLUG` (default `contact`),
`CONTACT_PAGE_TYPE_SLUG` (default `contact-submission`),
`CONTACT_PAGE_TYPE_NAME` (default `Contact submissions`).

If the page itself does not exist, run `docs/contact-page/sync-contact-page.sh`
first.

## How a submission is stored

`submitContactForm` (`src/ui/components/contact/actions.ts`) validates the text
fields, resolves the page type by slug, and calls `pageCreate` with:

- `isPublished: false` — never visible to the storefront or public API.
- `title`: `2026-11-12 22:15 · CS-20261112-ABC123` — the date comes first
  because the Dashboard's Models list has no created-date column and sorts by
  title.
- `slug`: `contact-202611122215-abc123` — unique and free of personal data.
- `content`: a valid Editor.js document containing the reference, timestamp,
  name, email, subject and message.

The form is rendered only when the page has `contact_form=true`; the page route
also renders the not-found page for any page of the submission page type, so an
accidental publish does not expose submissions on the storefront.

## Reviewing submissions

Dashboard → **Models** (Pages) → **Contact submissions** tab.

The grid shows title, slug, published status and page type. Open a row to read
the message in the content editor. Bulk delete old rows with the list's delete
action.

## Limits

| Field   | Limit          |
| ------- | -------------- |
| name    | 1–100 chars    |
| email   | 3–254 chars    |
| subject | 1–150 chars    |
| message | 10–5,000 chars |

Limits are enforced in the browser (`maxLength`) and again in the Server Action.
Only text fields are accepted; `FormData` values that are not strings are
rejected.

## Known gaps

- **No spam protection yet.** There is no honeypot, time trap or rate limit, so a
  script can create many pages. Add those before promoting the form widely.
- **PII lives in page content.** That keeps review simple, but if a submission
  page is ever published, its content is exposed by the public `page`/`pages`
  queries. Do not publish the `Contact submissions` tab. Moving the PII to
  `privateMetadata` would make accidental publishing harmless.
- **No retention policy.** Submission pages stay until deleted. Add a cleanup
  job (for example `pageBulkDelete` for pages of this type older than N days).
- **No notification.** Staff must check the Dashboard tab; no email or webhook is
  sent for new submissions.

## Verification

1. `curl -s http://localhost:4297/in/pages/contact | grep "Send us a message"`
2. Submit the form in a browser; confirm the success card shows a `CS-…`
   reference.
3. Query the submission with an app token and confirm `isPublished: false` and
   `pageType.slug: contact-submission`:

```graphql
{
	pages(filter: { pageTypes: ["<page-type-id>"] }, first: 5) {
		edges {
			node {
				id
				title
				slug
				isPublished
				pageType {
					slug
				}
			}
		}
	}
}
```

4. Query the same slug through the public API (no token) and confirm it returns
   `null`.
