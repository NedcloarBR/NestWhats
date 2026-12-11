---
sidebar_position: 3
title: Baileys
description: A WebSocket connection to WhatsApp, with no browser.
---

# Baileys

Baileys talks to WhatsApp over a WebSocket, with no browser anywhere. A session
costs megabytes rather than the gigabyte whatsapp-web.js needs, which is what
makes running many numbers on one server practical.

```bash npm2yarn
npm install @nestwhats/platform-baileys baileys
```

The peer range is `baileys@^7.2.1`. Baileys is published as `baileys` and
mirrored as `@whiskeysockets/baileys`; this package imports `baileys`, the name
Baileys itself recommends, so install that one and import its types from it.

:::info Upgrading from 1.x
1.x depended on `@whiskeysockets/baileys`. Swap the package and the imports —
`from '@whiskeysockets/baileys'` becomes `from 'baileys'` — and nothing else
changes. Sessions carry over.
:::

```typescript title="src/app.module.ts"
import { BaileysAdapterFactory } from '@nestwhats/platform-baileys';
import { NestWhatsClientConfig, NestWhatsModule } from 'nestwhats';

NestWhatsModule.forRoot({
  adapters: [new BaileysAdapterFactory({ authDir: '.baileys_auth' })],
  clients: [
    new NestWhatsClientConfig(BaileysAdapterFactory, { name: 'personal' }),
  ],
})
```

