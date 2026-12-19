<h1 align="center">
  <br>
  <img width="35" src="https://github.com/NedcloarBR/NestWhats/blob/master/assets/logo.png?raw=true"> @nestwhats/platform-baileys
  <br>
</h1>

<h3 align="center"><b><a href="https://baileys.wiki/">Baileys</a></b> adapter for <b><a href="https://www.npmjs.com/package/nestwhats">NestWhats</a></b></h3>

<p align="center">
  <a href="https://github.com/NedcloarBR/NestWhats/blob/master/License">
    <img src="https://img.shields.io/github/license/NedcloarBR/NestWhats" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@nestwhats/platform-baileys">
    <img src="https://img.shields.io/npm/v/%40nestwhats%2Fplatform-baileys" alt="npm version">
  </a>
  <a href="https://nedcloarbr.github.io/NestWhats/docs/platforms/baileys">
    <img src="https://img.shields.io/badge/docs-nestwhats-c11e43" alt="Documentation">
  </a>
</p>

<p align="center">
  <b><a href="https://nedcloarbr.github.io/NestWhats/docs/platforms/baileys">Read the documentation</a></b>
</p>

## ❓ About

This package connects [NestWhats](https://www.npmjs.com/package/nestwhats) to WhatsApp through [Baileys](https://github.com/WhiskeySockets/Baileys), which speaks the WhatsApp Web protocol directly over a WebSocket — no browser, no Puppeteer.

> [!IMPORTANT]
> **It is not guaranteed you will not be blocked by using this method. WhatsApp does not allow bots or unofficial clients on their platform, so this shouldn't be considered totally safe.**

> [!NOTE]
> Tested against `baileys` **7.2.4**; the peer range is `^7.2.4`, since 7.2.2 fixed a security issue. 6.x is a different API and is not supported.

## ⬇️ Installation

> [!NOTE]
> NodeJS `v20.19+` is required

```bash
$ npm i nestwhats @nestwhats/platform-baileys baileys
$ yarn add nestwhats @nestwhats/platform-baileys baileys
$ pnpm add nestwhats @nestwhats/platform-baileys baileys
```

Baileys is published as `baileys`, and mirrored as `@whiskeysockets/baileys`. This package imports `baileys`, the name Baileys itself recommends, so that is the one to install — and the one to import its types from.

### Upgrading from 1.x

1.x depended on `@whiskeysockets/baileys`. Swap the package and the imports; nothing else changes, and sessions carry over:

```bash
$ npm uninstall @whiskeysockets/baileys && npm i baileys@^7.2.4
```

```diff
- import { type WAMessage } from '@whiskeysockets/baileys';
+ import { type WAMessage } from 'baileys';
```

## ⚙️ Usage

```typescript
import { Module } from '@nestjs/common';
import { NestWhatsClientConfig, NestWhatsModule } from 'nestwhats';
import { BaileysAdapterFactory } from '@nestwhats/platform-baileys';

@Module({
  imports: [
    NestWhatsModule.forRoot({
      adapters: [new BaileysAdapterFactory({ authDir: '.baileys_auth' })],
      clients: [
        new NestWhatsClientConfig(BaileysAdapterFactory, { name: 'personal', prefix: '!' }),
        new NestWhatsClientConfig(BaileysAdapterFactory, {
          name: 'business',
          prefix: '/',
          options: { phoneNumber: '5511999998888' },
        }),
      ],
      reconnect: {},
    }),
  ],
})
export class AppModule {}
```

> [!IMPORTANT]
> **Turn `reconnect` on.** Baileys does not reconnect by itself: a closed socket is gone for good, and even a successful pairing ends with WhatsApp closing the socket with `restartRequired` (515). The adapter reports each drop through `connectionUpdate` and builds a fresh socket every time `initialize()` is called; the core's reconnect loop is what calls it. Without `reconnect`, a client stops at its first drop — and a brand-new client never gets past pairing.

### What it can and cannot do

Being a socket it implements every optional method in the contract. Everything answers true: media, presence indicators, read receipts, revokes, chat and contact lookup, logout, group creation and management, profile name/photo/about, blocking — and the two things a browser session cannot do, **posting to status** (`postStatus`) and **subscribing to presence** (`subscribePresence`, with `presenceUpdate` carrying "last seen"). It also implements `message.edit` (text and captions), `message.forward`, `message.react`, `message.downloadMedia`, `message.getQuotedMessage` and `chat.description`.

What Baileys has that the core has no name for is added to the vocabulary rather than hidden behind `raw`:

| Capability | Method | What it does |
|---|---|---|
| `createCommunity` | `createCommunity(subject, description)` | Starts a community — a group that holds groups. Comes back as a chat with the group and community operations on it. |
| `readCommunity` | `getCommunity(id)` | Fetches a community this account is in, as the same chat. `undefined` otherwise. |
| `listCommunities` | `getCommunities()` | The communities this account is in, as chats. |
| `scheduleMessage` | `scheduleMessage(chatId, content, at)` | Text, or one image or video, that WhatsApp posts at `at` (a `Date` or unix seconds). `unscheduleMessage(chatId, messageId)` cancels it until then. Baileys keeps what cancelling needs in `scheduledMessageCache`, in memory unless you pass a persistent store in the options. Scheduled messages from others reach `messageUpsert` once posted. |
| `usernames` | `getUsername()` | This account's username, whether it is active or reserved, and its key — the PIN people need besides the username to start a chat. `setUsername`, `removeUsername`, `checkUsernameAvailability` (with suggestions), `setUsernameKey` and `removeUsernameKey` change them. `resolveUsername(username, key?)` answers who has one, as a canonical LID id, or `{ keyRequired: true }`; `getUsernames(...ids)` asks for contacts' usernames, and `contact.username` shows what WhatsApp has shared. As numbers become private, a username is how people find an account. |
| `assignChats` | `assignChat(chatId, agent)` | Hands a WhatsApp Business chat to one of the account's agents — its devices — and `unassignChat` takes it back. `getAgents()`, `getChatAssignment(chatId)` and `getAssignedChats(agent)` read them; `agentUpdate` and `chatAssignmentUpdate` follow the changes made anywhere. |
| `readCatalog` | `getCatalog(businessId?, { limit, cursor }?)` | One page of a business's products — this account's when the id is omitted — and the `nextCursor` for the next page. `getCollections(businessId?, limit?)` gives the catalog's collections. |
| `manageCatalog` | `createProduct(product)` | Adds a product to this account's catalog: name, description, price, currency and images, plus `retailerId`, `url`, `isHidden` and `originCountryCode`. `updateProduct(id, product)` replaces one, and `deleteProducts(...ids)` removes them and answers how many went. |
| `createNewsletter` | `createNewsletter(name, description?)` | Starts a channel. Comes back as a `BaileysNewsletter`. |
| `readNewsletter` | `getNewsletter(idOrInviteCode)` | Fetches a channel by canonical `…@newsletter` id, or by the invite code after `whatsapp.com/channel/` for one this account does not follow yet. |
| `joinGroup` | `joinGroup(inviteCode)` | Joins a group by its invite code and answers the canonical id. |
| `previewInvite` | `getInviteInfo(inviteCode)` | What a group looks like from outside, before joining. |
| `setDisappearing` | `setDefaultDisappearing(seconds)` | The account's default disappearing timer for new chats. |
| `rejectCall` | `rejectCall(callId, callerId)` | Declines an incoming call, with the id from the `call` event. The `rejectCalls` option does it for every call automatically. |
| `groupHistory` | `sendGroupHistory(groupId, receivers, options)` | Sends a group's recent messages to members who joined after them. |
| `readPrivacy` | `getPrivacySettings()` | The account's privacy settings — last seen, online, profile picture, about, status, read receipts, group add, calls, messages — as `BaileysPrivacySettings`. |
| `setPrivacy` | `setPrivacySettings(partial)` | Changes any of them; the rest are left alone. The values are WhatsApp's own: `all`, `contacts`, `contact_blacklist`, `none`, and per-setting variants. |

All are registered on import, so `client.supports('rejectCall')` is typed and derived like a built-in one, and the dashboard lists them.

Managing a community or a channel lives on the structure, the way group management lives on the chat. A community is a `BaileysChat` whose `isCommunity` is true; besides the group operations it has `getLinkedGroups`, `linkGroup`, `unlinkGroup` and `createLinkedGroup`, all absent on a plain group so `if (chat.linkGroup)` answers per chat:

```typescript
const community = await client.getCommunity('120363@group');
if (community?.createLinkedGroup) {
  const support = await community.createLinkedGroup('Suporte', ['5511999998888@user']);
  await community.linkGroup(existingGroupId);
  for (const group of await community.getLinkedGroups()) console.log(group.name, group.size);
}
```

A `BaileysNewsletter` carries what a follower can do — `follow`, `unfollow`, `mute`, `unmute`, `react(serverId, emoji)` — and what an admin can do — `post(content, { subscriberOnly })`, `editPost(post, text)`, `deletePost(post)`, `setName`, `setDescription`, `setPicture`, `removePicture`, `transferOwnership`, `delete` — plus `inviteCode`, `subscriberCount`, `isVerified`, `isMuted`, `channelHandle`, `role` (what this account is to the channel), and `getSubscriberCount()` for a fresh number. WhatsApp answers at call time whether this account may. Posts from followed channels arrive through `messagesUpsert` with a `…@newsletter` chat id; there is no method to fetch past posts, since Baileys returns the raw stanza for that and does not decode it.

```typescript
const channel = await client.getNewsletter('0029VaAbCdEfGhIjKlMnOp');  // invite code
await channel?.follow();
```

```typescript
await client.setPrivacySettings({ lastSeen: 'contacts', readReceipts: 'none' });
const { online } = await client.getPrivacySettings();
```

Declining calls is the one most bots want on by default; `rejectCalls: true` hangs up on every offer as it arrives, skipping calls this account places from another device, and the `call` event still fires so a handler can answer with a message:

```typescript
@BaileysOn('call')
public async onCall(@Context() [client, calls]: ContextOf<'call', BaileysEvents>) {
  for (const call of calls) {
    if (call.status === 'offer') await client.sendMessage(toCanonicalJid(call.from), 'Não atendo chamadas.');
  }
}
```

### Managing a chat

Archiving, pinning, muting, marking read or unread, clearing and deleting are **conversation** operations, not group ones, so every `BaileysChat` has them — a direct chat as much as a group:

```typescript
const chat = await client.getChat('5511999998888@user');

await chat.archive();                        // archive(false) to undo
await chat.pin();
await chat.mute(MuteDuration.EightHours);    // mute(null) to unmute
await chat.markRead();                       // markUnread() for the blue dot
await chat.clearMessages();                  // empties it, keeps the chat
await chat.delete();                         // removes it from the list
```

WhatsApp syncs these across the account's devices against the last message it saw, so `archive`, `markRead`, `markUnread`, `clearMessages` and `delete` need a message this client has seen in that chat. When there is none the call throws saying so, rather than sending a malformed modification — a wrong one risks the account being logged out of every device. `pin` and `mute` carry no marker and always work.

Disappearing messages are per chat and work on both kinds, through whichever call WhatsApp wants for that kind:

```typescript
await chat.setDisappearing(DisappearingDuration.SevenDays);  // Off to stop
await client.setDefaultDisappearing(DisappearingDuration.TwentyFourHours);  // new chats
```

On the message itself: `star()` / `star(false)`, and `pin(seconds)` / `unpin()` for pinning a message to the top of the chat (WhatsApp allows 24 hours, 7 days or 30 days).

Group-only operations stay on a group, answered by the member itself (`if (chat.addParticipants)`): participants, subject, description, picture, invite code, leaving, and the settings — `setAnnouncementOnly`, `setLocked`, `setMemberAddMode`, `setJoinApprovalMode`, `getJoinRequests` and `reviewJoinRequests`. Joining one from the outside is on the client: `getInviteInfo(code)` to look first, `joinGroup(code)` to go in.

### What the adapter does to keep the account healthy

Three of Baileys' socket options are the difference between a bot that works and one that gets throttled, and its documentation is blunt about all three. The adapter sets them itself, and each can be overridden by passing your own:

- **`cachedGroupMetadata`.** Baileys asks WhatsApp for a group's participant list *every time* it encrypts a message for that group; Baileys' own FAQ names that round trip per message as how accounts get rate-limited sending in groups. The adapter caches it for five minutes and drops the entry whenever `groups.update` or `group-participants.update` says the group changed, so a stale list is never used to encrypt. `groupCache: false` turns it off.
- **`getMessage`.** When a recipient cannot decrypt a message, WhatsApp asks the sender to re-encrypt it. With no answer the message sits on their side as "waiting for this message" forever — the most common complaint in the FAQ. The adapter answers from the message cache, which is also what makes poll votes readable. `messageCacheMax` (default 2000) sizes it; content only, never media bytes.
- **`msgRetryCounterCache`.** Baileys builds one per socket. This adapter rebuilds the socket on every reconnect, so a counter left to it resets each time and a message that can never be decrypted retries forever. The adapter keeps one for the life of the client instead.

Two more things it does on its own, because a reconnect otherwise loses them quietly:

- Presence subscriptions are re-sent after reconnecting. They last only as long as a connection, so without this `presenceUpdate` stops arriving after the first drop.
- The blocklist is tracked from `blocklist.set` and `blocklist.update`, which is what fills `contact.isBlocked`. It reads `undefined` until WhatsApp has sent it.

### The chat list, and what the adapter keeps

Baileys is a stateless socket by design: it reports what happens and stores nothing, and [its documentation](https://baileys.wiki/concepts/data-store) is explicit that keeping that state is the application's job. For NestWhats that layer is the adapter, so it does it — on by default, metadata only, never messages:

- `getChats()` lists direct conversations *and* groups. The groups are also asked for directly, so they are there before any history sync arrives.
- `chat.name`, `unreadCount`, `markedUnread`, `archived`, `pinned`, `muted`, `mutedUntil` and `lastMessageAt` come from it, and `getChat` on a known chat costs no round trip.
- `chatStore: false` turns it off, and then only groups can be listed and those fields read `undefined`. `chatStoreMax` (default 1000) bounds it, dropping the least recently active first — a history sync can deliver far more than anyone lists.

The store is built from `messaging-history.set`, `chats.upsert`, `chats.update` and `chats.delete`, so it is as complete as what WhatsApp has sent this session. It is not a database: it lives in memory, starts empty on boot and fills as history syncs, and a chat nobody has touched since may not be in it.

Messages are the other thing Baileys does not keep, and two operations need one:

- `revokeMessage(id)` works for a message seen since the client connected. For anything else, use `message.delete(true)` on the message itself.
- `sendSeen(chatId)` marks the chat read up to the last message *received* from it since the client connected. Nothing received yet means nothing to mark, and the call is a logged no-op.

`getChat` and `getContact` answer only as far as the socket can tell: a chat in the store, a phone number checked with WhatsApp, a LID through the mapping the socket has learned. Anything else is `undefined` rather than an invented object.

### Adapter options

`BaileysAdapterOptions` extends Baileys' own [`SocketConfig`](https://baileys.wiki/docs/socket/configuration) — `syncFullHistory`, `markOnlineOnConnect`, the timeouts, the caches, `getMessage` — with:

| Option | Type | Default | Description |
|---|---|---|---|
| `authStore` | `BaileysAuthStore` | files in `authDir` | Where credentials live. See [Where credentials live](#where-credentials-live). |
| `authDir` | `string` | `.baileys_auth` | The default file store's folder: each client keeps a `session-<name>` folder inside it. With another `authStore`, where existing sessions are imported from. |
| `importLegacySession` | `boolean` | `true` | With another `authStore`, copy a client's `session-<name>` folder into it the first time it starts unpaired. |
| `phoneNumber` | `string` | — | Link by pairing code instead of QR: the number to link, with country code, punctuation ignored. |
| `printAuthData` | `boolean` | `true` | Prints the QR code — or the pairing code — in the terminal, prefixed with the client name. |
| `deviceName` | `string` | `Ubuntu` | What the phone shows under *Linked devices* as the device. |
| `browserName` | `string` | `Chrome` | The browser shown next to it. |
| `fetchLatestVersion` | `boolean` | `true` | Look up the current WhatsApp Web version before connecting; falls back to the one bundled with Baileys. Ignored when `version` is set. |
| `logLevel` | `silent` … `trace` | `error` | How much of Baileys' own logging reaches Nest's `Logger`. Ignored when a `logger` is given. |
| `passkey` | `PasskeyAssertionSigner` | — | Signs WhatsApp's passkey challenge, `(requestOptions, { clientName, phoneNumber })`. Set on the factory it serves every client. Without it the `passkeyChallenge` event is emitted instead. |
| `passkeyTimeoutMs` | `number` | `60000` | How long to wait for an answer to `passkeyChallenge`. |
| `rejectCalls` | `boolean` | `false` | Declines every incoming call as it arrives. |
| `healthCheckIntervalMs` | `number` | `60000` | How often to check the socket is still open. Three closed readings in a row end it and report a `ConnectionLost` drop, so `reconnect` brings it back. Catches a WebSocket that died without Baileys noticing. `0` turns it off. |
| `chatStore` | `boolean` | `true` | Track the chat list from WhatsApp's own events. Off, only groups can be listed. |
| `chatStoreMax` | `number` | `1000` | How many chats to keep; least recently active dropped first. |
| `groupCache` | `boolean` | `true` | Cache group participant lists between sends. |
| `groupCacheTtlMs` | `number` | `300000` | How long a cached participant list stays good. |
| `messageCacheMax` | `number` | `2000` | How many messages to remember for resends, revokes, markers and poll votes. Also what `sendGroupHistory` picks from by default. |
| `voip` | `boolean \| 'off' \| 'outgoing' \| 'full' \| BaileysVoipOptions` | `false` | Voice and video calls through `baileys-voip`, with their mode and limits. See [Calls](#-calls). |

Baileys' own options that matter for 7.2's features pass straight through: `autoImportGroupHistory` imports every group history bundle sent to this account, `recentMessageCache` sizes the cache that answers retry receipts, and `mediaUploadTimeoutMs` (in `sendRaw`'s `sendOptions`) gives up on an upload host after that long without progress.

`auth` and `browser` are the adapter's to build and cannot be passed. `BaileysAdapterFactory` takes all of the above plus `id`, which names the factory (default `baileys`); give a second factory its own id to register the same platform twice with different configuration.

Credentials are never shared: every client's adapter opens its own session, keyed by the client's name, in its own `initialize()`. The one shared object that holds state, `authStore`, scopes everything by that key.

### Where credentials live

By default each client keeps its credentials in a `session-<name>` folder inside `authDir`, through Baileys' `useMultiFileAuthState`. Baileys no longer recommends it outside development — it is not safe across processes, and a crash mid-write leaves a corrupt file (`AuthFileCorruptError`) that stops the session from loading — so the adapter logs a warning at startup while it is in use. Pick a store with `authStore`:

| Store | For |
|---|---|
| `SqliteAuthStore({ dir, driver? })` | Baileys' own `useSqliteAuthState`, one `session-<name>.sqlite` per client. Atomic and safe across processes. Runs on `better-sqlite3` when it is installed, otherwise on Node's built-in `node:sqlite` (Node 22.13+); `driver` picks one. Both read the same files. |
| `createAuthStore({ … })` | The database the application already uses, through its own ORM or client. |
| `MemoryAuthStore()` | Tests and throwaway clients: nothing survives a restart. |
| `MultiFileAuthStore({ dir })` | The default. Development only. |

Switching costs no re-pairing: the first time a client starts unpaired in the new store, its `session-<name>` folder in `authDir` is copied in (`importLegacySession: false` turns this off). The folder is only read, and the log says when it can be deleted.

For your own database, implement the seven methods of `AuthRecordBackend` for one session and hand them to `createAuthStore`. Values arrive already serialized as strings — Buffers and protobufs included — so the backend only stores and returns them; the one requirement is that `write` applies a batch whole or not at all. With `forRootAsync`, whatever the backend needs is injected:

```typescript
import { type AuthRecordBackend, BaileysAdapterFactory, createAuthStore } from '@nestwhats/platform-baileys';

// One table: session_id, type, id, value — primary key (session_id, type, id).
// Credentials go in the same table under type '__creds__'.
function prismaBackend(prisma: PrismaService, sessionId: string): AuthRecordBackend {
  const rows = prisma.baileysAuth;
  const where = (type: string, id: string) => ({ sessionId_type_id: { sessionId, type, id } });
  return {
    readCreds: async () => (await rows.findUnique({ where: where('__creds__', '') }))?.value,
    writeCreds: async (value) => {
      await rows.upsert({ where: where('__creds__', ''), create: { sessionId, type: '__creds__', id: '', value }, update: { value } });
    },
    read: async (type, ids) => {
      const found = await rows.findMany({ where: { sessionId, type, id: { in: ids } } });
      return new Map(found.map((row) => [row.id, row.value]));
    },
    write: async (changes) => {
      await prisma.$transaction(changes.map(({ type, id, value }) =>
        value === null
          ? rows.deleteMany({ where: { sessionId, type, id } })
          : rows.upsert({ where: where(type, id), create: { sessionId, type, id, value }, update: { value } }),
      ));
    },
    entries: async function* (type) {
      for (const row of await rows.findMany({ where: { sessionId, type } })) yield [row.id, row.value] as const;
    },
    ids: async function* (type) {
      for (const row of await rows.findMany({ where: { sessionId, type }, select: { id: true } })) yield row.id;
    },
    clear: async () => {
      await rows.deleteMany({ where: { sessionId, type: { not: '__creds__' } } });
    },
  };
}

NestWhatsModule.forRootAsync({
  inject: [PrismaService],
  useFactory: (prisma: PrismaService) => ({
    adapters: [
      new BaileysAdapterFactory({
        authStore: createAuthStore({
          kind: 'prisma',
          backend: (sessionId) => prismaBackend(prisma, sessionId),
          remove: async (sessionId) => {
            await prisma.baileysAuth.deleteMany({ where: { sessionId } });
          },
        }),
      }),
    ],
    clients: [new NestWhatsClientConfig(BaileysAdapterFactory, { name: 'personal' })],
    reconnect: {},
  }),
  clientNames: ['personal'],
});
```

The same shape fits TypeORM, Drizzle, Mongoose, Redis or anything else that can store strings by key. For a store that needs more control than records — its own handles to open and close — implement `BaileysAuthStore` (`open` and `remove`) directly.

### Authenticating

By default a client shows a QR code. Set `phoneNumber` and it asks for an 8-digit pairing code instead, which the phone accepts under *Linked devices → Link with phone number*. The code is requested from inside Baileys' first `qr` update — the moment the socket is ready for it — and once per socket, since the QR refreshes every few seconds and each refresh would otherwise mint a new code.

Either way the value reaches handlers through `connectionUpdate` — as `qr` with `ClientStatus.QrReceived`, or as `pairingCode` with `ClientStatus.PairingCodeReceived` — and the dashboard shows whichever applies. In the dashboard this is a radio: picking **Pairing code** shows the phone number, picking **QR code** shows the QR settings; fields of the other mode are hidden and never submitted.

A successful pairing is reported as `authenticated`, followed by a `disconnected` with `kind: restart_required` — WhatsApp closes the socket after pairing — and `ready` on the reconnect. A restored session goes straight to `ready`.

### Pairing by passkey

Some accounts can no longer link a device by QR or pairing code alone: WhatsApp answers the pairing-code request with a WebAuthn challenge, and the link only completes once the account's **passkey** has signed it. Baileys knows nothing about this flow; the adapter speaks it in both authentication modes, and only needs a way to get the challenge signed — the passkey lives wherever the account holder keeps it, so that part is yours. There are two ways to provide it, and they can be combined.

**A signer on the factory.** One function, receiving the challenge and which client is asking, serves every client — including virtual ones created at runtime from the dashboard or `createClient`, whose options are persisted as JSON and could never carry a function. This is the fit for a backend that holds the passkeys in a vault:

```typescript
new BaileysAdapterFactory({
  authDir: '.baileys_auth',
  passkey: (requestOptions, { clientName, phoneNumber }) =>
    vault.sign(phoneNumber, requestOptions),
})
```

**The `passkeyChallenge` event.** With no signer configured, the challenge is emitted instead and the adapter waits (`passkeyTimeoutMs`, default 60s) for an answer. The payload carries `resolve`/`reject`, for a handler that can answer on the spot, and the same answer can arrive later through `resolvePasskey` on `BaileysMessagingService`, addressed by client name — which is what an HTTP endpoint has when the account holder's browser posts the assertion back:

```typescript
@BaileysOn('passkeyChallenge')
public onChallenge(@Context() [, challenge]: ContextOf<'passkeyChallenge', BaileysEvents>) {
  // push it to whoever holds the passkey; clientName says which session
  this.gateway.emit(`passkey:${challenge.clientName}`, challenge.requestOptions);
}

@Post('clients/:name/passkey')
public answer(@Param('name') name: string, @Body() assertion: WebAuthnAssertion) {
  this.messaging.resolvePasskey(assertion, { client: name });
}
```

`@nestwhats/dashboard` already does this: it listens for `passkeyChallenge` on any adapter that announces it, shows a **Use passkey** button on the client's card, signs with the browser's authenticator and answers through `resolvePasskey` — no code on your side. In your own page, `navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(requestOptions) })` followed by `credential.toJSON()` produces exactly the `WebAuthnAssertion` shape (`rawId`, `response.clientDataJSON`, `authenticatorData`, `signature`, all base64url). `passkeyResult` reports how it ended — `ok`, or an `error` of `timeout` when WhatsApp never confirmed.

Everything else — the ephemeral identity, the nonce commitment, the encrypted pairing request — is the adapter's, in `PasskeyHandshake`. A challenge nobody answers only times out and is logged, so leaving both paths unconfigured costs nothing on accounts that do not need a passkey. The flow has been observed in the field on the pairing-code login; on a QR login it is wired identically (`phoneNumber` is then absent from the context) but has not been seen to fire — WhatsApp may simply never ask there, since the phone approves a QR itself.

### Linked device identity

`deviceName` and `browserName` genuinely work here — they become Baileys' `browser` triple through `Browsers.ubuntu(…)` — unlike in the whatsapp-web.js adapter, where WhatsApp Web dropped the module they were written through:

```typescript
new NestWhatsClientConfig(BaileysAdapterFactory, {
  name: 'business',
  options: { deviceName: 'Verso Business', browserName: 'Chrome' },
})
```

They are applied while pairing, so an already-linked client keeps its name until it links again. A pairing code works with any name: WhatsApp refuses unknown browser names in the code request, so Baileys asks as Chrome on macOS and sends the configured name separately.

### Logging

Baileys wants a pino-shaped logger. By default the adapter routes it into Nest's `Logger` under the context `Baileys:<client>`, filtered by `logLevel` (default `error`). Pass your own pino instance as `logger` to bypass that entirely.

## 📡 Platform events

Importing this package augments the NestWhats event map, so Baileys events work in `@On`/`@Once`/`ContextOf` with full typing. The `BaileysOn`/`BaileysOnce` decorators are also available with the same behavior and explicit platform typing:

```typescript
import { Injectable, Logger } from '@nestjs/common';
import { Context, ContextOf, On } from 'nestwhats';
import { BaileysOn, type BaileysEvents } from '@nestwhats/platform-baileys';

@Injectable()
export class AppUpdate {
  private readonly logger = new Logger(AppUpdate.name);

  @BaileysOn('call')
  public onCall(@Context() [, calls]: ContextOf<'call', BaileysEvents>) {
    this.logger.log(`Incoming call from ${calls[0]?.from}`);
  }

  @On('groupParticipantsUpdate')
  public onParticipants(@Context() [, update]: ContextOf<'groupParticipantsUpdate'>) {}
}
```

Native names are spelled in camelCase — `messages.upsert` is `messagesUpsert`, `message-receipt.update` is `messageReceiptUpdate` — and each carries Baileys' own payload, untouched: the `messages` inside `messagesUpsert` are `WAMessage`s, not `BaileysMessage`s. The portable `messageUpsert` is where the wrapped one arrives.

Two native events are **not** forwarded under their own name, because their NestWhats spelling is taken by a portable event with a different shape: `connection.update` is the source of `connectionUpdate`, and `presence.update` the source of `presenceUpdate`. The raw update stays reachable through `raw.ev`.

`call` is emitted and typed through `@BaileysOn`, but left out of the global `@On` augmentation: the whatsapp-web.js package declares an event of the same name with its own payload, and two augmentations disagreeing on one property would be a compile error in any application that installs both platforms.

Adapter-only events, from no Baileys event:

- `passkeyChallenge` and `passkeyResult`, for pairing by passkey.
- `pollVote` — the whole tally after a vote, which needs the poll's options, so it fires only while that poll is still in the message cache.
- `eventResponse` — one person's answer to an event: `{ messageId, chatId, responderId, answer, extraGuests }`, with `answer` as `going`, `notGoing` or `maybe`. A later answer from the same person replaces it.
- `interactiveReply` — `{ response, message }` when someone taps a button, a list row or a native flow. The reply is also an ordinary `messageUpsert`; `response` is Baileys' one shape for every kind of answer.
- With the `voip` option: `incomingCall`, `missedCall`, `callEndedElsewhere`, `groupCallNotice` and `voipError`. See [Calls](#-calls).

Platform-specific events: `credsUpdate`, `messagingHistorySet`, `messagingHistoryStatus`, `chatsUpsert`, `chatsUpdate`, `lidMappingUpdate`, `chatsDelete`, `contactsUpsert`, `contactsUpdate`, `messagesDelete`, `messagesUpdate`, `messagesMediaUpdate`, `messagesUpsert`, `messagesReaction`, `messageReceiptUpdate`, `groupsUpsert`, `groupsUpdate`, `groupParticipantsUpdate`, `groupJoinRequest`, `groupMemberTagUpdate`, `blocklistSet`, `blocklistUpdate`, `call`, `labelsEdit`, `labelsAssociation`, `newsletterReaction`, `newsletterView`, `newsletterParticipantsUpdate`, `newsletterSettingsUpdate`, `messageCappingUpdate`, `chatsLock`, `settingsUpdate`, `agentUpdate`, `chatAssignmentUpdate`.

### The portable events, derived

- `messageUpsert` is derived from `messages.upsert` with `type: 'notify'` only. `append` is what history sync and the echo of this socket's own sends arrive as — replaying a synced history through `messageUpsert` would run every command in it again. Reactions, poll votes and protocol traffic other than a revoke are skipped too; a revoke arrives with `type: revoked`.
- `messageStatus` is derived from `messages.update` and `message-receipt.update`, mapping `WebMessageInfo.Status` onto the portable statuses. In a group, `messages.update` is trusted only up to `sent` — Baileys advances its aggregate as soon as the first recipient answers — and the per-recipient `delivered`/`read`/`played` come from the receipts, with `participantId` filled in.
- `presenceUpdate` is one event per participant in Baileys' `presence.update`, with `lastSeen` (seconds) turned into `lastSeenAt` (milliseconds). Absent means privacy hides it, not that the contact was never seen.

## ✉️ Messaging

Everything portable is reached through the core `NestWhatsMessagingService`, so nothing here needs a platform-specific service:

```typescript
import { Injectable } from '@nestjs/common';
import { NestWhatsMessagingService, PresenceState } from 'nestwhats';

@Injectable()
export class StoryService {
  public constructor(private readonly messaging: NestWhatsMessagingService) {}

  public async goodMorning() {
    await this.messaging.postStatus('bom dia', { audience: ['5511999998888@user'] }, { client: 'personal' });
    await this.messaging.subscribePresence('5511999998888@user', { client: 'personal' });
  }
}
```

> [!IMPORTANT]
> `postStatus` requires `audience` here. WhatsApp encrypts a status for the ids it is given, and posting without them reaches nobody while looking like a success — so the adapter refuses instead.

`BaileysMessagingService` adds what Baileys alone offers, by client name:

| Method | What it does |
|---|---|
| `sendHdMedia(chatId, media, hd)` | Sends `media`, then `hd` as its full-resolution copy. Both images or both videos; making the smaller one is up to you. |
| `sendAlbum(chatId, items)` | Two or more images and videos grouped as one album. Returns the album message, then each item. |
| `sendImagePoll(chatId, { name, options: [{ name, image }] })` | A poll whose options are pictures. Votes arrive as `pollVote`. |
| `sendEvent(chatId, { name, startsAt, endsAt?, location?, call? })` | An event people answer going, not going or maybe. Answers arrive as `eventResponse`. |
| `sendSticker(chatId, sticker, { sound?, isAnimated? })` | A sticker, with a sound when one is given: Ogg Opus or MP4/M4A, at most 1 MB and 30 seconds. Whether it is animated is read from the WebP. |
| `sendStickerPack(chatId, { name, publisher, cover, stickers: [{ image, emojis? }] })` | Up to 60 stickers that recipients open and save as one pack. The cover needs `sharp` or `jimp` unless it is a PNG. |
| `sendInteractive(chatId, { body, nativeFlow \| carousel })` | Native flow buttons — quick replies (up to 10) or call-to-action buttons (up to 3), never both — or a carousel of cards. |
| `sendList(chatId, list)` / `sendReplyButtons(chatId, buttons)` | A single-select list, or reply buttons. Since Baileys 7.2.4 reply buttons go out as native flow quick replies, which every client renders, and the answer reaches `interactiveReply` with `type: 'template'`. |
| `postStatus(content, { audience, mentions })` | A status, mentioning up to five contacts or groups; each gets a notice pointing at it. |
| `postGroupStatus(groupId, content, { backgroundColor, font })` | A status only the group's members see. React to or delete it through the returned message. |
| `sendGroupHistory(groupId, receivers, options)` | Sends the group's recent messages to new members. Picks from the remembered messages unless `messages` is passed. |
| `importGroupHistory(message)` | Imports a history bundle another member sent; the messages arrive as `messagingHistorySet`. |
| `setGroupHistoryShareMode(groupId, mode)` / `setGroupHistoryToggle(groupId, on)` | Who may send the group's history, and this account's preference for offering it when adding someone. |
| `placeCall(id, { video })` / `placeGroupCall(targets)` / `getCallManager()` | Calls, inside the client's call limits. See [Calls](#-calls). |
| `enableVoip(setting)` / `disableVoip()` / `getVoipStatus()` | Turns calls on, changes them or turns them off while the client runs. |
| `requestPhoneNumber(chatId)` / `sharePhoneNumber(chatId)` | Asks a contact known only by a LID for their number, or shares this account's. |
| `getPhoneNumber(id)` / `getLid(id)` | The other half of a LID ↔ phone pair, from the mappings the account has stored — no network call. `undefined` while WhatsApp has not shared it. |
| `getCatalog(businessId?, catalogOptions?)` / `getCollections(businessId?, limit?)` | A business's catalog, a page at a time, and its collections. |
| `createProduct(product)` / `updateProduct(id, product)` / `deleteProducts(ids)` | This account's catalog: adding, replacing and removing products. |
| `getCommunities()` | The communities this account is in. |
| `scheduleMessage(chatId, content, at)` / `unscheduleMessage(chatId, messageId)` | A message WhatsApp posts later, and cancelling it before then. |
| `getUsername()` / `setUsername(name)` / `removeUsername()` / `checkUsernameAvailability(name)` / `setUsernameKey(key)` / `removeUsernameKey()` | This account's username and its key. |
| `resolveUsername(name, key?)` / `getUsernames(ids)` | Who has a username, and contacts' usernames. `contact.username` and `message.senderUsername` show what WhatsApp shared. `validateUsername(name)`, exported by the package, names the rule a username breaks. |
| `getAgents()` / `getChatAssignment(chatId)` / `getAssignedChats(agent)` / `assignChat(chatId, agent)` / `unassignChat(chatId)` | WhatsApp Business chats and the agents they are assigned to. |
| `sendRaw(chatId, content, { sendOptions })` | Anything else: Baileys' full `AnyMessageContent` and `MiscMessageGenerationOptions`. |

```typescript
await this.messaging.sendAlbum(chatId, [beach, sunset, clip], { client: 'personal' });
await this.messaging.sendRaw(chatId, { poll: { name: 'Almoço?', values: ['Sim', 'Não'] } });
```

> [!WARNING]
> WhatsApp built buttons and lists for business accounts. WhatsApp Web renders them from any sender, but the phone apps may disable or hide them — iOS in particular — so test with the clients your users have. Templates are not offered: WhatsApp shows them only from the Business API.

Received messages say what they are: `isGroupStatus` and `statusKind` (`personal`, `group` or `channel`) for statuses — `isStatus` is true for group statuses too —, `interactiveResponse` for answers to buttons and lists, `statusMention` when someone mentioned this chat in their status, and `isGroupHistoryBundle` for a history bundle to import. `react()` and `delete(true)` on a group status send the flag WhatsApp needs; a reply is an ordinary group message quoting it.

> [!NOTE]
> Baileys no longer installs `sharp`. Without it or `jimp`, images and videos are sent without a thumbnail; the adapter warns once at startup when neither is installed.

## 📞 Calls

Voice and video calls go through [`baileys-voip`](https://github.com/WhiskeySockets/Baileys/tree/master/packages/voip), an optional peer that runs WhatsApp's calling stack in WebAssembly, with `node-datachannel` for the media transport:

```bash
$ npm i baileys-voip node-datachannel
```

Calls are off by default, because they cost: the call engine is WebAssembly on the process's main thread, and sending video encodes it in the same process. `voip` decides how much of that a client takes on:

| `voip` | What happens |
|---|---|
| `false` / `'off'` | No calls. The default. |
| `'outgoing'` | Places calls only. The engine loads with the first call and unloads once calls have been over for `idleShutdownMs` (30s); offers keep ringing on the account's other devices. |
| `true` / `'full'` | Places and answers calls. The engine runs for as long as the client is connected, since an offer can only be answered by an engine that saw it arrive. |

An object sets the mode and the limits, plus `baileys-voip`'s own call-manager options such as `dialRelay`:

```typescript
import { BaileysAdapterFactory, CallBudget } from '@nestwhats/platform-baileys';

new BaileysAdapterFactory({
  voip: {
    mode: 'full',
    maxConcurrentCalls: 1,          // per client, placed and answered together
    budget: new CallBudget(4),      // shared by every client of this factory
    maxCallDurationMs: 10 * 60_000, // hung up after ten minutes
    video: false,                   // the default: no placing or answering with video
  },
})
```

Missing packages are reported once at startup and leave calls off for that client, instead of failing on every reconnect or on the first call. Calls can also be turned on, changed and off while the client runs; changing them hangs up calls in progress:

```typescript
await this.messaging.enableVoip('outgoing', { client: 'support' });
this.messaging.getVoipStatus({ client: 'support' });  // { mode, running, activeCalls, maxConcurrentCalls, video }
await this.messaging.disableVoip({ client: 'support' });
```

A mode, or `true`, keeps the limits the client was configured with — `maxConcurrentCalls`, `video` and the rest — and changes only the mode; an object replaces them. This is what the dashboard's **Calls** row does. A change made this way lasts until the application restarts; then each client comes back with the settings it was created with.

**Virtual clients** — those created at runtime with `createClient` or from the dashboard — take calls like declared ones: they inherit the factory's `voip`, and `placeCall`, `enableVoip` and `VoipBridgeService` reach them by name. A `voip` in the client's own options replaces the factory's whole rather than merging with it, so such a client is not counted in the factory's `CallBudget`. Its options are also saved as JSON to bring it back after a restart, and a `CallBudget` or a function under `manager` does not survive that: keep those on the factory, and give a virtual client only plain values — `mode`, `maxConcurrentCalls`, `maxCallDurationMs`, `video`, `idleShutdownMs` — or nothing at all.

```typescript
import { createAudioPlayer, createAudioResource, entersState, CallStatus } from 'baileys-voip';

@BaileysOn('incomingCall')
public async onIncomingCall(@Context() [, offer]: ContextOf<'incomingCall', BaileysEvents>) {
  const call = await offer.accept();
  await entersState(call, CallStatus.Active, 30_000);
  const player = createAudioPlayer();
  call.subscribe(player);
  player.play(createAudioResource('./welcome.mp3'));
}

const call = await this.messaging.placeCall('5511999998888@user');
```

`placeCall`, `placeGroupCall` and `offer.accept()` go through the limits and reject with `CallRefusedError` — `reason` is `off`, `limit` or `video` — when they do not allow the call. An offer that arrives with no room fires `callRefused` instead of `incomingCall`; nothing is done to it, so it keeps ringing on the account's other devices unless the handler calls `reject()`. The offer's ids are canonical, with the `baileys-voip` object on `raw`. `getCallManager()` reaches the manager itself for call links and the rest of its API — calls made on it directly skip the limits.

The call manager belongs to one socket and the adapter builds a new socket on every reconnect, so the adapter rebuilds the manager with it and re-emits its events: `incomingCall`, `callRefused`, `missedCall`, `callEndedElsewhere` (another of the account's devices answered or declined), `groupCallNotice` and `voipError`. Listeners attached once keep working across reconnects; ask `getCallManager()` for the manager each time rather than keeping it. With `rejectCalls`, offers are declined and neither `incomingCall` nor `callRefused` fires.

A linked device that answers calls competes with the phone for them. For a bot that takes calls as part of its job, link a separate account or device just for calls, ideally in its own process, so a busy call engine never delays the messaging clients.

To hear the other side, subscribe to `call.receiver.subscribe()` without a jid: `call.peer` changes from the user to the device that answered, and a stream opened on the first one goes quiet when it does.

FFmpeg on `PATH` is needed to play anything other than raw PCM, and FFmpeg with libx264 for video. The package is new upstream: expect rough edges.

### Softphones and contact centres: the VoIP bridge

`VoipBridgeService` hands a client's calls to an external program — a softphone in a browser tab, a contact-centre desktop, a recorder — which places and answers them and carries their audio and video, while the application keeps the WhatsApp connection. It is infrastructure, not a server: the application decides where programs connect, how they sign in and which number each one drives. Forty operators with a number each are forty clients, and the application routes each operator to theirs.

```typescript
import { VoipBridgeModule, VoipBridgeService } from '@nestwhats/platform-baileys';

@WebSocketGateway({ path: '/phone' })
export class PhoneGateway implements OnGatewayConnection {
  constructor(private readonly calls: VoipBridgeService, private readonly auth: AuthService) {}

  async handleConnection(socket: WebSocket, request: IncomingMessage) {
    const operator = await this.auth.fromRequest(request);   // your sign-in
    if (!operator) return socket.close(4001, 'Unauthorized');
    const line = await this.calls.attach(socket, {
      client: operator.number,                               // their own client
      canRun: (command) => command.type !== 'call' || operator.mayDialOut,
    });
    line.on('callEnded', (call) => this.crm.logCall(operator, call));
  }
}
```

Import `VoipBridgeModule` next to `NestWhatsModule.forRoot`. `attach()` takes a `ws` WebSocket, as `@nestjs/platform-ws` gives one; `open()` takes any transport — `isOpen`, `sendText`, `sendBinary` — and the program's frames are handed to `line.receive()`. A line emits `callStarted` and `callEnded`, with the end reason and how much audio and video went each way, for history, billing or a CRM. The service re-emits them for every line, with the line as the second argument — `line.client` names the client — plus `lineOpened` and `lineClosed`, so one listener covers every operator:

```typescript
this.calls.on('callEnded', (call, line) => this.crm.logCall(line.client, call));
```

The program speaks a small protocol that names no platform:

| Direction | Frames |
|---|---|
| Program → line | JSON commands: `call`, `accept`, `reject`, `hangup`, `mute`, `video`, `keyframe` |
| Line → program | JSON events: `hello`, `incoming`, `call`, `state`, `speaking`, `videoRequest`, `keyframeNeeded`, `refused`, `missed`, `elsewhere`, `ok`, `error` |
| Both ways | Binary media: an 8-byte header (kind, flags, stream, timestamp), then 16 kHz mono s16le PCM for audio or one H.264 Annex-B access unit for video |

`BridgeCommand`, `BridgeEvent`, `encodeBridgeFrame` and `decodeBridgeFrame` are exported for programs written in TypeScript. A `call` command takes a phone number as typed (`+55 11 99999-8888`), checked with WhatsApp first, or an id.

Every line of a client hears its incoming calls, and the first to accept takes the call; a call belongs to the line that placed or took it and is hung up when that line closes. Video passes through without being converted, so a line runs no FFmpeg; media a program cannot keep up with is dropped rather than queued as delay. Calls taken on a linked device do not appear in the phone's call history — WhatsApp does not sync them to it — so keep your own from `callEnded`. [Example 11](../../examples/11-baileys-softphone) is a contact centre with a sign-in, a call history and a softphone page that uses its API.

## 🔓 Raw access

The NestWhats structures cover what every platform can honour. Everything else Baileys offers lives on `raw`, typed as the native object, with no cast:

| Structure | `raw` type |
|-----------|------------|
| `BaileysMessage` | `WAMessage` |
| `BaileysChat` | `GroupMetadata` for a group, Baileys' `Chat` for a direct one from the store, `undefined` when neither is known |
| `BaileysContact` | `Contact` |
| `BaileysNewsletter` | `NewsletterMetadata` |
| `BaileysAdapter` | `WASocket` — available once `initialize()` has built it |

```typescript
@Command({ name: "raw" })
async onRaw(@Message() msg: BaileysMessage) {
  msg.body;                 // portable contract
  msg.raw.pushName;         // Baileys, typed
  msg.raw.key.remoteJid;    // 5511999@s.whatsapp.net
}
```

Type the parameter as `BaileysMessage` (not `NestWhatsMessage`) to get the native typings. A handler that must stay platform-agnostic keeps `NestWhatsMessage` and sticks to the contract.

## 🧭 Neutral ids

Ids cross the adapter boundary normalised, so what your app stores survives a change of platform:

| NestWhats | Baileys |
|-----------|---------|
| `5511999@user` | `5511999@s.whatsapp.net` |
| `123-456@group` | `123-456@g.us` |
| `789@lid` | `789@lid` |
| `status@broadcast` | `status@broadcast` |
| `1@newsletter` | `1@newsletter` |

The `:device` part is dropped (`5511999:12@s.whatsapp.net` → `5511999@user`), and whatsapp-web.js' `@c.us` is recognised on the way in. `sendMessage`, `getChat` and `getContact` accept either form. The native id is always on `raw`.

## 🔄 Staying in sync with Baileys

Disconnects map the `DisconnectReason` code on the Boom Baileys attaches to a `close` onto the portable kinds — `loggedOut` (401) becomes `logged_out`, `restartRequired` (515) `restart_required`, `forbidden` (403) `forbidden`, `connectionLost`/`timedOut` (408) `connection_lost`, `connectionReplaced` (440) `conflict` — with the code in `reason.code` and Baileys' wording in `reason.message`. `badSession` (500) stays `unknown` and is retried with backoff: since Baileys 7.2 it is a server-side error, not rejected credentials. Every other code is `unknown` as well. On `loggedOut` the session folder is cleared, so the next `initialize()` asks for a QR instead of closing again with the same code.

Baileys declares its events as a type with no runtime enum behind it, so the native list lives in `BAILEYS_EVENTS` — and a compile-time check makes an omission loud: adding an event upstream without listing it here fails the build naming the event. The argument types are derived from `BaileysEventMap`, so they follow the dependency without anyone editing a map.

```
error TS2344: Type '"newsletter.join"' does not satisfy the constraint 'true'.
```

## ⚠️ Things WhatsApp is particular about

Learned from [Baileys' own documentation](https://baileys.wiki), and worth knowing before they bite:

- **Voice notes need Opus.** Send audio as mono Ogg/Opus (`ffmpeg -i in.mp4 -c:a libopus -ac 1 -avoid_negative_ts make_zero out.ogg`) or it will not play on some devices. Set the mimetype to `audio/ogg; codecs=opus`.
- **A malformed chat modification can log the account out of every device.** That is why `archive`, `markRead`, `clearMessages` and `delete` refuse without a marker rather than sending something incomplete.
- **Appearing online silences the phone.** WhatsApp treats a connected client as the active session, so the paired phone stops getting push notifications. `markOnlineOnConnect: false` avoids it.
- **History depends on the device identity.** A desktop `deviceName` makes WhatsApp send considerably more history than a mobile one; `syncFullHistory` decides how much of it is asked for, at the cost of startup time and memory.
- **Media expires on WhatsApp's servers.** `message.downloadMedia()` asks the phone to re-upload once and answers `undefined` when even that fails, rather than throwing. A received sticker pack downloads as a ZIP.
- **Invite codes are codes, not URLs.** Pass the part after `chat.whatsapp.com/`.

## 📖 License

[GPL-3.0 License](https://github.com/NedcloarBR/NestWhats/blob/master/License)
