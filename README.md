**[English](README.md)** · [Русский](README.ru.md)

# Lorekeeper v2

![React 19](https://img.shields.io/badge/React-19-9bdfee?style=flat-square&labelColor=211d27)
![TypeScript 7.1.2](https://img.shields.io/badge/TypeScript-7.1.2-b7c7ff?style=flat-square&labelColor=211d27)
![Node.js 24.12+](https://img.shields.io/badge/Node.js-24.12%2B-8ee3b8?style=flat-square&labelColor=211d27)
![Three.js r188](https://img.shields.io/badge/Three.js-r188-e3c3ff?style=flat-square&labelColor=211d27)
![Anime.js 5.1.0](https://img.shields.io/badge/Anime.js-5.1.0-ff9eb8?style=flat-square&labelColor=211d27)
[![MIT License](https://img.shields.io/badge/License-MIT-e5c890?style=flat-square&labelColor=211d27)](LICENSE)

Lorekeeper is a local-first AI roleplay studio with a dark editorial layout for solo stories and groups of 3–5, powered by OpenRouter, UnoRouter or local Ollama. Follow a conversation from the main hall to the kitchen, check the model’s context limit and reasoning modes, and let a handful of WebGL dice decide what happens next.

![The Starless Atlas in three panes, with a timed Thinking veil, prompt preview, five live themes and a switch to Russian](docs/media/sanctum-themes-thinking.webp)

[Quick start](#start) · [Remote play](LOBBIES.md) · [Architecture](#architecture) · [Benchmarks](#checks)

## I · Obsidian Sanctum and five dark themes

The library sits on the left, the story in the middle and the Inspector on the right. Send a line as Mira and watch Seren’s reply stream onto the page, word by word. Open the **Thinking veil** for the reasoning a model shared, or **What the model sees** for the prompt and the turns that fit.

![Mira asks about her lost island and Seren’s reply streams in, word by word](docs/media/live-chat-streaming.webp)

- **Light and language.** Obsidian Sanctum, Gilded Grimoire, Midnight Moss, Crimson Velvet and Abyssal Ink recolor the Three.js sky and the Anime.js Nocturne landscape together. A pre-paint script restores the saved palette before React mounts. Switch between English and Russian mid-scene.
- **Reasoning.** The Inspector offers controls the selected model supports, from **Auto** to effort levels and **Budget**. If a router rejects **Off** because reasoning is mandatory, Lorekeeper retries and flags hidden reasoning. **Two-pass** lets a local Ollama helper plan the reply.
- **Context window.** See the limit and its source, the exact output and thinking reserves, and estimates for the system prompt and history. Reported prompt usage calibrates future estimates for that model.

## II · Character and Persona Studios

![Seren’s four-tab editor, Mira’s live persona excerpt, the opening ritual, eight sampling sliders and a chronicle dissolving into embers](docs/media/studios-ritual-motion.webp)

Give Seren a voice in the two-column **Character Forging Studio**. Four tabs keep identity, behavior, openings and prompt rules beside a live card and token estimate. Import and export CharaCard V2/V3 in JSON or PNG. In **Persona Studio**, watch Mira’s profile become a **Prompt excerpt** as you write.

**Forge a New Chronicle** previews the opening prose alongside the provider, model and thinking controls. Compare **Opening I** and **II**, tune a shared eight-slider sampling preset, then use **Save & regenerate** to try a different turn. Archiving sweeps the entry away. Permanent deletion scatters it into Canvas ash and embers.

## III · Group lobbies and room threads

![A covered lobby and its AI cast, a move from Main hall to Kitchen, a scene divider, an attachment and the owner’s editing tools](docs/media/group-rp-rooms.webp)

An empty kitchen has a history. When Mira returns, the first message, reply or roll adds **✦ Scene resumed · Mira entered ✦**. Simply looking in leaves no trace.

- Seat **3–5 participants** in total, with 1–4 humans and 1–4 AI characters. Each AI has its own provider, model, thinking mode and director note. The Turn Director supports **Manual** and **Queue**.
- Split a lobby into **up to 12 rooms**. Each has its own history and speaker queue. The AI sees the current room’s dialogue. Players can visit other rooms and read their history.
- SQLite WAL preserves the scene. Server-sent events (SSE) carry live updates. WebP covers identify lobbies, and membership controls access to shared images.
- The owner can edit AI replies and their Thinking veils, and preview any character’s prompt in any room without moving the cast.

## IV · Polyhedral dice from d4 to d100

![The dice tray, a tumbling d20, paired percentile dice and Seren’s Perception check above her reply](docs/media/dice-3d-rolls.webp)

Pick a check, set a modifier and roll. The server draws the result with `crypto.randomInt`. Three.js builds numbered polyhedra, and Anime.js 5.1.0 drives the throw through `animejs/adapters/three`. The die bounces and settles with the result upright. A **d100** pairs tens (00–90) with units (0–9).

An AI can request `[[roll:d20+2 | Perception]]`. The same server rolls the die and places a result card above the prose. With `prefers-reduced-motion`, the card appears immediately.

## V · Guest stories and local Ollama

![The guest welcome screen, join form, solo Inspector with an attachment, GGUF resolution and Moondream2 captions](docs/media/guest-solo-mobile.webp)

**Choose your story** leads to a group invitation or a private 1-on-1 scene. Solo guests get provider readiness, context controls, thinking modes, presets, personas and attachments. Their scenes stay in the browser profile for that server address, outside the owner’s library. Generation still passes through the host and selected provider.

Paste a `huggingface.co` GGUF file URL or an `ollama.com` model URL into **Settings → Ollama** to preview the pull target. Install **Moondream2** with one click and enable local captions for text-only models.

<a id="start"></a>

## Quick start and remote play

Use **Node.js 24.12+** and Git. Copy the HTTPS URL from **Code** on this repository and paste it at the PowerShell prompt.

```powershell
git clone (Read-Host "Repository URL") Lorekeeper
Set-Location Lorekeeper
npm ci
.\start.ps1
```

On Windows, `start.cmd` also builds missing files and opens the studio. For a trusted LAN, launch with `.\start.ps1 -Lan`. On other platforms, run `npm run build`, `npm run build:server` and `npm start` after `npm ci`. Open the private link printed by the server and configure a provider in **Settings**.

> **Before inviting anyone** · Share the lobby link or six-character code. Keep the owner link private. Guest solo is on by default and can use your paid providers without a lobby code. Review **Settings → Studio & Sharing** first.

The [remote play guide](LOBBIES.md) covers LAN, Steam Porthole, Cloudflare Quick Tunnel and Tailscale. Quick Tunnels use polling in place of SSE.

<a id="architecture"></a>

## Architecture and security

| Layer | Implementation |
| --- | --- |
| Client | React 19, TypeScript 7.1.2 in strict ESNext mode, Vite 8. Fonts and visual assets ship locally. |
| Server | Node.js 24.12+, Express 5, `node:sqlite` in WAL mode, SSE for active stages. |
| Access | An owner link establishes an `HttpOnly`, `SameSite=Strict` cookie. A loopback connection through Steam Porthole alone grants no owner privileges. |
| Secrets | Provider keys stay on the server, encrypted at rest with AES-256-GCM. Protect the data directory and use a trusted network or encrypted transport. |
| Media and motion | `sharp` converts uploads to WebP. Three.js r188 renders the sky and dice. Anime.js 5.1.0 coordinates the motion. |

<a id="checks"></a>

## Verified engineering benchmarks

Measured on Node.js 26.15.1 with the locked dependencies. The browser suite uses seeded data and mocked providers. Live generation and model downloads can contact external services.

| Check | Result |
| --- | --- |
| `npm test` | 122 tests passed across 3 files |
| `npx tsc --noEmit` · `npm run build:server` | Type check and server compilation passed |
| `npm run build` | Vite gzip sizes in kB · entry JS **150.38** · CSS **17.07** · Three.js **140.30** · dice module **2.55** |
| `npm audit --omit=dev` | 0 known production vulnerabilities |
| `npm run verify` | Chromium and Camoufox · 386 matching keys per language · 0 external runtime requests in the suite |
| Motion probes | Chromium canvas DPR capped at 2× on a 3× device · 4 ambient timers before and after interaction · 0 requested frames with reduced motion |

[MIT License](LICENSE)
