/** Cloudflare holds the credentials. A binding can only issue an authenticated fetch. */
export interface GmailBinding {
	fetch(url: string, init: RequestInit): Promise<Response>
}

export interface GmailRoute {
	readonly send: GmailBinding
	readonly metadata: GmailBinding
}

/** The visible From or recipient address. The managed binding selects the Workspace mailbox. */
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

const gmail = "https://gmail.googleapis.com/gmail/v1/users/me"

/** Never follow redirects, retry an uncertain send or include provider response text in an error. */
const request = async (binding: GmailBinding, path: string, init: RequestInit): Promise<Record<string, unknown>> => {
	const response = await binding.fetch(gmail + path, { ...init, redirect: "manual" })
	if (!response.ok) throw new Error("Gmail request refused")
	const body: unknown = await response.json()
	if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Invalid Gmail response")
	return body as Record<string, unknown>
}

export const sendRaw = async (binding: GmailBinding, raw: string, threadId?: string) => {
	const sent = await request(binding, "/messages/send", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ raw, threadId })
	})
	return {
		id: requireString(sent["id"], "message id"),
		threadId: requireString(sent["threadId"], "thread id")
	}
}

/** Only headers used for threading are requested from the metadata binding. */
export const readGmailThread = async (
	binding: GmailBinding,
	threadId: string
): Promise<Readonly<{ readonly subject: string; readonly ids: ReadonlyArray<string> }>> => {
	if (!threadId || threadId === "." || threadId === "..") throw new Error("Invalid Gmail thread")
	const thread = await request(binding,
		`/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=Message-ID&metadataHeaders=Subject`,
		{ method: "GET" }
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
		throw new Error("Gmail thread has no messages")
	}
	return { subject: headerOf(first, "Subject"), ids }
}

export const sendGmailMessage = (binding: GmailBinding, mail: GmailMail, threadId?: string) =>
	sendRaw(binding, encodeBase64Url(textEncoder.encode(buildMime(mail))), threadId)
