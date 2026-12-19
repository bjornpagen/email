/** Effect mail delivery keeps MIME generation deterministic and delegates authentication to Cloudflare. */
import { Array as Arr, Effect, Option, Random, Schema } from "effect"
import { Base64, Base64Url } from "effect/encoding"
import { type Address, encodeHeaderWord, type GmailBinding, MIME_LINE_CHARACTERS, sendRaw } from "#gmail.ts"

export type { Address, GmailBinding }
export type EffectGmailRoute = Option.Option<GmailBinding>

/** One multipart/alternative email: subject, HTML body, and plain-text body. */
export type GmailMessage = Readonly<{
	readonly subject: string
	readonly html: string
	readonly text: string
}>

/** Optional parameters for {@link sendGmail}. */
export type GmailSendOptions = Readonly<{
	readonly boundaryPrefix?: string
}>

/** An email did not go out: keep the failure category without logging provider payloads. */
export class GmailFailed extends Schema.TaggedError<
	GmailFailed,
	{ readonly brand: unique symbol }
>()("GmailFailed", { step: Schema.String, message: Schema.String }) {}

const mimeLines = (text: string): string =>
	Arr.join(
		Arr.map(
			Arr.chunksOf(Arr.fromIterable(Base64.encode(text)), MIME_LINE_CHARACTERS),
			Arr.join("")
		),
		"\r\n"
	)

const mimeOf = (
	from: Address,
	to: ReadonlyArray<Address>,
	message: GmailMessage,
	boundary: string
): string =>
	Arr.join(
		[
			`From: ${from}`,
			`To: ${Arr.join(to, ", ")}`,
			`Subject: ${encodeHeaderWord(message.subject)}`,
			"MIME-Version: 1.0",
			`Content-Type: multipart/alternative; boundary="${boundary}"`,
			"",
			`--${boundary}`,
			"Content-Type: text/plain; charset=utf-8",
			"Content-Transfer-Encoding: base64",
			"",
			mimeLines(message.text),
			`--${boundary}`,
			"Content-Type: text/html; charset=utf-8",
			"Content-Transfer-Encoding: base64",
			"",
			mimeLines(message.html),
			`--${boundary}--`,
			""
		],
		"\r\n"
	)

export const sendGmail = Effect.fn("email.gmail.send")(function* (
	route: EffectGmailRoute,
	from: Address,
	to: ReadonlyArray<Address>,
	message: GmailMessage,
	options?: GmailSendOptions
) {
	const binding = yield* Effect.fromOption(route).pipe(
		Effect.mapError(() => GmailFailed.make({ step: "binding", message: "Gmail is unavailable" }))
	)
	const drawn = yield* Random.nextIntBetween(0, Number.MAX_SAFE_INTEGER)
	const prefix = options?.boundaryPrefix ?? "mail"
	const raw = Base64Url.encode(mimeOf(from, to, message, `${prefix}-${String(drawn)}`))
	yield* Effect.tryPromise({
		try: () => sendRaw(binding, raw),
		catch: () => GmailFailed.make({ step: "Gmail", message: "Delivery unconfirmed" })
	})
})
