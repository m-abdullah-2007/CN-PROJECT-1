# SecureChat Frontend Design — "Quiet Dispatch"

## Concept
**Quiet dispatch** is a calm, utilitarian campus messaging interface where the health of the connection is always legible without visual noise. Structure comes from `1px` hairline dividers (`#D9DDD8`), clear labels, and monospace telemetry rather than shadows, gradients, or decorative cards.

## Palette
All colors are defined as CSS custom properties in `src/styles.css` and verified for WCAG AA contrast (≥ 4.5:1):

| Token | Hex | Role |
|---|---|---|
| `--ink` | `#15181D` | Primary text (16.26:1 on Paper, 17.79:1 on Surface) |
| `--ink-muted` | `#4E5562` | Secondary labels, timestamps, metadata (6.85:1 on Paper, 7.50:1 on Surface) |
| `--paper` | `#F4F5F2` | App canvas, left rail, signal strip background |
| `--surface` | `#FFFFFF` | Active conversation pane, cards, incoming message bubbles |
| `--line` | `#D9DDD8` | `1px` hairline dividers and input borders |
| `--signal` | `#0F7B5F` | Connected status, primary actions, focus rings (5.23:1 with `#FFFFFF`) |
| `--signal-tint` | `#E7F3EF` | Own message bubble fill (15.64:1 with `--ink`) |
| `--danger` | `#B42318` | Disconnected/down status, ban/delete actions (6.57:1 on Surface) |
| `--danger-tint` | `#FEF2F2` | Down signal strip & error banner fill (6.01:1 with `--danger`) |
| `--amber` | `#B45309` | Degraded status dot & border |
| `--amber-text` | `#92400E` | Degraded status text on `--amber-tint` (6.66:1) |
| `--amber-tint` | `#FEF7EC` | Degraded signal strip & warning banner fill |

## Typography & Scale
- **Display / Wordmark / Titles:** `Bricolage Grotesque` (weights 600, 700)
- **Body / UI:** `IBM Plex Sans` (weights 400, 500, 600)
- **Timestamps & Hostname:** `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` (system stack, zero downloads)
- **Type Scale:** `13px` / `15px` / `17px` / `22px` / `30px`
- **Line Length:** Conversation message stream constrained to `68ch` (< 70 characters) for comfortable reading.

### Bundled Fonts (Local `.woff2`, zero runtime CDN requests)
| Font | Weights | Licence | Source URL |
|---|---|---|---|
| Bricolage Grotesque | 600, 700 | SIL Open Font License 1.1 | `https://cdn.jsdelivr.net/npm/@fontsource/bricolage-grotesque@5.1.0/files/bricolage-grotesque-latin-{600,700}-normal.woff2` |
| IBM Plex Sans | 400, 500, 600 | SIL Open Font License 1.1 | `https://cdn.jsdelivr.net/npm/@fontsource/ibm-plex-sans@5.1.0/files/ibm-plex-sans-latin-{400,500,600}-normal.woff2` |

## Spacing & Radii
- **Spacing Scale:** `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`
- **Border Radius:**
  - `3px` on all controls, inputs, buttons, panels, and cards
  - `10px` on message bubbles
  - No other radii anywhere in the application.

## Signature Element: SignalStrip
The **SignalStrip** is a thin, dedicated status band positioned directly beneath the header on every screen (including Login and Register). It is the **only** place the app surfaces connection telemetry, driven by `useHeartbeat` polling `GET /api/v1/health` every 10 seconds with a 4-second timeout:
1. **Checking:** Neutral dot (`#4E5562`), `"Checking connection"`
2. **Up:** Green dot (`#0F7B5F`) with a subtle pulse (disabled when `prefers-reduced-motion: reduce`), `"Connected to {hostname} · {round-trip ms} ms"`
3. **Degraded (`db_reachable: false`):** Amber dot (`#B45309`), amber-tinted band, `"Server up, database unreachable"`
4. **Down (network error, timeout, non-2xx, or non-JSON):** Red dot (`#B42318`), red-tinted band, `"Can't reach the server"` plus HTTP status code if available.

## Layout & Motion
- **Responsive Breakpoint (`900px`):**
  - `< 900px` (Phone): List view and active conversation view are separate screens with a clear `"Back"` control in the conversation header.
  - `≥ 900px` (Desktop): Two-column split (`280px` left rail + flexible conversation pane).
- **Message Alignment:** Own messages align right on `--signal-tint` (`#E7F3EF`); others align left on `--surface` (`#FFFFFF`) with a `1px solid var(--line)` border.
- **Persistent Chrome:** Header, SignalStrip, and Composer + `"Send message"` button remain visible without scrolling on every chat screen.
- **Restrained Motion:** Besides the SignalStrip `up` pulse, new incoming messages use a subtle `140ms` vertical settle (`translateY(4px)` → `0`, opacity `0.7` → `1`), also disabled under `prefers-reduced-motion: reduce`.

## Visual Direction Selection
Two static prototypes were rendered and compared at `390px` and `1280px`:
- **Direction A (Split Rail & Hairline Ledger):** Left rail on `--paper` with wordmark, search, channels/DMs, and account links; right pane on `--surface` with conversation header, SignalStrip directly beneath it, message stream, and pinned composer.
- **Direction B (Top Masthead & Framed Sheet):** Full-width top masthead + edge-to-edge SignalStrip above the two-column split.

**Chosen Direction:** Direction A — keeping the SignalStrip directly under the active header on both desktop and mobile eliminates vertical chrome bloat on 390px screens while giving the left rail a clean, uninterrupted dispatch ledger.

## Self-Critique & Refinements
1. *Initial draft risked looking like a generic dark/light Slack clone.* Fix: Dropped heavy sidebar backgrounds, removed avatar circles and emoji, and used hairline `1px` rules with monospace timestamps/telemetry so the interface reads like an operational dispatch log.
2. *390px mobile header crowding.* Fix: On `< 900px`, the header shows `"Back"` + conversation title + compact `"Manage"`/`"Admin"` link, while the SignalStrip sits cleanly on its own 32px row below so text never wraps awkwardly.
3. *Delete confirmation clarity.* Fix: Instead of a browser `window.confirm()`, inline two-step confirmation (`"Delete"` → `"Confirm delete"` / `"Cancel"`) or a focused inline confirmation bar keeps the admin flow fast and keyboard-accessible.
