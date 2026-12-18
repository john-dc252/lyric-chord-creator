# Lyric-Chord Creator

**Lyric-Chord Creator** is a modern, lightweight, and offline-capable web app built with **SolidJS 2.x** for creating, editing, and printing multi-column lyric-and-chord sheets.

Chords are anchored directly to lyrics in plain text (`{G}`) and automatically reflow into balanced multi-column pages designed for print, with `@column_break` and `@page_break` for manual fine-tuning.

<p>
  <img src="client/public/lyric-chord-creator-screenshot.png" alt="Lyric-Chord Creator Desktop View" width="100%" />
</p>

<p>
  <img src="client/public/lyric-chord-creator-screenshot-mobile.png" alt="Mobile Editor View" width="48%" />
  <img src="client/public/lyric-chord-creator-screenshot-previewer-mobile.png" alt="Mobile Preview View" width="48%" />
</p>

---

## ✨ Features

- **Exact Chord Anchoring**: Embed `{Chord}` directly into lyrics or use `@chord_sequence` for standalone progressions.
- **Template Styles & Conversion**: Edit in **Embedded** (`{Chord}`) or **Monospace** (chords spaced above lyrics) style, or quick-convert pasted sheets/selections (`Win/Cmd+Shift+T`).
- **On-the-Fly Transposition**: Shift keys (±11 semitones) in preview and print without modifying source templates.
- **Adaptive Sheet Layout**: Letter, A4, Legal, or custom sizes; portrait (1–2 cols) or landscape (1–4 cols); adjustable font sizes (6–20pt) and margins.
- **Live Preview & Print**: Real-time rendering, zoom presets (**Fit**, **75%**, **100%**), fullscreen preview, and lyric-chord sheet printing.
- **CodeMirror 6 Editor**: Syntax highlighting for both styles, undo/redo, soft wrap, scroll-past-end, hybrid relative line numbers, and live song header tracking synced to cursor position.
- **Vim Mode**: Modal editing with custom Ex commands (`:w` / `:up` to quick-save; `:totemplate` to convert monospace; `:rnu`, `:nornu`, `:relativenumber`, `:norelativenumber` for line numbers).
- **File I/O**: Drag-and-drop any text file into the editor, import (`.lcct.txt`, `.scgt`, `.txt`), and export (`.lcct.txt`).
- **Local Library**: Save, duplicate, rename, search (by all, template name, title, artist, or lyrics), and manage templates locally.
- **PWA & Offline**: Installable PWA with offline caching, manual update checks, and light/dark theme toggle.

---

## 📝 Syntax Reference

```txt
@title: Amazing Grace
@artist: John Newton
@empty_line

[Verse 1]
@empty_line
A{G}mazing grace, how {C}sweet the {G}sound
That saved a {D7}wretch like me

@column_break

[Verse 2]
@empty_line
'Twas {G}grace that taught my {C}heart to {G}fear
```

| Directive | Description |
| :--- | :--- |
| `@title: <Title>` | Song title header (bold, underlined). |
| `@artist: <Artist>` | Artist metadata line. |
| `[<Section Name>]` | Section header (e.g. `[Verse 1]`, `[Chorus]`), kept with following lines. |
| `{<Chord>}` | In-line chord positioned directly above syllable or word. |
| `@chord_sequence: <Chords>` | Standalone chord progression (e.g. `G - D - Em - C`). |
| `@empty_line` | Blank vertical spacing (plain empty lines are ignored). |
| `@column_break` | Breaks content into the next column. |
| `@page_break` | Starts a new physical page (supports multiple songs per document). |

---

## 🛠️ Tech Stack

