/**
 * Effect adapter for keyless Gmail sending via Cloudflare Workers `oidc_tokens` + Google Cloud Workload Identity
 * Federation. Shares delegation claims and MIME formatting with `#gmail.ts`, while executing every HTTP call, clock
 * read, and random boundary through Effect's `HttpClient`, `Clock`, and `Random` services for deterministic testing.
 */
import { Array as Arr, Clock, Effect, Option, Random, Schema } from "effect"
import { Base64, Base64Url } from "effect/encoding"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import {
	type Address,
	delegationClaims,
	encodeHeaderWord,
	MIME_LINE_CHARACTERS,
	type OidcTokenBinding
} from "#gmail.ts"

export type { Address, OidcTokenBinding }

/** Keyless Gmail route for an Effect Worker, where the `oidc_tokens` binding may be absent outside Cloudflare. */
export type EffectGmailRoute = Readonly<{
	readonly oidc: Option.Option<OidcTokenBinding>
	readonly provider: string
	readonly account: string
}>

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

/** An email did not go out: a step of the keyless chain to Gmail failed, naming the step and error, never a token. */
export class GmailFailed extends Schema.TaggedError<
	GmailFailed,
	{ readonly brand: unique symbol }
>()("GmailFailed", { step: Schema.String, message: Schema.String }) {}

/**
 * Milliseconds in a second.
 *
 * @formatConstant an exact unit conversion
 */
const MILLIS_PER_SECOND = 1000

const Federated = Schema.Struct({ access_token: Schema.NonEmptyString })
const Signed = Schema.Struct({ signedJwt: Schema.NonEmptyString })
const Sent = Schema.Struct({ id: Schema.NonEmptyString })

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

/**
 * Sends one email as `from` to `to` through Gmail's API, keyless: Cloudflare `oidc_tokens` → Google STS → IAM
 * Credentials `signJwt` (acting as `from` with `gmail.send` alone) → Google OAuth2 → Gmail raw send.
 */
export const sendGmail = Effect.fn("email.gmail.send")(function* (
	route: EffectGmailRoute,
	from: Address,
	to: ReadonlyArray<Address>,
	message: GmailMessage,
	options?: GmailSendOptions
) {
	const client = yield* HttpClient.HttpClient
	const ok = HttpClient.filterStatusOk(client)
	const json = <S extends Schema.Top>(
		step: string,
		schema: S,
		request: HttpClientRequest.HttpClientRequest
	) =>
		ok.execute(request).pipe(
			Effect.flatMap(HttpClientResponse.schemaBodyJson(schema)),
			Effect.mapError((cause) => GmailFailed.make({ step, message: cause.message }))
		)
	const posted = (url: string, body: Record<string, unknown>) =>
		HttpClientRequest.post(url).pipe(
			HttpClientRequest.bodyText(JSON.stringify(body), "application/json")
		)
	const binding = yield* Effect.fromOption(route.oidc).pipe(
		Effect.mapError(() =>
			GmailFailed.make({
				step: "the OIDC token binding",
				message: "the Worker has no oidc_tokens binding"
			})
		)
	)
	const issued = yield* Effect.tryPromise({
		try: () => binding.getToken(),
		catch: (cause) =>
			GmailFailed.make({
				step: "the OIDC token binding",
				message: String(cause)
			})
	}).pipe(
		Effect.flatMap((token) =>
			Schema.decodeEffect(Schema.NonEmptyString)(token).pipe(
				Effect.mapError((cause) =>
					GmailFailed.make({ step: "the OIDC token binding", message: cause.message })
				)
			)
		)
	)
	const federated = yield* json(
		"Google's token service",
		Federated,
		posted("https://sts.googleapis.com/v1/token", {
			grantType: "urn:ietf:params:oauth:grant-type:token-exchange",
			audience: route.provider,
			scope: "https://www.googleapis.com/auth/cloud-platform",
			requestedTokenType: "urn:ietf:params:oauth:token-type:access_token",
			subjectToken: issued,
			subjectTokenType: "urn:ietf:params:oauth:token-type:jwt"
		})
	)
	const now = Math.floor((yield* Clock.currentTimeMillis) / MILLIS_PER_SECOND)
	const claims = JSON.stringify(delegationClaims(route.account, from, "send", now))
	const signed = yield* json(
		"the mail account's signature",
		Signed,
		HttpClientRequest.bearerToken(
			posted(
				`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${route.account}:signJwt`,
				{ payload: claims }
			),
			federated.access_token
		)
	)
	const sender = yield* json(
		"Google's OAuth endpoint",
		Federated,
		HttpClientRequest.post("https://oauth2.googleapis.com/token").pipe(
			HttpClientRequest.bodyUrlParams({
				grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
				assertion: signed.signedJwt
			})
		)
	)
	const drawn = yield* Random.nextIntBetween(0, Number.MAX_SAFE_INTEGER)
	const prefix = options?.boundaryPrefix ?? "mail"
	const raw = Base64Url.encode(mimeOf(from, to, message, `${prefix}-${String(drawn)}`))
	yield* json(
		"Gmail",
		Sent,
		HttpClientRequest.bearerToken(
			posted("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", { raw }),
			sender.access_token
		)
	)
})
