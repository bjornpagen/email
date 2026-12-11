/**
 * Keyless Gmail API client for Cloudflare Workers (`oidc_tokens` binding) + Google Cloud Workload Identity
 * Federation (RFC 8693 STS token exchange → IAM Credentials `signJwt` → OAuth2 `jwt-bearer` → Gmail REST API).
 *
 * Pure Web-standard APIs (`fetch`, `crypto.getRandomValues`, `TextEncoder`, `btoa`, `URLSearchParams`): zero Node
 * dependencies, works identically across Cloudflare Workers (`workerd`), Node 26+, macOS, and Linux.
 */

/** A Cloudflare Workers `oidc_tokens` binding: mints a short-lived JWT for one configured audience. */
export interface OidcTokenBinding {
	readonly getToken: () => Promise<string>
}

/** Workload Identity Federation route used to mint a Gmail domain-wide delegation token without static keys. */
export interface GmailRoute {
	readonly oidc: OidcTokenBinding
	readonly provider: string
	readonly account: string
}

/**
 * A bare email address (`local@domain`): Gmail domain-wide delegation impersonates the mailbox named in the
 * assertion's `sub`, and Google's OAuth endpoint refuses addresses carrying display names.
 */
export type Address = `${string}@${string}`

/** A file carried in a MIME message: an attachment, or an inline part referenced by an HTML `cid:` URL. */
export interface GmailPart {
	readonly filename: string
	/** Full Content-Type header value, including parameters (e.g. `text/calendar; method=REQUEST`). */
	readonly type: string
	readonly content: Uint8Array | string
	/** Present for inline parts: the Content-ID referenced by an HTML `cid:` URL. */
	readonly cid?: string
}

/** An outbound email message rendered into RFC 5322 / RFC 2045 MIME for Gmail's raw `messages.send` endpoint. */
export interface GmailMail {
	readonly from: string
	readonly to: string | readonly string[]
	readonly subject: string
	readonly text: string
	readonly html: string
	/** Message-ID without angle brackets; a random one is generated when absent. */
	readonly messageId?: string
	/**
	 * Thread ancestors as Gmail-assigned Message-IDs, oldest first: `References` lists all of them and `In-Reply-To`
	 * names the last.
	 */
	readonly references?: readonly string[]
	readonly parts?: readonly GmailPart[]
	readonly headers?: Readonly<Record<string, string>>
	readonly boundaryPrefix?: string
}

/** Options for sending a Gmail message through {@link sendGmailMessage}. */
export interface SendGmailOptions {
	/** Mailbox to impersonate in the delegation JWT `sub` claim; defaults to `mail.from`. */
	readonly sender?: string
	/** Existing Gmail thread ID to append the message into. */
	readonly threadId?: string
	/** Custom `fetch` implementation; defaults to `globalThis.fetch`. */
	readonly fetch?: typeof globalThis.fetch
}

/**
 * Maximum lifetime of a Google JWT-bearer assertion past `iat` (seconds).
 *
 * @limitKind published
 * @owner Google OAuth 2.0 for server-to-server applications
 * @unit seconds
 * @scope one signed assertion exchanged at oauth2.googleapis.com/token
 * @constraint hard quota
 * @source https://developers.google.com/identity/protocols/oauth2/service-account#jwt-auth
 * @quote This value has a maximum of 1 hour after the issued time.
 * @verified 2026-12-03
 */
export const ASSERTION_MAX_SECONDS = 3600

/**
 * Longest base64 body line permitted by RFC 2045.
 *
 * @limitKind published
 * @owner RFC 2045, MIME Part One
 * @unit characters
 * @scope one line of one base64-encoded MIME part
 * @constraint protocol constant
 * @source https://www.rfc-editor.org/rfc/rfc2045#section-6.8
 * @quote The encoded output stream must be represented in lines of no more than 76 characters each.
 * @verified 2026-12-07
 */
export const MIME_LINE_CHARACTERS = 76

/** Gmail OAuth2 scopes granted to a domain-wide delegation service account. */
export const GMAIL_SCOPES = {
	send: "https://www.googleapis.com/auth/gmail.send",
	metadata: "https://www.googleapis.com/auth/gmail.metadata",
	readonly: "https://www.googleapis.com/auth/gmail.readonly"
} as const

