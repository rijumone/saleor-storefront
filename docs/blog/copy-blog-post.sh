#!/usr/bin/env bash
#
# Copy one blog post (a Saleor page) from a source Saleor to a target Saleor, by slug.
#
#   ./docs/blog/copy-blog-post.sh <slug>           # dry run: shows what would be written
#   ./docs/blog/copy-blog-post.sh <slug> --apply   # writes to the target
#
# Typical use, from the repo root (.env.prod holds TARGET_API and TARGET_TOKEN and
# is gitignored; the values are never printed):
#
#   ( set -a; . ./.env.prod; set +a
#     export SOURCE_API=http://localhost:8000/graphql/
#     export SOURCE_TOKEN="$(grep '^SALEOR_APP_TOKEN=' .env | cut -d= -f2)"
#     ./docs/blog/copy-blog-post.sh <slug> )
#
# Copies: title, slug, content, SEO title/description, published state and date,
# public metadata, and the Blog attributes (Author, and Cover image, which is
# downloaded from the source and uploaded to the target). Creates the page if the
# slug is missing on the target, otherwise updates it.
#
# Env:
#   SOURCE_API    e.g. http://localhost:8000/graphql/
#   SOURCE_TOKEN  token that can read the page (MANAGE_PAGES to read unpublished ones)
#   TARGET_API    e.g. https://<prod-saleor>/graphql/
#   TARGET_TOKEN  token with MANAGE_PAGES on the target
#   TARGET_SLUG   optional: write under a different slug (default: same slug)
#
# The target must already have the Blog model type: run
# docs/blog/setup-blog-model-type.sh against it first.

set -euo pipefail

SLUG="${1:?Usage: $0 <slug> [--apply]}"
APPLY="${2:-}"
TARGET_SLUG="${TARGET_SLUG:-$SLUG}"
: "${SOURCE_API:?}" "${SOURCE_TOKEN:?}" "${TARGET_API:?}" "${TARGET_TOKEN:?}"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

gql() { # api token  (payload on stdin)
	curl -sS "$1" -H "Authorization: Bearer $2" -H "Content-Type: application/json" -d @-
}

