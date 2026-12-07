/**
 * The one look every email shares: its palette in light and dark, its two type stacks, its sizes and its spacing.
 * Templates never name a color, a font or a size of their own; they compose the components, which read this alone.
 */

/** The colors of one scheme: the page, the text, the rules, the links and each tone's ink and wash. */
export type Palette = Readonly<{
	page: string
	surface: string
	text: string
	muted: string
	rule: string
	link: string
	linkText: string
	alert: string
	alertWash: string
	notice: string
	noticeWash: string
	success: string
	successWash: string
}>

/** The light scheme, what every client shows unless it asks for dark. */
export const light: Palette = {
	page: "#ffffff",
	surface: "#f6f8fa",
	text: "#1f2328",
	muted: "#59636e",
	rule: "#d0d7de",
	link: "#0969da",
	linkText: "#ffffff",
	alert: "#cf222e",
	alertWash: "#ffebe9",
	notice: "#9a6700",
	noticeWash: "#fff8c5",
	success: "#1a7f37",
	successWash: "#dafbe1"
}

/** The dark scheme, applied by `prefers-color-scheme: dark` where a client honors it (Apple Mail does). */
export const dark: Palette = {
	page: "#0d1117",
	surface: "#151b23",
	text: "#e6edf3",
	muted: "#9198a1",
	rule: "#3d444d",
	link: "#4493f8",
	linkText: "#ffffff",
	alert: "#f85149",
	alertWash: "#25171c",
	notice: "#d29922",
	noticeWash: "#272115",
	success: "#3fb950",
	successWash: "#122117"
}

/** The two type stacks: the system's sans for prose, its monospace for ids, numbers that align and code. */
export const font = {
	sans: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
	mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
} as const

/**
 * Type sizes and the body's line height. A field's text is 16px: iOS zooms the page into any input whose text is
 * smaller when it takes focus.
 */
export const size = {
	title: "22px",
	heading: "17px",
	body: "15px",
	small: "13px",
	tiny: "12px",
	field: "16px",
	lineHeight: "1.5"
} as const

/** The spacing scale, in pixels as CSS writes them. */
export const space = {
	xs: "4px",
	sm: "8px",
	md: "12px",
	lg: "16px",
	xl: "24px"
} as const

/** The corner radius of every box and button. */
export const radius = "8px"

/** The widest the content column grows, so a line stays readable on a desktop client. */
export const columnWidth = "640px"

/** The tones a section can take: plain prose, or set off as an alert, a notice or a success. */
export const TONES = ["plain", "alert", "notice", "success"] as const

/** A section's tone. */
export type Tone = (typeof TONES)[number]
