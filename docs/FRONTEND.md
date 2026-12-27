# Twiggy Genie frontend

## Local startup

Use Node 24.24.0 and pnpm 10.30.0 in the repository root. Keep the existing root .env for the API. Do not copy secrets into apps/web. The API needs its existing Neon, JWT and Gemini configuration. No reseed or reset is required.

```powershell
pnpm install --frozen-lockfile
pnpm deploy:build
$env:NODE_ENV = "production"
$env:ENABLE_GENIE = "true"
$env:FRONTEND_URL = "http://localhost:3000"
$env:PORT = "4000"
node apps/api/dist/src/server.js
```

In a second PowerShell terminal, build and serve the static files.

```powershell
$env:NEXT_PUBLIC_API_URL = "http://localhost:4000"
pnpm build:web
python -m http.server 3000 --directory apps/web/out --bind 127.0.0.1
```

Visit [localhost](http://localhost:3000). For development use `pnpm dev:web` in place of the last two commands. The shared workspace must be built first. The API build above does that.

## Routes and design

The Next.js App Router exports the main workspace and the separate public `/integrations/` guide. The browser handles fragments, including deep links to UUIDs, without a redirect rule or runtime Next.js server.

| URL fragment | Screen |
| --- | --- |
| #home or empty | Public landing page and example requests |
| #login | Login |
| #signup | Account creation followed by preference setup |
| #chat or #chat/{uuid} | New or saved chat and live cart |
| #menu | Authenticated dish catalogue |
| #profile | Edit personal and dietary settings |
| #orders or #orders/{uuid} | Order history or tracking and cancellation |

The cream background, charcoal text, orange actions and green order states use Tailwind and local CSS in apps/web/app/globals.css. DM Sans and Fraunces are bundled locally through Fontsource. The smiling bowl mark is an original SVG. The WebP hero is an AI-generated illustration of biryani. No photograph is assigned to a restaurant or dish. Below 1180px the side panels become native modal dialogs. Keyboard users can dismiss a drawer with Escape. Reduced-motion preferences disable transitions.

## Authentication and API boundaries

The central client in apps/web/app/api.ts reads NEXT_PUBLIC_API_URL at build time. It sends bearer authorization only to the configured API and sets a JSON content type only when a body is present. Signup and profile writes accept rupees. Profile, cart and order reads return paise. Shared constants constrain cities, diets and allergens. The server controls eligibility and pricing.

Only the bearer token is stored in sessionStorage. This keeps it out of URLs and persistent localStorage. Scripts running on the same origin could still read it. Use HTTPS and a trusted static origin. A same-origin tab opened with an opener may inherit an initial copy of the session. Closing a tab normally ends its session. Logout clears that tab’s storage and unmounts user data. A 401 also returns to login. Restoring a session requires GET /api/auth/me.

The chat uses POST /api/genie/chat with authenticated fetch. The SSE parser handles split UTF-8 characters, CRLF, LF, multiline data and several frames in a single read. It validates events with the shared schema. Tool results match tool calls by ID. The usage event gives total turn time and token counts. Individual tool times come from server events. Plain text is rendered through React. The activity trace omits raw tool arguments and private confirmation values.

Chat renders typed recommendation events in server order. The latest options offer Add to cart. An older choice, a live request or an uncertain cart disables new actions. Buttons send the authenticated source and dish ID. Display strings carry no price or checkout authority. Assistant prose supports bold text, lists, line breaks and scrollable tables as React text nodes. Raw HTML is inert and user messages remain literal. Explore dishes uses GET /api/dishes with pagination, query and per-dish budget filters. Cards show the catalogue’s structured prices, rating, diet, Jain flag, listed allergens, spice and ETA. Restaurant text never controls actions. An empty allergen list is not a guarantee about cross-contact.

## Cart and approval

- GET /api/cart restores the authoritative cart. POST /api/cart/items, PATCH or DELETE /api/cart/items/{dishId} and DELETE /api/cart perform edits. A restaurant conflict requires an explicit choice to clear the cart.
- A preview request is a Genie chat turn. The client matches the saved preview version, cart and profile revisions, items, quantities and prices. The server checks expiry, ownership and the underlying commerce snapshot. An old conversation without revision metadata needs a new preview.
- A button click preflights POST /api/genie/confirm. On success one chat approval follows with the same clientMessageId and previewVersion. Typed approvals also carry the displayed version. A second high-value preview requires a new action. React does not call orders/place.
- A failed stream, SSE error or stop action triggers a state read. Mutations stay disabled until reconciliation succeeds and the conversation is idle. Refresh reads state. It never places an order. Review Orders after an uncertain result.
- GET /api/orders and GET /api/orders/{id} return snapshots and status history. The tracking screen subscribes to authenticated order events. The list follows up to three active orders at once. Chat follows recent receipts. Each stream retries after one, two and four seconds before showing manual refresh. Terminal states end the stream. Only PLACED, ACCEPTED and PREPARING offer cancellation via POST /api/orders/{id}/cancel.

## Testing

With both local services running, use a third terminal. The Playwright tests use local Chrome by default. Set BROWSER_CHANNEL to a supported installed channel if needed.

```powershell
pnpm --filter @twiggy/web test
pnpm --filter @twiggy/web test:browser
```

The acceptance screenshots show [desktop](./screenshots/landing-1440.png), [1024px](./screenshots/landing-1024.png), [768px](./screenshots/landing-768.png), [mobile](./screenshots/landing-375.png), [new chat](./screenshots/chat.png), [preview](./screenshots/preview.png), [mobile conversation](./screenshots/chat-mobile.png), [cart drawer](./screenshots/cart-mobile.png) and [tracking](./screenshots/tracking.png).

The browser suite creates fresh test accounts with randomized credentials and persists simulated orders on the configured database. Leave LIVE_GENIE and LIVE_GROQ unset to skip the paid chat scenario. Controlled browser fixtures cover provider errors and lost response data. Screenshots are written to docs/screenshots. Run Prisma-generating checks sequentially.

## Hosting and limitations

Use the Vercel settings in [DEPLOYMENT.md](./DEPLOYMENT.md). Local tests do not establish hosted revision parity. Orders are simulated. Preview and history use the saved street address. ETA is approximate.

## Chat controls

My usual and an Asia/Kolkata meal shortcut fill the draft. The server checks the selected food on submission. Correct my search restores the original query. Retry search is available for eligible read failures.

Sarvam is selected first when authorized. Unavailability selects Browser when supported, with a visible explanation. Failed transcription never resends audio automatically. Dictate offers opt-in MediaRecorder transcription through Sarvam or Groq for authenticated accounts. With `VOICE_ALLOW_ALL_AUTHENTICATED=true` no individual allowlisting is required. When false or absent, the server checks `VOICE_USER_IDS`. Enabled providers still require server keys and quota. **Compare both** submits the same audio to both configured services and displays transcripts and timing. Browser fallback uses SpeechRecognition or webkitSpeechRecognition on user activation with en-IN, hi-IN or te-IN. Browser vendors may process audio. Transcript text is editable and needs explicit submission. Dictated approval phrases must use the visible checkout controls. Denied permission and unsupported browsers retain typing. The app saves no recordings. Read aloud uses speechSynthesis when available. Playwright uses a controlled recognition implementation to exercise denial and editing. It cannot establish microphone, vendor or language accuracy. Set SHOTS_DIR to an alternate directory to preserve previous screenshots.

Home, customer workspace and integrations follow the system light or dark setting via prefers-color-scheme. Chrome verification switches the device preference on both public pages without a reload.
