# Endless Treasure

> **Infinite Scripture Audio & Cross-Reference Explorer**

Endless Treasure is an interactive, continuous Scripture listening and non-linear exploration application. Starting from any verse or topical theme, it continuously journeys through Scripture by following the cross-reference pathways of the **Treasury of Scripture Knowledge (TSK)**, reading each verse aloud using your browser's native Text-to-Speech engine. Choose the **King James Version (KJV)** or the **Berean Standard Bible (BSB)** at any time, including mid-journey.

---

## Features

- **Realistic Cloud Neural Narration**: Uses browser-integrated AI speech (AWS Polly Neural and OpenAI high-fidelity voices like Onyx, Fable, Matthew) with zero API keys or subscriptions required.
- **Mobile Background Audio & Lock Screen**: Plays through an HTML5 `<audio>` pipeline so audio keeps streaming on mobile Safari when the phone is locked or browser is exited, complete with lock screen controls via the `MediaSession` API.
- **Floating Phone Playback Dock**: On phone-sized screens, Play/Pause and Next stay available in a full-width dock after the in-page transport scrolls out of view. The dock shows the current reference and translation, hides when the normal controls return or a text field is focused, and shares the same playback behavior as the in-page controls.
- **Copy Verse or Reference**: The listening stage can copy the full verse with its reference, or copy only the current reference (for example, `John 3:3`) for use in another Bible app.
- **Offline Fallback**: Seamlessly falls back to local device voices if offline.
- **Continuous Scripture Stream**: Plays verses continuously, deciding whether to read consecutive verses or jump across cross-references based on your chosen settings.
- **KJV or Berean Standard Bible**: Both texts are public domain and verse-index aligned, so you can switch translations before or during a journey without losing your place. Each new tab starts in the KJV so original Hebrew/Greek root-word study is immediately available; in BSB mode the verse preview offers a one-click switch to the KJV for root words. Verses the BSB omits pause with options to continue or read that verse in the KJV. The BSB is loaded on demand and cached for offline use. The version pill in the listening stage toggles between KJV and BSB in place, so you can switch without scrolling up to Walk setup.
- **Personalized PageRank (PPR)**: Uses graph search and personalized PageRank to keep the listening journey anchored tightly or loosely around your chosen theme or starting verse.
- **Compound Seeds**: Join references or topics with `+` or `;` (for example, `Exodus 34:6-7 + 1 John 4:16` or `love + mercy`). Each part gets equal weight, and the walk is hard-constrained to verses that match any part. A single reference or word keeps the existing open-ended behavior.
- **Lexical Jumps | Semantical Jumps**: Plain topic seeds can match by KJV word stems (Lexical, the default) or by meaning (Semantical). Semantical Jumps run a small sentence-embedding model (quantised MiniLM) entirely on the device inside a Web Worker; nothing is uploaded, no API key or server is involved, and there is no telemetry. The ~45 MB model and verse vectors live in `ml/`, load only on first semantic use, cache offline in their own service-worker cache, and fall back to Lexical if the model is unavailable or slow. References, chapter seeds, compound seeds, phrase seeds, advanced search, word pickers and `standalone.html` stay lexical. The choice is saved per device; `?sem=1` / `?sem=0` override it for a load, and `file://` always stays lexical. The toggle is hidden when `SEMANTIC_JUMPS` in `js/app.js` is set to `false` (unless `?sem=1`).
- **Advanced Search**: Search with exact phrases (`"faith in Christ"`), wildcards (`sincer*`), references, and uppercase boolean operators (`Abram OR Abraham`, `James NOT John`, `Jesus AND (faith OR love)`). Advanced search builds a hard result set and loops through every matching verse instead of following cross-references; the Scripture scope filters the results, and playback uses the selected translation while matching uses KJV wording.
- **Seed Guides**: Both the journey and Find the Root explain accepted seed formats, separators, and common non-matches inline beside their introductions.
- **Inline Bible Browser**: Open the Bible browser beneath the seed box to read the full chapter while choosing. Tap a verse, then drag or Shift-click to extend the range, switch between KJV and BSB, then preview the selection without leaving the page.
- **Select Part of a Verse**: The reference preview asks whether you want part of the verse as the seed. Choose **Select part**, then tap the first and last word or drag across them with a mouse or touch. The selected phrase becomes a Journey anchor at that verse; the same control on Find the Root opens the Journey there. Works with KJV or BSB and across a multi-verse passage. The prompt intentionally lives on the reference preview, not the live listening stage.
- **Original Hebrew & Greek Word Studies**: Explore the Strong's concordance root words behind English terms (e.g. *love*, *grace*, *forgiveness*), chaining occurrences in biblical or shuffled order.
- **Find the Root**: A separate Hebrew-root and Greek-word-family browser. Search by root, gloss, transliteration, Hebrew/Greek text, or Strong's number; inspect a family's members and send one word or the deduplicated family walk back to the main journey. Verse references can be searched alongside family autocomplete, or selected in an inline KJV/BSB browser; choose a word in KJV text to open its original-language family. The large Bible/Strong's bundle is loaded when a verse tool is first used (and is available offline through the service worker).
- **Session Continuity**: The journey and Find the Root share tab-scoped memory. Returning from root study restores the exact verse, word list, picker, scope, and translation, and a family walk starts at the verse you came from when that verse belongs to the family.
- **Native Browser Text-to-Speech**: Uses the Web Speech API with automatic voice detection and fallback to timed reading when silent.
- **Customizable Experience Dials**:
  - **Jumpiness**: Adjust the probability of following cross-references vs. reading consecutively.
  - **Focus**: Control the PageRank candidate pool size (tight on topic vs. wide exploration).
  - **Speed**: Adjust narration playback speed (0.70× to 1.40×).
  - **Pause**: Set pause length between verses.
