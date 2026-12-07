import { render } from "@react-email/render"
import type { ReactElement } from "react"

/** An email's two parts as a mail's `multipart/alternative` carries them. */
export type Rendered = Readonly<{ html: string; text: string }>

/**
 * An email rendered to its html and its plain-text part, the same way for every app: React Email's html, and its
 * plain text with tables laid out as columns, so a table reads in a client that shows text alone.
 */
export const renderEmail = (element: ReactElement): Promise<Rendered> =>
	Promise.all([
		render(element),
		render(element, {
			plainText: true,
			htmlToTextOptions: { selectors: [{ selector: "table", format: "dataTable" }] }
		})
	]).then(([html, text]) => ({ html, text }))
