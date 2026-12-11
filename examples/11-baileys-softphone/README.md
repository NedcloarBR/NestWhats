# 11 · Baileys contact centre

A small contact centre: each operator has a WhatsApp number of their own, signs
in, and takes and makes calls from a softphone in the browser, with audio and
video. The backend owns everything — the numbers, the sign-in, which operator
drives which line, the call history — and the page is just a client of its API.

```bash
cp operators.example.json operators.json   # one entry per operator; edit the tokens
npm install && npm run build && npm start
```

Each line prints its QR code in the terminal: link each operator's phone to
their line. Then open <http://localhost:3000> and sign in with an operator's
token. Without `operators.json` there is one operator, whose token is
`SOFTPHONE_TOKEN`.

## Try it

| Do | What happens |
|---|---|
| Call an operator's number from another phone | Their page rings; answer with or without video |
| Type a number and press call | The page calls it, with audio both ways |
| Turn the camera on during a call | Your camera goes out, theirs comes in |
| Hang up | The call shows up in **Recent calls**, kept by the backend |
| Close the tab | The call is hung up |

Use Chrome or Edge: the page relies on WebCodecs for video and on an
`AudioContext` at 16 kHz for audio.

## What to look at

The backend, in `src/`:

| File | What it does |
|---|---|
| `app.module.ts` | One NestWhats client per number, built from the operator list, and `VoipBridgeModule` |
| `phone.gateway.ts` | The softphone's WebSocket: signs the operator in, then attaches the socket to their own line |
| `api.controller.ts` | `GET /api/me` and `GET /api/calls`, with the operator's token as a bearer token |
| `call-history.service.ts` | Records every call from the line's `callStarted` and `callEnded` — the phone's own history does not show calls taken on a linked device |
| `operators.ts` | The operator list; a real deployment uses its own sign-in instead of a file of tokens |

NestWhats only provides the line: `VoipBridgeService.attach()` binds a socket
to a client's calls and speaks the VoIP bridge protocol on it. Where the socket
lives, who may open it and what is recorded are this application's choices.

The page, in `public/`, is plain modules with no build step:

| File | What it does |
|---|---|
| `bridge.js` | The VoIP bridge protocol: JSON commands and events, binary media frames with an 8-byte header |
| `audio.js`, `worklets.js` | Microphone out and speaker in at 16 kHz, with a jitter buffer and voice levels |
| `video.js` | Camera to H.264 and the other side's H.264 to a canvas, with WebCodecs |
| `app.js` | Signing in through the API, dialling, ringing, the call and its controls |

Video costs bandwidth both ways, and calls also ring on the phone that owns
each number: give operators numbers used for nothing else.