- **Interactive Branching & Trail**:
  - **"Where it can go from here"**: Click any outgoing cross-reference to steer the journey.
  - **"Path so far"**: History log of verses visited; click any past verse to re-anchor and continue from there.
- **Hardware & Media Key Support**: Integrates with the `MediaSession` API (play/pause/skip via headphones or lock screen) and keyboard shortcuts.
- **Light / Dark / Auto Theme**: Seamless support with custom theme switching.
- **100% Offline / Portable**: All 31,102 verses and 13,905 Strong's entries are bundled locally. The core walk has zero external runtime dependencies; optional account sync (below) is off until configured.

---

## Directory Structure

```text
endless-treasury/
├── index.html               # Modular production web app
├── roots.html               # Separate Hebrew-root / Greek-family browser
├── standalone.html          # Self-contained single-file distribution (offline portable)
├── css/
│   ├── style.css            # Main app stylesheet and shared theme tokens
│   └── roots.css             # Find the Root page layout
├── js/
│   ├── data.js              # Full KJV text, TSK graph, and Strong's lexicon
│   ├── roots-data.js         # Generated root/family index (loaded only on roots.html)
│   ├── roots.js              # Find the Root search and rendering
│   ├── bsb-data.js          # Berean Standard Bible text, index-aligned with data.js
│   ├── semantic.js          # Main-thread facade for optional on-device Semantic Jumps
│   ├── semantic-worker.js   # Local MiniLM encoder + int8 verse-vector ranking
│   └── app.js               # Application logic, audio engine, search & PageRank walk
├── ml/                      # Optional semantic assets, cached on first use (~45 MB)
│   ├── manifest.json        # Sizes + SHA-256 checksums for the bundle
│   ├── bsb-int8.bin         # 31,102 x 384 int8 BSB verse vectors (row = verse index)
│   ├── bsb-scales.bin       # Per-vector float32 scales
│   ├── model/               # Quantised Xenova/all-MiniLM-L6-v2 ONNX + tokenizer
│   └── vendor/              # transformers.js UMD + single-threaded ORT wasm
├── tools/
│   ├── build-roots.js        # Generates root/family data from Open Scriptures sources
│   └── build-bsb.js         # Regenerates js/bsb-data.js from the public-domain BSB text
├── icons/
│   └── icon.svg             # Vector app icon
├── manifest.webmanifest     # PWA manifest for desktop/mobile installation
├── sw.js                    # Service worker for offline asset caching
└── README.md                # Project documentation
```

---

## How to Run

### Option 1: Direct File Access (No Server Required)
You can directly open `index.html` or `standalone.html` in any web browser (Chrome, Edge, Safari, Firefox) by double-clicking the file in your file explorer. Because `js/data.js` uses standard script loading, there are no CORS restrictions.

### Option 2: Run via Local Web Server
To test PWA installation and Service Worker caching:
```bash
# Using Python:
python -m http.server 8000

# Using Node (npx):
npx serve .
```
Then visit `http://localhost:8000` in your browser.

**Semantical Jumps** need an `http(s)` or `localhost` origin (Web Workers and same-origin asset fetches). On first semantic seed the app downloads `ml/` once into the `et-ml-v1` cache and works offline from then on; opening `index.html` via `file://` disables the semantic button and stays lexical.

---

## Deploying to the Web

Because the project is completely static, you can deploy it to any static hosting provider for free in seconds:

- **GitHub Pages**: Push this directory to a GitHub repository, go to **Settings > Pages**, and select the branch root.
- **Netlify / Vercel / Cloudflare Pages**: Drag and drop this folder or connect your Git repository.

---

## Optional Account Sync

Signing in is optional and the app remains fully local without it. To enable it:

1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor.
2. Enable the **Email** provider under Authentication (disable "Confirm email" if you do not want to configure SMTP yet).
3. Put the project URL and public anon key in `js/cloud-config.js`.

When signed in, the current journey (verse, Path so far, search/filter state, translation) and settings (theme, voice, scope, dials) are synced across devices. Signing out leaves the local copy untouched. Auth requires an `http(s)` origin, so sign-in does not work when opening `index.html` directly from disk.

To add timestamped walk history to an existing Supabase setup, run `supabase/history-migration.sql` in the SQL Editor. Starting a new seed archives the current walk automatically; past walks are listed in the account dialog, where they can be viewed (seed, dates, and verse excerpts) or resumed.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `ArrowRight` | Skip to next verse |
| `c` | Copy current verse and reference to clipboard |

---

## Credits & Public Domain Sources

- **Text**: King James Version and Berean Standard Bible (both public domain). The BSB source and checksum are recorded in the generated `js/bsb-data.js`; regenerate it with `node tools/build-bsb.js`.
- **Cross-References**: The *Treasury of Scripture Knowledge* (R. A. Torrey, public domain), scored in the OpenBible.info cross-reference dataset (CC BY 4.0).
- **Hebrew & Greek Tagging**: STEPBible Tagged texts (CC BY 4.0, STEP Bible / Tyndale House).
- **Hebrew root families**: Open Scriptures Hebrew Lexicon / Brown–Driver–Briggs lexical index (CC BY 4.0). **Greek derivations**: Strong's Greek dictionary via Open Scriptures (CC BY-SA). Regenerate the bundled family index with `node tools/build-roots.js`; source files are described in that script.
- **Word Definitions**: Strong's Dictionary via Open Scriptures (CC BY-SA).
