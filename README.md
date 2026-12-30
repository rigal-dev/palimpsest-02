# Palimpsest 02

A minimalist layered line-drawing artwork built from **288** public-domain and open-access human bust sculptures across five museum collections:

- **Rijksmuseum, Amsterdam** — 84 sculpture busts (CC0 1.0)
- **The Metropolitan Museum of Art, New York** — 67 sculpture busts (CC0 1.0)
- **National Gallery of Art, Washington** — 63 sculpture busts (CC0 1.0)
- **Victoria & Albert Museum, London** — 60 sculpture busts (Open Access)
- **Cleveland Museum of Art, Cleveland** — 14 sculpture busts (CC0 1.0)

Each sculpture was selected strictly from clean, no-background studio photographs of frontal and near-frontal human busts, aligned across six selectable anchors, and distilled into delicate `0.5px` single-line drawings — one continuous outer silhouette, two circular iris outlines, one simplified 50%-weight lower-nose arc, and one single lip-parting mouth line. Every statue loads and layers together simultaneously on a HiDPI HTML5 `<canvas>` backed by pre-compiled `Path2D` geometry for sustained 60fps interaction.

Live: https://rigal-dev.github.io/palimpsest-02/

## Interaction

- **Align (bottom center, or keys `1`–`6`):** smoothly transitions all 288 sculptures (`800ms` retargetable cubic easing) to align by **Eyes**, **Nose**, **Mouth**, **Head** (head size), **Top** (crown point), or **Base** (plinth baseline).
- **Show (bottom center):** smoothly show or hide **Outline**, **Eyes**, **Nose**, and **Mouth** independently.
- **Light / Dark mode** (top right, or press `D`): switches between warm archival paper with carbon-ink hairlines and deep charcoal with luminous parchment lines.
- **Scroll, pinch, or use `−` / `+`** to zoom (50%–600%) and drag to pan while re-rasterizing crisp `0.5px` screen-space hairlines at native resolution without reloading.

## Collections & Open Access

- **Rijksmuseum, Amsterdam** (`https://data.rijksmuseum.nl/search/collection`) — CC0 1.0 Universal Public Domain Dedication.
- **The Metropolitan Museum of Art, New York** (`https://github.com/metmuseum/openaccess`) — CC0 1.0 Universal Public Domain Dedication.
- **National Gallery of Art, Washington** (`https://github.com/NationalGalleryOfArt/opendata`) — CC0 1.0 Universal Public Domain Dedication.
- **Victoria & Albert Museum, London** (`https://api.vam.ac.uk/v2/objects/search`) — V&A Collections API & IIIF.
- **Cleveland Museum of Art, Cleveland** (`https://openaccess-api.clevelandart.org`) — CC0 1.0 Universal Public Domain Dedication.