Each client keeps its own session, keyed by its name, so two clients never
share one. By default that is a `session-<name>` folder inside `authDir`; see
[Where credentials live](#where-credentials-live) for the stores meant for
production.

## Options

`BaileysAdapterOptions` extends Baileys' own `SocketConfig`, minus `auth` and
`browser`, which the adapter owns. Anything the library takes, the factory
takes; the table is what this package adds or reads itself.

| Option | Default | What it does |
|---|---|---|
| `authStore` | files in `authDir` | Where credentials live; see [below](#where-credentials-live) |
| `authDir` | `.baileys_auth` | The default store's folder, and where existing sessions are imported from |
| `importLegacySession` | `true` | Copy a client's `authDir` session into a new `authStore` on its first start |
| `phoneNumber` | — | Link by pairing code instead of QR |
| `printAuthData` | `true` | Print the QR or pairing code to the terminal |
| `deviceName` | `Ubuntu` | What the phone shows under *Linked devices* |
| `browserName` | `Chrome` | The browser shown next to it |
| `fetchLatestVersion` | `true` | Ask WhatsApp for the current Web version before connecting |
| `logLevel` | `error` | How much of Baileys' own logging reaches Nest |
| `rejectCalls` | `false` | Decline incoming calls automatically |
| `healthCheckIntervalMs` | `60000` | Check the socket is still open; 3 failures in a row report a drop. `0` turns it off |
| `passkey` | — | Signs WhatsApp's passkey challenge; see below |
| `passkeyTimeoutMs` | `60000` | How long to wait for an answer to `passkeyChallenge` |
| `chatStore` | `true` | Track the chat list; see [Listing chats](#listing-chats) |
| `chatStoreMax` | `1000` | Chats to keep, least recently active dropped first |
| `groupCache` | `true` | Remember group participants between sends |
| `groupCacheTtlMs` | `300000` | How long a cached participant list stays good |
| `messageCacheMax` | `2000` | Messages to remember, for resends and revokes |

`BaileysAdapterFactory` takes all of those plus `id`, which names the factory
(default `baileys`).

Options passed straight through to Baileys are worth knowing about too:
`syncFullHistory`, `markOnlineOnConnect`, `qrTimeout`, `keepAliveIntervalMs`,
`connectTimeoutMs` and `defaultQueryTimeoutMs` all appear in the adapter's
`optionsSchema`, so [the dashboard](../packages/dashboard.md) offers them when
creating a client. Three more came with Baileys 7.2: `autoImportGroupHistory`
imports every group history bundle sent to this account, `recentMessageCache`
sizes the cache that answers retry receipts, and `mediaUploadTimeoutMs`, in
`sendRaw`'s `sendOptions`, gives up on an upload host that stops making
progress.

:::warning Turn `reconnect` on
Baileys does not reconnect by itself: a closed socket is gone for good, and even
a successful pairing ends with WhatsApp closing it (`restartRequired`, 515). The
adapter builds a fresh socket each time the core's reconnect loop asks, so
without `reconnect: {}` on `NestWhatsModule.forRoot` a client stops at its first
drop — and a new one never gets past pairing.
:::

:::tip deviceName works here
In the whatsapp-web.js adapter these two are inert, because that library writes
them through a module WhatsApp Web dropped. Baileys sends them as the browser
triple, so they show up on the phone.
:::

## What the adapter remembers

Baileys keeps nothing between restarts and asks the application for what it
needs back. Three bounded caches answer that, and each is a plain option:

| Cache | Option | Why it exists |
|---|---|---|
| Messages | `messageCacheMax` | Answers Baileys' `getMessage`, so a recipient who could not decrypt one gets it resent instead of sitting on *waiting for this message*. Also backs revokes, read markers and poll votes. Content only, never media bytes. |
| Group metadata | `groupCache` | Baileys asks for a group's participant list every time it encrypts a message for it. Its own FAQ names that round trip per message as how accounts get rate-limited. Anything that changes the group drops the entry, so a stale list is never used. |
| Chats | `chatStore` | The conversations this client knows about, from the events WhatsApp sends. Metadata only, never messages. |

## Where credentials live

The default store is Baileys' `useMultiFileAuthState`, which Baileys no longer
recommends outside development: it is not safe across processes, a crash
mid-write leaves a corrupt file, and since 7.2 it keeps one file per message
secret. The adapter logs a warning while it is in use. Pick a store with
`authStore`:

| Store | For |
|---|---|
| `SqliteAuthStore({ dir })` | Baileys' own SQLite state, one file per client. Atomic and safe across processes. Needs `better-sqlite3`. |
| `createAuthStore({ … })` | The database the application already uses, through its own ORM or client |
| `MemoryAuthStore()` | Tests and throwaway clients; nothing survives a restart |
| `MultiFileAuthStore({ dir })` | The default. Development only. |

```typescript
import { BaileysAdapterFactory, SqliteAuthStore } from '@nestwhats/platform-baileys';

new BaileysAdapterFactory({ authStore: new SqliteAuthStore({ dir: '.baileys_auth' }) })
```

Switching costs no re-pairing: the first time a client starts unpaired in the
new store, its `session-<name>` folder in `authDir` is copied in, only read, and
the log says when it can be deleted.

For your own database, `createAuthStore` takes a backend of seven methods for
one session — `readCreds`, `writeCreds`, `read`, `write`, `entries`, `ids` and
`clear`. Values arrive already serialized as strings, so the backend only stores
them by `(session, type, id)`; the one requirement is that `write` applies a
batch whole or not at all. With `forRootAsync` the backend gets its database
handle by injection. [The package README](https://github.com/NedcloarBR/NestWhats/tree/master/packages/platform-baileys#where-credentials-live)
has a complete Prisma backend.

## Authenticating

By default a client shows a QR code. Set `phoneNumber` and it asks for an
8-digit code instead, entered under *Linked devices → Link with phone number*:

```typescript
new NestWhatsClientConfig(BaileysAdapterFactory, {
  name: 'business',
  options: { phoneNumber: '5511999998888' },
})
```

### Passkeys

Some accounts can only link a device by signing a WebAuthn challenge. Give the
factory a signer and it serves every client, virtual ones included:

```typescript
new BaileysAdapterFactory({ passkey: mySigner })
```

Without a signer the challenge arrives as an event, to be answered whenever you
can produce the assertion:

```typescript
@BaileysOn('passkeyChallenge')
public onChallenge(@Context() [, challenge]: ContextOf<'passkeyChallenge'>) {
  challenge.resolve(assertion);   // or challenge.reject()
}
```

`BaileysMessagingService` exposes `resolvePasskey` and `rejectPasskey` for the
same thing from outside a handler, and `passkeyResult` reports how the pairing
ended.

:::warning Undocumented protocol
The passkey handshake is not part of Baileys. This adapter speaks it directly
over the raw socket, and the field numbers come from observing WhatsApp Web.
It is verified against `7.0.0-rc14`; a change on WhatsApp's side can break it.
:::

## What it adds over a browser session

Two portable capabilities whatsapp-web.js does not have at all:

```typescript
await client.postStatus('good morning', { audience: [contactId] });

await client.subscribePresence(contactId);
client.on('presenceUpdate', ({ state, lastSeenAt }) => { /* … */ });
```

`lastSeenAt` is absent far more often than present, because WhatsApp hides it by
default. Treat its absence as "not visible", never as "never seen".

## Sending what only Baileys sends

`BaileysMessagingService` adds, by client name, what the portable contract has
no word for:

| Method | What it does |
|---|---|
| `sendHdMedia(chatId, media, hd)` | Sends `media`, then `hd` as its full-resolution copy |
| `sendAlbum(chatId, items)` | Two or more images and videos grouped as one album |
| `sendImagePoll(chatId, poll)` | A poll whose options are pictures; votes arrive as `pollVote` |
| `sendInteractive(chatId, content)` | Native flow buttons — quick replies or call-to-action — or a carousel of cards |
| `sendList(chatId, list)` / `sendReplyButtons(chatId, buttons)` | A single-select list, or the older reply buttons |
| `postStatus(content, { audience, mentions })` | A status mentioning up to five contacts or groups |
| `postGroupStatus(groupId, content, options)` | A status only the group's members see |
| `sendGroupHistory(groupId, receivers, options)` | The group's recent messages, for members who joined after them |
| `importGroupHistory(message)` | Imports a history bundle another member sent |
| `setGroupHistoryShareMode(groupId, mode)` / `setGroupHistoryToggle(groupId, on)` | Who may share the group's history, and whether this account offers it |
| `getPhoneNumber(id)` / `getLid(id)` | The other half of a LID ↔ phone pair, from what the account has stored |
| `getCatalog(businessId?, catalogOptions?)` / `getCollections(businessId?, limit?)` | A business's catalog, a page at a time, and its collections; this account's without an id |
| `getCommunities()` | The communities this account is in |
| `requestPhoneNumber(chatId)` / `sharePhoneNumber(chatId)` | Asks a LID-only contact for their number, or shares this account's |
| `sendRaw(chatId, content, options)` | Anything else, with Baileys' whole option surface |

```typescript
await this.baileys.sendInteractive(chatId, {
  body: 'How did we do?',
  nativeFlow: {
    buttons: [
      { type: 'quick_reply', id: 'good', text: 'Good' },
      { type: 'quick_reply', id: 'bad', text: 'Bad' },
    ],
  },
}, { client: 'support' });
```

The answer arrives as `interactiveReply`, see [Events](#events).

:::warning Buttons are a business feature
WhatsApp built buttons and lists for business accounts. WhatsApp Web renders
them from any sender, but the phone apps may disable or hide them — iOS in
particular — so test with the clients your users have. Templates are not
offered: WhatsApp shows them only from the Business API.
:::

A received message says what it is, on `BaileysMessage`:

| Member | Answers |
|---|---|
| `isStatus` | Any status, group statuses included |
| `isGroupStatus` / `statusKind` | A group status; `personal`, `group` or `channel` |
| `interactiveResponse` | What a button, list row or native flow answer carried |
| `statusMention` | Someone mentioned this chat in their status |
| `isGroupHistoryBundle` | A history bundle, ready for `importGroupHistory` |

`react()` and `delete(true)` on a group status send the flag WhatsApp needs for
it; a reply is an ordinary group message quoting it.

## Capabilities only Baileys has

The capability vocabulary is open, so this package registers its own rather than
hiding them behind `raw`:

| Capability | What it covers |
|---|---|
| `createCommunity` / `readCommunity` / `listCommunities` | Communities, the groups that hold groups |
| `readCatalog` | Business catalogs, this account's or another's |
| `createNewsletter` / `readNewsletter` | Channels, by id or invite code |
| `joinGroup` | Joining a group by invite code |
| `previewInvite` | Looking at a group before joining it |
| `setDisappearing` | The account's default timer for new chats |
| `rejectCall` | Declining an incoming call |
| `groupHistory` | Sending a group's history to new members |
| `readPrivacy` / `setPrivacy` | The account's privacy settings |

They are checked and derived exactly like the built-in ones:

```typescript
if (client.supports('createCommunity')) {
  await client.createCommunity('Neighbourhood');
}
```

## Listing chats

`getChats()` returns the direct conversations this client has seen, plus every
group it is in.

Baileys is stateless by design, and its documentation is explicit that keeping
a chat list is the application's job — so the adapter keeps one, from the
events WhatsApp sends. That store is what fills a chat's name, unread count,
archived, pinned, muted and last-activity fields, and what lets a direct
conversation be listed at all. Groups are asked for on top of it, because
WhatsApp answers for them on request and their metadata carries the subject and
the participants.

Set `chatStore: false` and the method falls back to groups only.

```typescript
const chats = await client.getChats();
const unread = chats.filter((chat) => chat.unreadCount > 0);

await chats[0].archive();
await chats[0].mute(8 * 60 * 60 * 1000);
await chats[0].markRead();
```

:::note A fresh session knows nothing
The store fills from history sync and from traffic, so a client that has just
linked lists little until WhatsApp has sent it something. `syncFullHistory`
decides how much arrives on that first link.
:::

## Events

Every Baileys event is available and typed through `@BaileysOn`, under a
camel-cased name — `message-receipt.update` becomes `messageReceiptUpdate`:

```typescript
@BaileysOn('messagesUpdate')
public onUpdate(@Context() [, updates]: ContextOf<'messagesUpdate'>) {}
```

The native list is derived from Baileys' own `BaileysEventMap`, and a compile
check fails the build naming any event the dependency adds and this package has
not listed.

Four events come from no Baileys event at all:

| Event | Carries |
|---|---|
| `passkeyChallenge` | WhatsApp asked for the account's passkey and no signer is configured |
| `passkeyResult` | How a passkey pairing ended |
| `pollVote` | Someone voted on a poll, with the whole tally |
| `interactiveReply` | `{ response, message }` when someone taps a button, a list row or a native flow |

```typescript
@BaileysOn('pollVote')
public onVote(@Context() [, vote]: ContextOf<'pollVote'>) {}
```

A vote is encrypted against the poll it answers, so `pollVote` only fires while
that poll is still in the message cache — `messageCacheMax` is what decides how
far back that reaches.

:::note `call` needs `@BaileysOn`
`call` is deliberately left out of the global event augmentation. The
whatsapp-web.js package declares an event of the same name with a different
payload, and two augmentations disagreeing on one property is a compile error
in any application that installs both. The event still fires;
`@BaileysOn('call')` types it, `@On('call')` does not. The portable
[`callUpdate`](../core/listeners.md#base-events) is derived from it, with the
group and, for a LID caller, the phone number when known.
:::

## Disconnects

The code Baileys closes with maps onto the portable kinds: `loggedOut` (401) is
`logged_out`, `restartRequired` (515) `restart_required`, `forbidden` (403)
`forbidden`, `connectionLost` and `timedOut` (408) `connection_lost`,
`connectionReplaced` (440) `conflict`. `badSession` (500) stays `unknown` and
is retried: since Baileys 7.2 it means a server-side error, not rejected
credentials. On `logged_out` the session is cleared, so the next start asks for
a QR instead of failing the same way.

## Reaching Baileys directly

`BaileysMessagingService.sendRaw` sends any `AnyMessageContent` with the full
option surface, with ids normalised first:

```typescript
await this.baileys.sendRaw(chatId, { text: 'hi', mentions: [id] });
```

The socket itself is on `client.raw`.
