# Changelog

## 1.2.1

- Add a GitHub Actions workflow: pushing a `v*` tag now publishes a GitHub
  Release whose notes are the matching section of this changelog.

## 1.2.0

- Tooltips now open on tap on touch devices (a second tap, a tap outside the
  strip, or Escape closes them); mouse hover keeps working as before.
- Compact strip on phones: 16 px on narrow/short viewports and a 14 px
  hairline (bars and percentages, no icons) below 640 px of height.
- The strip stays in normal flow and never overlaps the session list.

## 1.1.0

- Responsive compact mode for phones and short viewports.
- Removed the divider above the strip.

## 1.0.0

- First release: CPU, RAM and disk meters in the sidebar footer, polled from
  the Host every 5 seconds, with load-colored bars and details on hover.