- **Framework**: [SolidJS 2.x](https://solidjs.com)
- **Editor**: [CodeMirror 6](https://codemirror.net/) with [@replit/codemirror-vim](https://github.com/replit/codemirror-vim)
- **Styling**: [UnoCSS](https://unocss.dev) (`@unocss/preset-wind4`)
- **Build & PWA**: [Vite](https://vitejs.dev) + [vite-plugin-pwa](https://vite-pwa-org.netlify.app/)
- **Testing & Linting**: [Vitest](https://vitest.dev) + [oxlint](https://oxc.rs)

---

## 🚀 Getting Started

```bash
# Install dependencies & run dev server
pnpm install
pnpm dev

# Build & preview production assets
pnpm build
pnpm serve

# Lint & test
pnpm lint
pnpm test
```

Open [http://localhost:3000/apps/lyric-chord-creator](http://localhost:3000/apps/lyric-chord-creator) in your browser.

---

## 🤖 LLM Use Disclosure

While I developed the template syntax, processor, and CSS-based chord anchoring mechanism entirely on my own, the web app implementation was built primarily with AI assistance (`Antigravity CLI` with `Gemini 7.3`, and later, `Claude Code` with `Opus 5`), with manual guidance and customizations. This document was also generated with LLM assistance.

- [Original project repository](https://github.com/john-dc252/printable-song-chord-guide)
- [Repository with further revisions to the original project (Static apps repository)](https://github.com/john-dc252/john-dc252.github.io)

---

## 📄 License

MIT

## Public Library

Open `#/public` to browse without an account. Choose **Publish a Template** to share a snapshot of a saved sheet. In the editor, **Publish** previews the current contents, including unsaved changes. Publishing leaves the private copy unchanged. A public username is required only for publishing. Guests are prompted to sign in before choosing a sheet to publish.

**Create My Version** opens the main editor as a new draft. Save it to a local or cloud library, then publish the saved copy to share an independent arrangement with source credit. **Edit publication** opens your published sheet in the main editor. When the purple Public Library label is visible, **Save** or Ctrl/Cmd+S updates the live publication. Use **Save As New Template** for a private copy instead. Public work in progress stays in this tab across reloads and sign-in. Source metadata stays in the browser database and is excluded from exported and cloud text files.

### Operations

1. Deploy the server first. It applies the PostgreSQL migrations at startup. Set `FRONTEND_URL` to the application URL and configure `CORS_ALLOWED_ORIGIN` for a separate frontend origin. Public mutations require a matching Origin header and a signed-in session.
2. Set `VITE_PUBLIC_TAKEDOWN_EMAIL` to a monitored contact before release. Verify the contribution terms and the reporting flow with the people handling removals. Test guest browsing and two-account publishing in staging.
3. Build and deploy the client. To disable the feature, set `PUBLIC_LIBRARY_ENABLED=false` on the server and restart. Build with `VITE_PUBLIC_LIBRARY_ENABLED=false` to hide the UI. Neither switch removes data.
4. The server limits public requests per peer address per process to 300 reads and 60 writes a minute. A reverse proxy shares a peer budget. Configure deployment-specific limits at the proxy and review capacity before launch.

Run `lcc-server reindex-public` with the server environment after changing search extraction. It processes records in batches and skips concurrent changes. To run the database integration test, set `PUBLIC_TEST_DATABASE_URL` to a disposable PostgreSQL database and `APP_TOKEN_ENCRYPTION_KEY` to a test key, then run `cargo test --manifest-path server/Cargo.toml --test public_library -- --ignored`. The test leaves sample records in that database.

### Publication visibility

Each publication has its own UUID, the final segment of its preview URL. The `public_templates.hidden` boolean defaults to `false`. To hide a publication, set it to `true` on the row with that UUID. Set it back to `false` to restore visibility. This affects search and direct previews without changing independent versions. Only database operators can change this flag.

Reports stay private in `public_reports` until the publication or reporter is deleted. Changing visibility leaves reports intact.

Deleting a publisher removes their publications. Independent versions retain historical attribution and remain accessible. For takedowns, inspect derived versions separately and review whether attribution also needs removal. Public search and preview exclude hidden sheets.
