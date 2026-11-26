# Cedar — Live Voice Onboarding Agent for EspoCRM

- **Live Demo:** https://espocrm-voice-guide.onrender.com
- **Repository:** https://github.com/Ivar-7/espocrm-voice-guide

A real-time, voice-driven AI agent that operates [EspoCRM's public demo](https://demo.us.espocrm.com/) inside a live Chromium browser, guiding users end-to-end through creating a Contact while narrating every action, verifying DOM state, and handling mid-task interruptions.

---

## How It Works (The 30-Second Version)

You don't need EspoCRM's source code to automate it. Cedar runs a **real headless Chromium browser** on the server using **Playwright**, streams the live browser viewport to the user's web page via **Chrome DevTools Protocol (CDP) Screencast**, and connects the user's microphone directly to **Google Gemini Live API** (`gemini-2.5-flash-native-audio-preview-12-2025`) for real-time bidirectional voice + tool calling.

```text
Reviewer's Browser (Web App)
  ├── Live EspoCRM Viewport (<canvas> fed by CDP JPEG frames + pointer click/scroll forwarding)
  ├── Reactive Liquid-Amber Orb (driven by real mic & voice RMS amplitude)
  ├── 6-Step Workflow Progress Tracker (synced to live EspoCRM DOM)
  └── AudioWorklet (16kHz PCM in) + Web Audio Player (24kHz PCM out, instant flush on barge-in)
              │
              ▼  Single WebSocket (/ws)
Node.js + TypeScript Server (Docker / Render)
  ├── SessionManager        (1 isolated browser + 1 Gemini Live session per visitor)
  ├── GeminiLiveBridge      (native voice-to-voice, transcriptions, barge-in, tool calls)
  └── EspoCrmController     (Playwright automation, auto-login, visual spotlight, DOM verification)
              │
              ▼  HTTPS
     https://demo.us.espocrm.com/
```

### Why This Architecture Works Well for Real-Time Voice

1. **Deterministic DOM Tools + Live Verification (Not Slow Pixel-Clicking):**
   Instead of taking screenshots and asking an LLM to guess `(x, y)` coordinates on every step, Cedar maps EspoCRM's real DOM controls (`selectors.ts`) into semantic tools (`navigate_to_contacts`, `open_create_contact_form`, `fill_contact_fields`, `save_contact`, `search_and_open_contact`, `get_screen_state`). Every tool highlights the target element with a golden pulse ring, executes the action, reads back the real DOM state, and returns verified facts to the model.
2. **True Barge-In Interruption Handling:**
   Gemini Live natively detects when the user starts speaking over the agent and emits `serverContent.interrupted`. The server forwards a `barge_in` event over WebSocket, and `AudioPlayback.flush()` immediately stops all queued 24kHz audio buffers on the client so the agent stops talking within milliseconds.
3. **Never Saves Prematurely & Knows EspoCRM Nuances:**
   - `fill_contact_fields` populates the form live without clicking Save, allowing the user to review or interrupt (*"Wait, change the last name to Brooks before saving"*).
   - `save_contact` waits for either `#Contact/view/<id>` (verifying the saved record name & ID) or `.has-error` validation errors — it never reports false success.
   - Product-accurate handling: in EspoCRM, a contact's **Title** belongs to the Account relationship and only appears *after* an Account is linked via autocomplete. If a user asks for a Title without an Account, the controller returns a structured warning so Cedar explains why and offers to link an Account first.

---

## Codebase Structure

```text
src/
├── shared/
│   └── protocol.ts              # Shared TypeScript types for all WebSocket messages & screen state
├── server/
│   ├── index.ts                 # Express static server, /health endpoint, WebSocket server, graceful shutdown
│   ├── config.ts                # Zod-validated environment configuration
│   ├── session/
│   │   └── SessionManager.ts    # Per-connection lifecycle, concurrency guard, idle timeout cleanup
│   ├── browser/
│   │   ├── selectors.ts         # Single source of truth for EspoCRM DOM & Selectize selectors
│   │   └── EspoCrmController.ts # Playwright session, auto-login, CDP screencast, spotlight & verified tools
│   └── voice/
│       ├── systemPrompt.ts      # Conversational onboarding persona, pacing, and interruption rules
│       ├── tools.ts             # Gemini FunctionDeclaration schemas & tool execution dispatcher
│       └── GeminiLiveBridge.ts  # @google/genai Live session, audio streaming, barge-in, tool responses
└── client/
    ├── index.html               # Semantic studio layout
    ├── public/
    │   └── pcmWorklet.js        # AudioWorkletProcessor: downsamples mic input to 16kHz Int16 PCM
    └── src/
        ├── main.ts              # Client bootstrap & event orchestration
        ├── styles/main.css      # Warm obsidian & burnished-amber studio theme
        ├── audio/
        │   ├── AudioCapture.ts  # Microphone capture, mute toggle, live input RMS
        │   └── AudioPlayback.ts # Gapless 24kHz PCM scheduler + instant barge-in flush()
        ├── network/
        │   └── SessionClient.ts # Typed WebSocket client
        └── ui/
            ├── ViewportCanvas.ts # Live EspoCRM canvas renderer + click/scroll forwarding
            ├── VoiceOrb.ts       # Custom Canvas 2D reactive liquid-amber orb
            └── SessionRail.ts    # 6-step workflow progress tracker, transcript & tool event feed
```

---

## Running Locally

```bash
# 1. Install dependencies & Chromium
npm install
npx playwright install chromium

# 2. Configure environment
# Add GEMINI_API_KEY=... to .env

# 3. Build & start
npm run build
npm start
# Open http://localhost:3000
```

## Deploying to Render (Docker Blueprint)

This repository includes a production `Dockerfile` (based on `mcr.microsoft.com/playwright:v1.52.0-noble` with Chromium pre-installed) and a `render.yaml` Blueprint.

1. Connect the GitHub repository in **Render → New → Blueprint** (or **New → Web Service → Docker**).
2. Set the secret environment variable `GEMINI_API_KEY`.
3. Render builds the container, verifies `/health`, and exposes your public HTTPS/WSS demo URL.
