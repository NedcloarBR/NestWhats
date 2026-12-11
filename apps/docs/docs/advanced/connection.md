---
sidebar_position: 2
title: Connection lifecycle
description: Status, disconnect reasons, debouncing and reconnection.
---

# Connection lifecycle

An adapter reports state; the core decides what it means.

## Status

```typescript showLineNumbers
enum ClientStatus {
  Initializing,
  QrReceived,           // waiting for a scan
  PairingCodeReceived,  // waiting for a code on the phone
  Authenticated,        // credentials accepted, not usable yet
  Ready,                // connected and able to send
  Disconnected,
}
```

`ClientsRegistryService` always reflects reality immediately, debounce or not —
a dashboard should show a client as down the moment it drops.

## Disconnect reasons

`DisconnectReason` normalises across platforms so a handler can act without
knowing which is underneath. Reconnecting is pointless after a logout, and
prompting for a new QR is wrong after a flaky network.

| `DisconnectKind` | Meaning |
|---|---|
| `LoggedOut` | Credentials revoked; must authenticate again |
| `AuthFailure` | The platform rejected the credentials |
| `RestartRequired` | Expected restart; the platform reconnects itself |
| `Forbidden` | The account is refused — blocked, or ineligible |
| `ConnectionLost` | Transport dropped; usually transient |
| `Conflict` | Another session took over |
| `Paused` | `pause()` was called; nothing reconnects until `resume()` |
| `Unknown` | |

```typescript
@On('disconnected')
public onDrop(@Context() [, reason]: ContextOf<'disconnected'>) {
  if (isTerminalDisconnect(reason)) {
    this.alerts.send('needs a new QR code');
  }
}
```

The platform's own code and wording stay on `reason.code` and `reason.message`
for logs.

## Ignoring brief drops

Platforms that reconnect on their own drop and recover within seconds. Without
help, every flap gives handlers a `disconnected`/`ready` pair for something that
never really went away.

```typescript
NestWhatsModule.forRoot({ disconnectDebounceMs: 30_000 })
```

A reconnect inside the window cancels the announcement — and the recovery events
are swallowed too, because from a handler's point of view nothing happened. A
terminal reason always announces immediately, since no reconnect is coming.

## Reconnecting

Off by default: a platform that retries internally should keep owning it, and
turning this on would race its own attempts. Neither shipped platform retries:
whatsapp-web.js simply stops, and a closed Baileys socket is gone for good —
including the one WhatsApp closes right after pairing. Turn it on for both.

```typescript
NestWhatsModule.forRoot({
  reconnect: {},   // 1s doubling to 60s, never after a logout, 4 clients at a time
})
```

One timer at a time, and nothing fires for a client that came back while the
timer was pending.

| Option | Default | What it does |
|---|---|---|
| `baseDelayMs` / `maxDelayMs` | `1000` / `60000` | First delay, doubling up to the ceiling |
| `maxAttempts` | unlimited | Give up after this many attempts in a row |
| `forbiddenAfter` | `3` | Refusals in a row before the long cooldown; a single one is often transient |
| `forbiddenCooldownMs` | `300000` | How long to leave a refused account alone |
| `maxPairingAttempts` | unlimited | Give up after this many drops while waiting for a QR scan or pairing code |
| `concurrency` | `4` | Clients reconnecting at once, across the whole module |
| `slotTimeoutMs` | `20000` | How long one reconnect may hold its place in that limit |
| `jitter` | `0.2` | Random share added to each delay |

A network blip drops every client together. `concurrency` brings them back in
waves rather than in one burst, which is what the platform would read as abuse.
A reconnect keeps its place until the client is up, asks for a QR or pairing
code, or drops again.

With `maxPairingAttempts`, a QR nobody scans stops being renewed after that many
rounds; call `initialize()` (or restart the client from the dashboard) to start
over.

Each attempt is logged with the reason the client dropped, such as
`Reconnecting in 1s (attempt 1): connection_lost (408 Connection was lost)`.

## Shutdown

```typescript
app.enableShutdownHooks();
```

Without it, Ctrl+C leaves browsers and sockets behind. The whatsapp-web.js
adapter additionally disables puppeteer's own signal handlers, which would
otherwise call `process.exit()` before Nest could run its hooks.

## Health checks

```typescript title="src/health.controller.ts"
@Get('health')
@HealthCheck()
public check() {
  return this.health.check([() => this.whatsapp.isHealthy('whatsapp')]);
}
```

`NestWhatsHealthIndicator` reports every client's status through
[Terminus](https://docs.nestjs.com/recipes/terminus), Nest's health-check
package.
