# Cedar — Live Voice Onboarding Agent for EspoCRM

**Live Demo:** https://espocrm-voice-guide.onrender.com

Cedar is a real-time, voice-driven AI onboarding agent that operates [EspoCRM's public demo](https://demo.us.espocrm.com/) inside a live Chromium browser. Talk to it naturally, watch it navigate and fill EspoCRM in sync with its speech, interrupt it mid-sentence to change a detail before saving, and inspect the verified saved record right on screen.

---

## Try These Three Things in the Live Demo

1. **Talk to it:** Click **Start Live Voice Demo** (or **Start without mic** to test via text) and ask Cedar to walk you through creating a new Contact. Watch it open **Contacts → Create Contact** with a live visual spotlight over each control.
2. **Complete the task:** Give it details like *"Add Maya Lin at Intelacard, email maya@intelacard.com, phone 555-0192."* Cedar populates the fields and links the `Intelacard` Account via EspoCRM's autocomplete without saving prematurely.
3. **Interrupt & correct it:** Mid-flow, say *"Wait, change the last name to Brooks before saving"* or ask *"What fields are required?"* Cedar flushes its audio queue immediately on barge-in, updates only the requested field, confirms what's on screen, and—once you approve—saves and verifies the live `#Contact/view/<id>` record.

---

## Engineering Highlights

- **Real-Time Bidirectional Voice (`@google/genai` Live API):** Streams 16kHz PCM microphone audio from a dedicated `AudioWorklet` directly to `gemini-2.5-flash-native-audio-preview-12-2025` and plays back gapless 24kHz PCM audio with an instant `flush()` on `serverContent.interrupted` for crisp barge-in handling.
- **Deterministic Playwright Automation + DOM Verification:** Rather than slow, fragile coordinate clicking, Cedar exposes structured, verified browser tools (`navigate_to_contacts`, `open_create_contact_form`, `fill_contact_fields`, `save_contact`, `search_and_open_contact`, `get_screen_state`). Every tool highlights the target element on screen, executes the action, and returns live DOM state + validation errors—never reporting false success.
- **EspoCRM Product Nuance Built In:** Handles EspoCRM's custom Selectize dropdowns (`Salutation`, `Phone Type`), Account autocomplete linking, and relationship-bound `Title` fields (explaining clearly if a user asks to set a Title before linking an Account).
- **Live Browser Streaming Over One WebSocket:** Streams headless Chromium frames via Chrome DevTools Protocol (`Page.startScreencast`) onto an interactive `<canvas>` with pointer click & scroll forwarding, synchronized to a 6-step workflow progress tracker.

---

## Architecture & Codebase

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for the full system diagram, module-by-module breakdown, and design rationale.

```text
src/
├── shared/protocol.ts                  # Typed WebSocket protocol & screen state
├── server/
│   ├── index.ts                        # Express static server, /health, WebSocket server
│   ├── config.ts                       # Zod-validated environment config
│   ├── keepAlive.ts                    # 12-minute self-pinger for Render free tier
│   ├── session/SessionManager.ts       # Per-visitor browser + voice lifecycle & idle timeout
│   ├── browser/
│   │   ├── selectors.ts                # EspoCRM DOM & Selectize selector map
│   │   └── EspoCrmController.ts        # Playwright controller, auto-login, CDP screencast & spotlight
│   └── voice/
│       ├── systemPrompt.ts             # Voice pacing, verification & interruption instructions
│       ├── tools.ts                    # Gemini FunctionDeclarations & tool dispatcher
│       └── GeminiLiveBridge.ts         # Gemini Live session, barge-in & transcription bridge
└── client/
    ├── index.html                      # Studio UI shell
    ├── public/
    │   ├── favicon.svg                 # Cedar amber-orb app icon
    │   └── pcmWorklet.js               # 16kHz Int16 PCM AudioWorkletProcessor
    └── src/
        ├── main.ts                     # Client bootstrap & event orchestration
        ├── styles/main.css             # Warm obsidian & burnished-amber studio theme
        ├── audio/                      # AudioCapture.ts & AudioPlayback.ts (with barge-in flush)
        ├── network/SessionClient.ts    # Typed WebSocket client
        └── ui/                         # ViewportCanvas.ts, VoiceOrb.ts, SessionRail.ts
```

---

## Quick Start (Local)

```bash
# 1. Install dependencies and Playwright Chromium
npm install
npx playwright install chromium

# 2. Configure environment
echo "GEMINI_API_KEY=your_api_key_here" > .env

# 3. Build and run
npm run build
npm start
# Open http://localhost:3000
```

## Deployment (Render Docker Blueprint)

This repo ships with a production [`Dockerfile`](./Dockerfile) (`mcr.microsoft.com/playwright:v1.52.0-noble`) and [`render.yaml`](./render.yaml). Deploy via **Render → New → Blueprint**, add `GEMINI_API_KEY`, and Render builds and serves the app automatically with `/health` checks and 12-minute keep-alive pings.
