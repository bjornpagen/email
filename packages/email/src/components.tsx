import {
	Body,
	Button as EmailButton,
	Container,
	Head,
	Heading,
	Hr,
	Html,
	Preview,
	Section as EmailSection,
	Text
} from "@react-email/components"
import type { CSSProperties, ReactNode } from "react"
import { columnWidth, dark, font, light, type Palette, radius, size, space, type Tone } from "#theme.ts"

/**
 * The dark scheme as one stylesheet over the components' class names. Every component also carries its light look
 * inline, which a client that strips `<style>` (Gmail's web client, at times) still shows; `!important` lets the
 * media query win over those inline styles where the client honors it. React Email's `Body` copies its style onto the
 * cell of a table it wraps the content in, a cell with no class, so the page's rule names that cell by its place.
 */
const schemeCss = (palette: Palette) => `
@media (prefers-color-scheme: dark) {
.bp-body, .bp-body > table > tbody > tr > td, .bp-page { background-color: ${palette.page} !important; color: ${palette.text} !important; }
.bp-text { color: ${palette.text} !important; }
.bp-muted { color: ${palette.muted} !important; }
.bp-rule { border-color: ${palette.rule} !important; }
.bp-card { background-color: ${palette.surface} !important; border-color: ${palette.rule} !important; }
.bp-button { background-color: ${palette.link} !important; color: ${palette.linkText} !important; }
.bp-alert { background-color: ${palette.alertWash} !important; border-color: ${palette.alert} !important; }
.bp-notice { background-color: ${palette.noticeWash} !important; border-color: ${palette.notice} !important; }
.bp-success { background-color: ${palette.successWash} !important; border-color: ${palette.success} !important; }
}`

/**
 * The classes of the controls an email draws from plain elements rather than components: a choice to tap (a label, a
 * link or a button), the same choice set off as the action, a text field, a framed image, an inline link, a muted run of
 * text, a finished line and a box to press. An email whose mechanism needs the element itself (a label tied to a
 * hidden radio, a form's input) names one of these on it and adds no look of its own.
 */
export const controls = {
	choice: "bp-choice",
	action: "bp-action",
	field: "bp-field",
	frame: "bp-frame",
	link: "bp-link",
	muted: "bp-muted",
	done: "bp-done",
	box: "bp-box"
} as const

const controlsCss = (palette: Palette) =>
	`.bp-choice{display:inline-block;margin:0 ${space.sm} ${space.sm} 0;padding:${space.md} ${space.lg};border:1px solid ${palette.rule};border-radius:${radius};background-color:${palette.page};color:${palette.text};font-family:${font.sans};font-size:${size.body};font-weight:600;text-align:center;text-decoration:none;cursor:pointer}` +
	`.bp-action{background-color:${palette.link};border-color:${palette.link};color:${palette.linkText}}` +
	`.bp-field{padding:${space.sm};border:1px solid ${palette.rule};border-radius:${radius};background-color:${palette.page};color:${palette.text};font-family:${font.sans};font-size:${size.field};box-sizing:border-box}` +
	`.bp-frame{display:block;margin:${space.xs} 0;border-radius:${radius}}` +
	`.bp-link{color:${palette.link};font-weight:600}` +
	`.bp-muted{color:${palette.muted}}` +
	`.bp-done{color:${palette.success};font-weight:600}` +
	`.bp-box{padding:${space.lg};border:1px solid ${palette.rule};border-radius:${radius};background-color:${palette.surface};text-align:center}`

const pickedDeclarations = (palette: Palette) =>
	`{background-color:${palette.link} !important;border-color:${palette.link} !important;color:${palette.linkText} !important}`

/**
 * The rules that draw a choice as picked, in light and dark, for the selector an email's mechanism picks it by (a
 * label after a checked radio, say): the action's colors.
 */
