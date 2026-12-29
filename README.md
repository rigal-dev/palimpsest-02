# Palimpsest 02

A minimalist layered line-drawing artwork built from **207** public-domain and open-access human bust sculptures across three museum collections:

- **Rijksmuseum, Amsterdam** — 84 sculpture busts (CC0 1.0)
- **National Gallery of Art, Washington** — 63 sculpture busts (CC0 1.0)
- **Victoria & Albert Museum, London** — 60 sculpture busts (Open Access)

Each sculpture was selected strictly from clean, no-background studio photographs of frontal and near-frontal human busts, aligned across six selectable anchors, and distilled into delicate `0.5px` single-line drawings — one continuous outer silhouette, two circular iris outlines, one lower-nose contour, and one single lip-parting mouth line. Every statue in the active collection loads and layers together simultaneously (207 across all three museums).

Live: https://rigal-dev.github.io/palimpsest-02/

## Interaction

- **Align (top center, or keys `1`–`6`):** smoothly transitions all 207 sculptures (`800ms` retargetable cubic easing) to align by **Eyes**, **Nose**, **Mouth**, **Head** (head size), **Top** (crown point), or **Base** (plinth baseline).
- **Elements (bottom center):** show or hide **Outline**, **Eyes**, **Nose**, and **Mouth** independently.
- **Light / Dark mode** (top right, or press `D`): switches between warm archival paper with carbon-ink hairlines and deep charcoal with luminous parchment lines.
- **Collection cycler** (bottom left): cycle between **All Museums (207)**, **Rijksmuseum (84)**, **V&A (60)**, and **National Gallery (63)** — always loading every bust in that collection.
- **Scroll, pinch, or use `−` / `+`** to zoom (50%–600%) and drag to pan while keeping crisp `0.5px` vector hairlines at every magnification without reloading.
- **Sources** opens the scholarly attribution drawer with museum thumbnails, sculptor, title, date, object number, direct collection links, and hover-to-highlight inspection of each individual bust's lines.

## Collections & Open Access

- **Rijksmuseum, Amsterdam** (`https://data.rijksmuseum.nl/search/collection`) — CC0 1.0 Universal Public Domain Dedication.
- **National Gallery of Art, Washington** (`https://github.com/NationalGalleryOfArt/opendata`) — CC0 1.0 Universal Public Domain Dedication.
- **Victoria & Albert Museum, London** (`https://api.vam.ac.uk/v2/objects/search`) — V&A Collections API & IIIF.
