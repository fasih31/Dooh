# ORKIVA Vision

ORKIVA Vision is a marketplace for digital and printed outdoor screens in the UAE, Saudi Arabia and
Qatar. The live site is https://vision.orkiva.io.

## Where to start

- [The platform](orkiva-vision-platform/ORKIVA-VISION-Platform/README.md): the code of the live product, how to run it and where things are.
- [Documents](orkiva-vision-platform/ORKIVA-VISION-Platform/docs/README.md): technical document, user manuals, runbook and on-premises install.
- [Changelog](orkiva-vision-platform/ORKIVA-VISION-Platform/CHANGELOG.md): what changed, by date.

## Earlier design work

These folders hold the design work that came before the platform, under the earlier names Orkiva
ScreenOS and ORKIVA GRID. Nothing in the live product is built from them.

- `docs/`: three design documents (experience and roles, transaction control, visual system). `output/pdf/` has them as one PDF, made by `tools/build_hfd_pdf.py`, and `output/screenshots/` has pictures of the first website.
- `design/`: an interactive concept. To see it, run `python -m http.server 8080 -d design` and open `http://127.0.0.1:8080`.
- `hfd-previews/`: website design directions as HTML pages.
- `orkiva-grid-v01/`: the first version of the product, with its own [README](orkiva-grid-v01/orkiva-grid/README.md).

They are product design, not legal advice. They set a rule the platform still follows: AI can read,
plan and recommend, while fixed rules and a person's approval control what is booked and paid.
