# email

The one look of every email this owner's apps send. Every app writes its emails as React Email templates composed of
these components, so a tick from rdx25 and a worksheet from hypermail share their type, colors, spacing, tables and
dark mode. A template never names a color, a font or a size of its own: when the look changes, it changes here, for
every app at once.

## Use

An app vendors this repository as a git submodule at `vendor/email`, lists `vendor/email/packages/email` in its
`pnpm-workspace.yaml`, names the catalog's packages below in its own catalog, and depends on
`"@bjornpagen/email": "workspace:*"`.

- `@bjornpagen/email/theme`: the palette (light and dark), the type stacks, the sizes, the spacing and the tones.
- `@bjornpagen/email/components`: `Email` (the frame: color-scheme hints, the dark stylesheet, the preview line, the
  column), `Header`, `Section` (plain, alert, notice or success), `Card`, `Paragraph`, `Strong`, `Note`, `Mono`,
  `DataTable`, `Button`, `Divider` and `Footer`; `controls`, the classes of the controls an email draws from plain
  elements its mechanism needs (a choice, the action, a field, a framed image, a link, a muted run, a finished line, a
  box), whose stylesheet `Email` always carries; and `picked(selector)`, the rules that draw a choice as picked.
- `@bjornpagen/email/render`: `renderEmail`, an email's html and its plain-text part, tables laid out as columns.

The package exports raw TypeScript and TSX. Node's type stripping runs no JSX, so an app bundles its templates
(esbuild, or its Worker's bundler) with this package inside the bundle.

Every component carries its light look inline, which a client that strips `<style>` still shows. The dark look is
one stylesheet over the components' class names, under `prefers-color-scheme: dark`, so it applies where a client
honors it.

## Develop

```sh
pnpm install
pnpm typecheck
```
