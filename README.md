# MAKESEND LINE Booking Bot

LINE Messaging API chatbot (PoC) that lets customers book MAKESEND Express same-day delivery without leaving LINE chat. AI-powered free-form input — paste anything (text, photo of order slip, location share), the bot extracts recipients, sizes, services, and quotes the price using the live MAKESEND rate card.

## Stack

- **Node.js + Express** — webhook server
- **@line/bot-sdk** — LINE Messaging API
- **@anthropic-ai/sdk** — Claude Sonnet 4.6 for parsing free-form orders, vision OCR, size/service inference
- **cloudflared / ngrok** — local development tunnel (or deploy to Railway / Render / Fly for stable URL)

## Features

- 📅 Booking flow: date → time slot → pickup type → sender info → orders → confirm → invoice
- 💬 **Universal input** — text / image / LINE Location / Excel/CSV file
- 🤖 **AI parsing** — multi-recipient orders, phone fan-out, tax-ID skip, anti-hallucination
- 📏 **Auto sizing** — infers size (envelope / S60 / S80 / … / S200) and service (ambient / cool / frozen) from item description
- 💰 **Real MAKESEND rates** — pricing matrix by size × zone × service, with surcharges for special areas, fragile items, and pickup fee logic
- 🌍 **Zone detection** — Bangkok vs Greater Bangkok, with auto-rejection for out-of-zone addresses
- 🍰 **Fragile detection** — auto-tags cake / glass / electronics / flowers
- 🖨 **Waybill A6** — printable HTML labels per recipient (mobile-friendly)
- ✏️ **In-line edits** — adjust per-order size/service via `1 S100 cool` style commands

## Project structure

```
makesend-line-bot/
├── index.js          # Express server, LINE webhook, waybill route
├── flow.js           # State machine + universal input handler
├── messages.js       # Flex Message builders + time slot logic
├── ai.js             # Claude prompts + parsers (text + vision)
├── pricing.js        # MAKESEND pricing matrix + zone detection + surcharges
├── sizing.js         # Keyword-based size/service fallback
├── waybill.js        # A6 waybill HTML generator + in-memory store
├── branches.js       # MAKESEND branch list (placeholder)
├── parser.js         # Legacy text parser (unused; AI handles parsing)
├── package.json
├── .env.example      # Environment variable template
└── .gitignore
```

## Setup

```bash
# Install
npm install

# Configure secrets
cp .env.example .env
# → Fill in LINE creds + ANTHROPIC_API_KEY

# Start server
npm start
# Server: http://localhost:3000
# Webhook: http://localhost:3000/webhook
# Waybill: http://localhost:3000/waybill/:key
```

## LINE setup

1. Create a Messaging API channel at https://developers.line.biz/console/
2. Copy **Channel access token (long-lived)** and **Channel secret** into `.env`
3. Tunnel localhost (e.g., `cloudflared tunnel --url http://localhost:3000`)
4. Set the tunnel URL + `/webhook` as the channel's Webhook URL
5. Enable **Use webhook**, disable greeting/auto-reply messages

## Anthropic API

Get a key at https://console.anthropic.com/settings/keys → set `ANTHROPIC_API_KEY` in `.env`. Model: `claude-sonnet-4-6` (configurable in `ai.js`).

## State machine overview

```
IDLE
 → BOOKING_DATE → BOOKING_TIMESLOT → PICKUP_TYPE
   ├─ pickup → SENDER_INFO → SENDER_ADDRESS → COLLECTING_ORDERS
   └─ dropoff → WAITING_BRANCH → SENDER_INFO → COLLECTING_ORDERS
                                                ↓
                                              CONFIRM
                                                ├─ ✅ confirm → invoice + waybills
                                                ├─ 📏 ปรับขนาด → SIZE_EDIT
                                                ├─ ➕ เพิ่ม → COLLECTING_ORDERS
                                                └─ ✏️ ยกเลิก → reset
```

## Limitations / TODO

- **In-memory session + waybill store** — restarts lose state. Move to Redis / DB for production.
- **No real MAKESEND API integration** — orders aren't persisted to the actual booking system yet.
- **Frozen service** — flagged for phone contact (no auto-quote per official policy).
- **Excel parsing** — currently treats files as a marker; team imports manually.
- **Voice messages** — not yet supported (Anthropic API doesn't accept audio directly).
- **No payment integration** — invoice links to a placeholder URL.

## Pricing reference

Source-of-truth pricing data lives at https://www.makesend.asia/en/delivery-price/. The matrix in `pricing.js` is distilled from the public rate card (last verified 2026-05-06).

## License

UNLICENSED — internal MAKESEND project.