/**
 * Valid Gmail delegation scope grants. `gmail.metadata` is never combined with another Gmail scope: a token carrying
 * `gmail.metadata` is restricted to metadata-only access, causing Gmail to reject `q` and `format=full` even when
 * `gmail.readonly` is also present.
 */
export const GMAIL_GRANTS = {
	send: [GMAIL_SCOPES.send],
	metadata: [GMAIL_SCOPES.metadata],
	read: [GMAIL_SCOPES.readonly],
	readAndSend: [GMAIL_SCOPES.readonly, GMAIL_SCOPES.send]
} as const satisfies Record<string, readonly [string, ...string[]]>

export type GmailGrant = keyof typeof GMAIL_GRANTS

/** Builds the JWT-bearer claim set for domain-wide delegation as `sender` with `grant`'s scopes. */
export const delegationClaims = (
	serviceAccount: string,
	sender: string,
	grant: GmailGrant,
	nowSeconds: number
) => ({
	iss: serviceAccount,
	sub: sender,
	scope: GMAIL_GRANTS[grant].join(" "),
	aud: "https://oauth2.googleapis.com/token",
	iat: nowSeconds,
	exp: nowSeconds + ASSERTION_MAX_SECONDS
})

const textEncoder = new TextEncoder()

/** Encodes raw bytes as standard Base64 without relying on Node's `Buffer`. */
export const encodeBase64 = (bytes: Uint8Array): string => {
	let binary = ""
	const chunkSize = 0x8000
	for (let offset = 0; offset < bytes.length; offset += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize))
	}
	return btoa(binary)
}

/** Encodes raw bytes as unpadded Base64URL (RFC 4648 section 5), as Gmail's `raw` field requires. */
export const encodeBase64Url = (bytes: Uint8Array): string =>
	encodeBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")

/** Whether `text` consists solely of printable US-ASCII characters (`0x20`–`0x7e`). */
const isPrintableAscii = (text: string): boolean => {
	for (let i = 0; i < text.length; i++) {
		const code = text.charCodeAt(i)
		if (code < 0x20 || code > 0x7e) {
			return false
		}
	}
	return true
}

/** Encodes a header value as RFC 2047 UTF-8 Base64 when it contains non-printable or non-ASCII characters. */
export const encodeHeaderWord = (text: string): string =>
	isPrintableAscii(text) ? text : `=?UTF-8?B?${encodeBase64(textEncoder.encode(text))}?=`

/** Wraps Base64-encoded content into CRLF-delimited lines of at most {@link MIME_LINE_CHARACTERS} characters. */
export const encodeBase64Lines = (content: Uint8Array | string): string => {
	const raw = encodeBase64(typeof content === "string" ? textEncoder.encode(content) : content)
	if (raw.length === 0) {
		return ""
	}
	const lines: string[] = []
	for (let offset = 0; offset < raw.length; offset += MIME_LINE_CHARACTERS) {
		lines.push(raw.slice(offset, offset + MIME_LINE_CHARACTERS))
	}
	return lines.join("\r\n")
}

const randomHex = (byteCount: number): string => {
	const bytes = new Uint8Array(byteCount)
	crypto.getRandomValues(bytes)
	let hex = ""
	for (const byte of bytes) {
		hex += byte.toString(16).padStart(2, "0")
	}
	return hex
}

const domainOf = (address: string): string => {
	const at = address.indexOf("@")
	if (at === -1) {
		return "localhost"
	}
	const after = address.slice(at + 1)
	let end = after.length
	for (let i = 0; i < after.length; i++) {
		const ch = after[i]
		if (ch === ">" || ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
			end = i
			break
		}
	}
	const domain = after.slice(0, end)
	return domain === "" ? "localhost" : domain
}