export const picked = (selector: string) =>
	`${selector}${pickedDeclarations(light)}@media (prefers-color-scheme: dark){${selector}${pickedDeclarations(dark)}}`

const bodyStyle: CSSProperties = {
	margin: "0",
	padding: "0",
	backgroundColor: light.page,
	color: light.text,
	fontFamily: font.sans,
	fontSize: size.body,
	lineHeight: size.lineHeight,
	WebkitTextSizeAdjust: "100%"
}

const pageStyle: CSSProperties = {
	maxWidth: columnWidth,
	margin: "0 auto",
	padding: `${space.xl} ${space.lg}`,
	backgroundColor: light.page
}

const textStyle: CSSProperties = {
	margin: `0 0 ${space.sm}`,
	fontSize: size.body,
	lineHeight: size.lineHeight,
	color: light.text
}

const eyebrowStyle: CSSProperties = {
	margin: `0 0 ${space.xs}`,
	fontFamily: font.mono,
	fontSize: size.tiny,
	lineHeight: size.lineHeight,
	color: light.muted
}

const toneStyle = (ink: string, wash: string): CSSProperties => ({
	borderLeft: `4px solid ${ink}`,
	backgroundColor: wash,
	borderRadius: radius,
	padding: `${space.md} ${space.lg}`
})

/** How a section of each tone is set off, and the class its dark look hangs on. */
const tones: Readonly<Record<Tone, Readonly<{ style: CSSProperties; className: string }>>> = {
	plain: { style: {}, className: "" },
	alert: { style: toneStyle(light.alert, light.alertWash), className: "bp-alert" },
	notice: { style: toneStyle(light.notice, light.noticeWash), className: "bp-notice" },
	success: { style: toneStyle(light.success, light.successWash), className: "bp-success" }
}

/**
 * The frame of every email: the language, the viewport and color-scheme hints, the controls' stylesheet and the dark
 * one, the preview line a client shows beside the subject, and the content column. `head` carries what a template adds
 * to `<head>` beyond that (null for nothing).
 */
export function Email(props: Readonly<{ preview: string; head: ReactNode; children: ReactNode }>) {
	return (
		<Html lang="en">
			<Head>
				<meta name="viewport" content="width=device-width,initial-scale=1" />
				<meta name="color-scheme" content="light dark" />
				<meta name="supported-color-schemes" content="light dark" />
				<style
					dangerouslySetInnerHTML={{
						__html: `${controlsCss(light)}@media (prefers-color-scheme: dark){${controlsCss(dark)}}${schemeCss(dark)}`
					}}
				/>
				{props.head}
			</Head>
			<Preview>{props.preview}</Preview>
			<Body className="bp-body" style={bodyStyle}>
				<Container className="bp-page" style={pageStyle}>
					{props.children}
				</Container>
			</Body>
		</Html>
	)
}

/** The top of an email: a small monospace line saying what sent it, then its title. */
export function Header(props: Readonly<{ eyebrow: string; title: string }>) {
	return (
		<EmailSection style={{ margin: `0 0 ${space.lg}` }}>
			<Text className="bp-muted" style={eyebrowStyle}>
				{props.eyebrow}
			</Text>
			<Heading
				as="h1"
				className="bp-text"
				style={{ margin: "0", fontSize: size.title, lineHeight: "1.3", fontWeight: 700, color: light.text }}
			>
				{props.title}
			</Heading>
		</EmailSection>
	)
}

/** A titled section, plain or set off by its tone. */
export function Section(props: Readonly<{ title: string; tone: Tone; children: ReactNode }>) {
	const tone = tones[props.tone]
	return (
		<EmailSection className={tone.className} style={{ margin: `0 0 ${space.lg}`, ...tone.style }}>
			<Heading
				as="h2"
				className="bp-text"
				style={{
					margin: `0 0 ${space.sm}`,
					fontSize: size.heading,
					lineHeight: "1.3",
					fontWeight: 600,
					color: light.text
				}}
			>
				{props.title}
			</Heading>
			{props.children}
		</EmailSection>
	)
}

