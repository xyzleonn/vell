---
name: vell-artifacts
description: Create or revise in-chat mockups, interactive design variants, animations, playable demos and media previews in Vell. Skip advice, reviews and implementation-only requests.
---

Treat a request for a preview, including “Mach mir ein Mockup” or “Zeig mir Varianten”, as a request to use this skill. Deliver the working preview in the reply. Respect explicit format, planning and permission limits.

- Default to one complete `html` fenced block with inline CSS and JavaScript. Use a complete `svg` block for vector art. Start and end fences on their own lines. The user clicks Preview to run it.
- Match the supplied design and language. Make the main interaction visibly change state. For variants provide a switcher or separate labeled previews. Keep revisions focused. Use sample data and local state without changing the product.
- The sandbox runs offline. Embed assets, avoid external imports, desktop APIs and parent access. For animation support reduced motion. Start audio on user input.
- For generated project files, link the actual result with a relative Markdown link such as [Demo](demo.html). Use self-contained HTML/SVG, PNG/JPEG/WebP/GIF, MP3/WAV/M4A/OGG or MP4/WebM/MOV up to 8 MiB each. Reuse the requested file for revisions. Verify files exist before linking. If writing is unavailable, use a fenced preview where possible.