check() { # response  -> fail on GraphQL or mutation errors
	if ! jq -e '((.errors // []) | length) == 0 and .data != null
		and ([.data | .. | objects | .errors? // empty | .[]] | length) == 0' >/dev/null 2>&1 <<<"$1"; then
		echo "Request failed:" >&2
		jq . <<<"$1" >&2 2>/dev/null || printf '%s\n' "$1" >&2
		exit 1
	fi
}

# 1. Read the source page.
SRC=$(jq -n --arg slug "$SLUG" '{query: "query($slug:String!){ page(slug:$slug){ slug title seoTitle seoDescription isPublished publishedAt content pageType { slug } metadata { key value } cover: assignedAttribute(slug:\"blog-cover-image\"){ ... on AssignedFileAttribute { value { url contentType } } } author: assignedAttribute(slug:\"blog-author\"){ ... on AssignedPlainTextAttribute { value } } } }", variables: {slug: $slug}}' | gql "$SOURCE_API" "$SOURCE_TOKEN")
check "$SRC"
jq -e '.data.page != null' >/dev/null <<<"$SRC" || { echo "No page \"$SLUG\" on the source." >&2; exit 1; }
PAGE=$(jq '.data.page' <<<"$SRC")

# 2. Resolve the Blog type, its attributes and any existing page on the target.
TGT=$(jq -n --arg slug "$TARGET_SLUG" '{query: "query($slug:String!){ pageTypes(first:1, filter:{slugs:[\"blog\"]}){ edges { node { id } } } cover: attribute(slug:\"blog-cover-image\"){ id } author: attribute(slug:\"blog-author\"){ id } page(slug:$slug){ id pageType { slug } } }", variables: {slug: $slug}}' | gql "$TARGET_API" "$TARGET_TOKEN")
check "$TGT"
TYPE_ID=$(jq -r '.data.pageTypes.edges[0].node.id // empty' <<<"$TGT")
COVER_ATTR=$(jq -r '.data.cover.id // empty' <<<"$TGT")
AUTHOR_ATTR=$(jq -r '.data.author.id // empty' <<<"$TGT")
EXISTING_ID=$(jq -r '.data.page.id // empty' <<<"$TGT")
[[ -n "$TYPE_ID" && -n "$COVER_ATTR" && -n "$AUTHOR_ATTR" ]] || {
	echo "The target has no Blog model type or attributes. Run docs/blog/setup-blog-model-type.sh against it first." >&2
	exit 1
}
if [[ -n "$EXISTING_ID" && "$(jq -r '.data.page.pageType.slug' <<<"$TGT")" != "blog" ]]; then
	echo "\"$TARGET_SLUG\" already exists on the target with a different model type; Saleor cannot change it. Aborting." >&2
	exit 1
fi

COVER_URL=$(jq -r '.cover.value.url // empty' <<<"$PAGE")
AUTHOR=$(jq -r '.author.value // empty' <<<"$PAGE")

echo "Source : $SOURCE_API"
echo "Target : $TARGET_API"
echo "Page   : $SLUG -> $TARGET_SLUG  ($([[ -n "$EXISTING_ID" ]] && echo "update $EXISTING_ID" || echo "create"))"
jq -r '"Title  : \(.title)\nSEO    : \(.seoTitle // "-") | \(.seoDescription // "-")\nPublish: \(.isPublished) at \(.publishedAt // "-")\nBlocks : \(.content | fromjson | .blocks | length)\nMeta   : \([.metadata[] | "\(.key)=\(.value)"] | join(", "))"' <<<"$PAGE"
echo "Author : ${AUTHOR:--}"
echo "Cover  : ${COVER_URL:--}"

if [[ "$APPLY" != "--apply" ]]; then
	echo
	echo "Dry run: nothing written. Re-run with --apply to copy."
	exit 0
fi

# 3. Re-upload the cover: source file URLs do not exist on the target.
ATTRS=$(jq -n --arg id "$AUTHOR_ATTR" --arg v "$AUTHOR" 'if $v == "" then [] else [{id: $id, plainText: $v}] end')
if [[ -n "$COVER_URL" ]]; then
	CT=$(jq -r '.cover.value.contentType // "application/octet-stream"' <<<"$PAGE")
	NAME=$(basename "${COVER_URL%%\?*}")
	curl -sSf -o "$TMP/$NAME" "$COVER_URL"
	UP=$(curl -sS "$TARGET_API" -H "Authorization: Bearer $TARGET_TOKEN" \
		-F 'operations={"query":"mutation($f: Upload!){ fileUpload(file:$f){ uploadedFile { url contentType } errors { field message } } }","variables":{"f":null}}' \
		-F 'map={"0":["variables.f"]}' -F "0=@$TMP/$NAME;type=$CT")
	check "$UP"
	ATTRS=$(jq -c --arg id "$COVER_ATTR" --argjson up "$(jq '.data.fileUpload.uploadedFile' <<<"$UP")" \
		'. + [{id: $id, file: $up.url, contentType: $up.contentType}]' <<<"$ATTRS")
	echo "Uploaded cover -> $(jq -r '.data.fileUpload.uploadedFile.url' <<<"$UP")"
fi

# 4. Create or update the page.
INPUT=$(jq -c --argjson attrs "$ATTRS" --arg slug "$TARGET_SLUG" '{
	slug: $slug, title, content, isPublished, publishedAt,
	seo: {title: .seoTitle, description: .seoDescription},
	attributes: $attrs
}' <<<"$PAGE")

if [[ -n "$EXISTING_ID" ]]; then
	RES=$(jq -n --arg id "$EXISTING_ID" --argjson i "$INPUT" '{query: "mutation($id:ID!,$i:PageInput!){ pageUpdate(id:$id, input:$i){ page { id slug isPublished } errors { field message code } } }", variables: {id: $id, i: $i}}' | gql "$TARGET_API" "$TARGET_TOKEN")
	check "$RES"; PAGE_ID="$EXISTING_ID"; echo "pageUpdate $TARGET_SLUG ($PAGE_ID)"
else
	RES=$(jq -n --arg type "$TYPE_ID" --argjson i "$INPUT" '{query: "mutation($i:PageCreateInput!){ pageCreate(input:$i){ page { id slug isPublished } errors { field message code } } }", variables: {i: ($i + {pageType: $type})}}' | gql "$TARGET_API" "$TARGET_TOKEN")
	check "$RES"; PAGE_ID=$(jq -r '.data.pageCreate.page.id' <<<"$RES"); echo "pageCreate $TARGET_SLUG ($PAGE_ID)"
fi

# 5. Public metadata, if any.
if [[ "$(jq '.metadata | length' <<<"$PAGE")" -gt 0 ]]; then
	RES=$(jq -n --arg id "$PAGE_ID" --argjson md "$(jq '[.metadata[] | {key, value}]' <<<"$PAGE")" '{query: "mutation($id:ID!,$md:[MetadataInput!]!){ updateMetadata(id:$id, input:$md){ errors { field message } } }", variables: {id: $id, md: $md}}' | gql "$TARGET_API" "$TARGET_TOKEN")
	check "$RES"; echo "metadata copied"
fi

echo "Done."