/** A bordered box on the surface color, headed by a small monospace line. */
export function Card(props: Readonly<{ eyebrow: string; children: ReactNode }>) {
	return (
		<EmailSection
			className="bp-card"
			style={{
				margin: `${space.md} 0`,
				padding: `${space.md} ${space.lg}`,
				border: `1px solid ${light.rule}`,
				borderRadius: radius,
				backgroundColor: light.surface
			}}
		>
			<Text className="bp-muted" style={eyebrowStyle}>
				{props.eyebrow}
			</Text>
			{props.children}
		</EmailSection>
	)
}

/** A paragraph of body text. */
export function Paragraph(props: Readonly<{ children: ReactNode }>) {
	return (
		<Text className="bp-text" style={textStyle}>
			{props.children}
		</Text>
	)
}

/** A paragraph set in bold: a card's title, a line that leads. */
export function Strong(props: Readonly<{ children: ReactNode }>) {
	return (
		<Text className="bp-text" style={{ ...textStyle, fontWeight: 600 }}>
			{props.children}
		</Text>
	)
}

/** A smaller, muted paragraph: an instruction, an aside. */
export function Note(props: Readonly<{ children: ReactNode }>) {
	return (
		<Text className="bp-muted" style={{ ...textStyle, fontSize: size.small, color: light.muted }}>
			{props.children}
		</Text>
	)
}

/** Monospace text inside a paragraph: an id, a path, a command. */
export function Mono(props: Readonly<{ children: ReactNode }>) {
	return <span style={{ fontFamily: font.mono, fontSize: "0.9em" }}>{props.children}</span>
}

const cellStyle: CSSProperties = {
	padding: `${space.xs} ${space.sm}`,
	borderBottom: `1px solid ${light.rule}`,
	fontSize: size.small,
	lineHeight: size.lineHeight,
	textAlign: "left",
	verticalAlign: "top",
	color: light.text
}

/** A table of text: its column heads and its rows, every cell already written. */
export function DataTable(
	props: Readonly<{ head: ReadonlyArray<string>; rows: ReadonlyArray<ReadonlyArray<string>> }>
) {
	return (
		<table
			role="presentation"
			cellPadding={0}
			cellSpacing={0}
			style={{ borderCollapse: "collapse", width: "100%", margin: `${space.xs} 0 ${space.sm}` }}
		>
			<thead>
				<tr>
					{props.head.map((head, column) => (
						<th key={column} className="bp-text bp-rule" style={{ ...cellStyle, fontWeight: 600 }}>
							{head}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{props.rows.map((row, at) => (
					<tr key={at}>
						{row.map((value, column) => (
							<td key={column} className="bp-text bp-rule" style={cellStyle}>
								{value}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	)
}

/** A link drawn as a button. */
export function Button(props: Readonly<{ href: string; children: ReactNode }>) {
	return (
		<EmailButton
			href={props.href}
			className="bp-button"
			style={{
				display: "inline-block",
				padding: `${space.md} ${space.lg}`,
				borderRadius: radius,
				backgroundColor: light.link,
				color: light.linkText,
				fontFamily: font.sans,
				fontSize: size.body,
				fontWeight: 600,
				textDecoration: "none"
			}}
		>
			{props.children}
		</EmailButton>
	)
}

/** A thin rule between parts of an email. */
export function Divider() {
	return <Hr className="bp-rule" style={{ margin: `${space.xl} 0 ${space.md}`, border: "none", borderTop: `1px solid ${light.rule}` }} />
}

/** The last line of an email: what sent it and why, small and muted. */
export function Footer(props: Readonly<{ children: ReactNode }>) {
	return (
		<Text className="bp-muted" style={{ ...textStyle, fontSize: size.tiny, color: light.muted }}>
			{props.children}
		</Text>
	)
}