/** Builds a complete RFC 5322 / MIME message (text + html, plus optional inline `cid:` parts and attachments). */
export const buildMime = (mail: GmailMail): string => {
	const prefix = mail.boundaryPrefix ?? "mail"
	const nextBoundary = () => `${prefix}-${randomHex(12)}`
	const multipart = (kind: string, parts: readonly string[]) => {
		const boundary = nextBoundary()
		return {
			type: `multipart/${kind}; boundary="${boundary}"`,
			body: `${parts.map((part) => `--${boundary}\r\n${part}`).join("")}--${boundary}--\r\n`
		}
	}
	const leaf = (type: string, body: Uint8Array | string, extra: readonly string[] = []) =>
		[
			`Content-Type: ${type}`,
			"Content-Transfer-Encoding: base64",
			...extra,
			"",
			`${encodeBase64Lines(body)}\r\n`
		].join("\r\n")

	const alternative = multipart("alternative", [
		leaf("text/plain; charset=utf-8", mail.text),
		leaf("text/html; charset=utf-8", mail.html)
	])
	const inlineParts = (mail.parts ?? []).filter((part) => part.cid !== undefined)
	const attachedParts = (mail.parts ?? []).filter((part) => part.cid === undefined)
	const nest = (mp: Readonly<{ readonly type: string; readonly body: string }>) =>
		`Content-Type: ${mp.type}\r\n\r\n${mp.body}`
	const related =
		inlineParts.length === 0
			? alternative
			: multipart("related", [
					nest(alternative),
					...inlineParts.map((part) =>
						leaf(part.type, part.content, [
							`Content-ID: <${part.cid ?? ""}>`,
							`Content-Disposition: inline; filename="${part.filename}"`
						])
					)
				])
	const top =
		attachedParts.length === 0
			? related
			: multipart("mixed", [
					nest(related),
					...attachedParts.map((part) =>
						leaf(part.type, part.content, [`Content-Disposition: attachment; filename="${part.filename}"`])
					)
				])
	const id = mail.messageId ?? `${randomHex(16)}@${domainOf(mail.from)}`
	const toHeader = typeof mail.to === "string" ? mail.to : mail.to.join(", ")
	const lastRef =
		mail.references !== undefined && mail.references.length > 0
			? mail.references[mail.references.length - 1]
			: undefined
	const headers = [
		`From: ${mail.from}`,
		`To: ${toHeader}`,
		`Subject: ${encodeHeaderWord(mail.subject)}`,
		`Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
		`Message-ID: <${id}>`,
		...(lastRef !== undefined && mail.references !== undefined
			? [
					`In-Reply-To: <${lastRef}>`,
					`References: ${mail.references.map((ref) => `<${ref}>`).join(" ")}`
				]
			: []),
		"MIME-Version: 1.0",
		...Object.entries(mail.headers ?? {}).map(([key, value]) => `${key}: ${value}`),
		`Content-Type: ${top.type}`
	]
	return `${headers.join("\r\n")}\r\n\r\n${top.body}`
}

const requireString = (value: unknown, what: string): string => {
	if (typeof value !== "string" || value === "") {
		throw new Error(`no ${what} in the response`)
	}
	return value
}

const postJsonOrForm = async (
	fetchImpl: typeof globalThis.fetch,
	url: string,
	init: Readonly<{
		readonly form?: Readonly<Record<string, string>>
		readonly json?: unknown
		readonly bearer?: string
	}>
): Promise<Record<string, unknown>> => {
	const headers: Record<string, string> = {
		"content-type":
			init.form !== undefined ? "application/x-www-form-urlencoded" : "application/json"
	}
	if (init.bearer !== undefined) {
		headers["authorization"] = `Bearer ${init.bearer}`
	}
	const res = await fetchImpl(url, {
		method: "POST",
		headers,
		body: init.form !== undefined ? new URLSearchParams(init.form).toString() : JSON.stringify(init.json)
	})
	const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
	// Errors name only the endpoint and Google's error payload, never a token.
	if (!res.ok) {
		const parsed = new URL(url)
		throw new Error(`${parsed.host}${parsed.pathname}: ${res.status} ${JSON.stringify(body["error"] ?? body)}`)
	}
	return body
}

const getJson = async (
	fetchImpl: typeof globalThis.fetch,
	url: string,
	bearer: string
): Promise<Record<string, unknown>> => {
	const res = await fetchImpl(url, { headers: { authorization: `Bearer ${bearer}` } })
	const body = (await res.json().catch(() => ({}))) as Record<string, unknown>
	if (!res.ok) {
		const parsed = new URL(url)
		throw new Error(`${parsed.host}${parsed.pathname}: ${res.status} ${JSON.stringify(body["error"] ?? body)}`)
	}
	return body
}

/** Mints a short-lived Gmail OAuth2 access token acting as `sender` with `grant`'s scopes via Google WIF. */
export const mintGmailToken = async (
	route: GmailRoute,
	sender: string,
	grant: GmailGrant,
	fetchImpl: typeof globalThis.fetch = globalThis.fetch
): Promise<string> => {
	const subject = await route.oidc.getToken()
	if (typeof subject !== "string" || subject === "") {
		throw new Error("OIDC token binding returned an empty token")
	}
	const sts = await postJsonOrForm(fetchImpl, "https://sts.googleapis.com/v1/token", {
		json: {
			grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
			audience: route.provider,
			scope: "https://www.googleapis.com/auth/cloud-platform",
			requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
			subjectToken: subject,
			subjectTokenType: "urn:ietf:params:oauth:token-type:jwt"
		}
	})
	const federated = requireString(sts["access_token"], "federated token")
	const nowSeconds = Math.floor(Date.now() / 1000)
	const signed = await postJsonOrForm(
		fetchImpl,
		`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${route.account}:signJwt`,
		{
			bearer: federated,
			json: {
				payload: JSON.stringify(delegationClaims(route.account, sender, grant, nowSeconds))
			}
		}
	)
	const token = await postJsonOrForm(fetchImpl, "https://oauth2.googleapis.com/token", {
		form: {
			grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
			assertion: requireString(signed["signedJwt"], "signed jwt")
		}
	})
	return requireString(token["access_token"], "access token")
}

/** Sends a MIME message through Gmail (`users.messages.send`), returning Gmail's assigned message and thread IDs. */
export const sendGmailMessage = async (
	route: GmailRoute,
	mail: GmailMail,
	options?: SendGmailOptions
): Promise<Readonly<{ readonly id: string; readonly threadId: string }>> => {
	const fetchImpl = options?.fetch ?? globalThis.fetch
	const sender = options?.sender ?? mail.from
	const raw = encodeBase64Url(textEncoder.encode(buildMime(mail)))
	const payload = options?.threadId !== undefined ? { raw, threadId: options.threadId } : { raw }
	const sent = await postJsonOrForm(
		fetchImpl,
		"https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
		{
			bearer: await mintGmailToken(route, sender, "send", fetchImpl),
			json: payload
		}
	)
	return {
		id: requireString(sent["id"], "message id"),
		threadId: requireString(sent["threadId"], "thread id")
	}
}

/**
 * Reads a Gmail thread's metadata headers (`Subject` of the first message and every message's `Message-ID`, oldest
 * first) under `gmail.metadata` scope alone (never reads message bodies).
 */
export const readGmailThread = async (
	route: GmailRoute,
	sender: string,
	threadId: string,
	fetchImpl: typeof globalThis.fetch = globalThis.fetch
): Promise<Readonly<{ readonly subject: string; readonly ids: ReadonlyArray<string> }>> => {
	const thread = await getJson(
		fetchImpl,
		`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=Subject`,
		await mintGmailToken(route, sender, "metadata", fetchImpl)
	)
	const messages = Array.isArray(thread["messages"])
		? (thread["messages"] as Array<{
				readonly payload?: {
					readonly headers?: ReadonlyArray<{ readonly name?: string; readonly value?: string }>
				}
			}>)
		: []
	const headerOf = (msg: (typeof messages)[number], name: string): string =>
		msg.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? ""
	const stripAngles = (id: string): string =>
		id.startsWith("<") && id.endsWith(">") ? id.slice(1, -1) : id
	const ids = messages
		.map((msg) => stripAngles(headerOf(msg, "Message-ID")))
		.filter((id) => id !== "")
	const first = messages[0]
	if (first === undefined || ids.length === 0) {
		throw new Error(`thread ${threadId} has no messages`)
	}
	return { subject: headerOf(first, "Subject"), ids }
}
