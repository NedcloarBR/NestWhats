---
sidebar_position: 3
title: Baileys
description: Uma conexão WebSocket com o WhatsApp, sem navegador.
---

# Baileys

O Baileys fala com o WhatsApp por um WebSocket, sem navegador nenhum. Uma
sessão custa megabytes em vez do gigabyte que o whatsapp-web.js precisa, que é
o que torna prático rodar muitos números num servidor só.

```bash npm2yarn
npm install @nestwhats/platform-baileys baileys
```

O range de peer é `baileys@^7.2.4`. O Baileys é publicado como `baileys` e
espelhado como `@whiskeysockets/baileys`; este pacote importa `baileys`, o nome
que o próprio Baileys recomenda, então instale esse e importe os tipos dele.

:::info Atualizando da 1.x
A 1.x dependia do `@whiskeysockets/baileys`. Troque o pacote e os imports —
`from '@whiskeysockets/baileys'` vira `from 'baileys'` — e nada mais muda. As
sessões continuam valendo.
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

Cada client guarda a própria sessão, pelo nome dele, então dois clients nunca
dividem uma. Por padrão é uma pasta `session-<nome>` dentro do `authDir`; veja
[Onde as credenciais ficam](#onde-as-credenciais-ficam) para os stores feitos
para produção.

## Opções

O `BaileysAdapterOptions` estende o próprio `SocketConfig` do Baileys, menos
`auth` e `browser`, que são do adapter. Tudo que a biblioteca aceita, a factory
aceita; a tabela é o que este pacote acrescenta ou lê por conta própria.

| Opção | Padrão | O que faz |
|---|---|---|
| `authStore` | arquivos no `authDir` | Onde as credenciais ficam; veja [abaixo](#onde-as-credenciais-ficam) |
| `authDir` | `.baileys_auth` | A pasta do store padrão, e de onde sessões existentes são importadas |
| `importLegacySession` | `true` | Copiar a sessão do `authDir` para um `authStore` novo no primeiro start |
| `phoneNumber` | — | Vincular por código de pareamento em vez de QR |
| `printAuthData` | `true` | Imprime o QR ou o código de pareamento no terminal |
| `deviceName` | `Ubuntu` | O que o celular mostra em *Dispositivos conectados* |
| `browserName` | `Chrome` | O navegador mostrado ao lado |
| `fetchLatestVersion` | `true` | Perguntar ao WhatsApp a versão Web atual antes de conectar |
| `logLevel` | `error` | Quanto do log do próprio Baileys chega ao Nest |
| `rejectCalls` | `false` | Recusar chamadas recebidas automaticamente |
| `healthCheckIntervalMs` | `60000` | Confere se o socket continua aberto; 3 falhas seguidas viram uma queda. `0` desliga |
| `passkey` | — | Assina o desafio de passkey do WhatsApp; veja abaixo |
| `passkeyTimeoutMs` | `60000` | Quanto esperar por uma resposta ao `passkeyChallenge` |
| `chatStore` | `true` | Acompanhar a lista de chats; veja [Listando chats](#listando-chats) |
| `chatStoreMax` | `1000` | Chats a manter, os menos ativos saem primeiro |
| `groupCache` | `true` | Lembrar os participantes de um grupo entre envios |
| `groupCacheTtlMs` | `300000` | Por quanto tempo uma lista de participantes em cache vale |
| `messageCacheMax` | `2000` | Mensagens a lembrar, para reenvios e revogações |

O `BaileysAdapterFactory` recebe todas essas mais `id`, que nomeia a factory
(padrão `baileys`).

As opções repassadas direto ao Baileys também valem conhecer:
`syncFullHistory`, `markOnlineOnConnect`, `qrTimeout`, `keepAliveIntervalMs`,
`connectTimeoutMs` e `defaultQueryTimeoutMs` aparecem todas no `optionsSchema`
do adapter, então [o dashboard](/docs/packages/dashboard) oferece elas na hora
de criar um client. Mais três vieram com o Baileys 7.2: `autoImportGroupHistory`
importa todo pacote de histórico de grupo enviado a esta conta,
`recentMessageCache` dimensiona o cache que responde aos recibos de retry, e
`mediaUploadTimeoutMs`, nas `sendOptions` do `sendRaw`, desiste de um host de
upload que parou de avançar.

:::warning Ligue o `reconnect`
O Baileys não reconecta sozinho: um socket fechado acabou, e até um pareamento
bem-sucedido termina com o WhatsApp fechando ele (`restartRequired`, 515). O
adapter monta um socket novo cada vez que o loop de reconexão do core pede,
então sem `reconnect: {}` no `NestWhatsModule.forRoot` um client para na
primeira queda — e um novo nunca passa do pareamento.
:::

:::tip deviceName funciona aqui
No adapter do whatsapp-web.js esses dois são inertes, porque aquela biblioteca
os escreve por um módulo que o WhatsApp Web abandonou. O Baileys manda os dois
como a tripla de navegador, então eles aparecem no celular.
:::

## O que o adapter lembra

O Baileys não guarda nada entre restarts e pede à aplicação o que precisa de
volta. Três caches limitados respondem por isso, e cada um é uma opção simples:

| Cache | Opção | Por que existe |
|---|---|---|
| Mensagens | `messageCacheMax` | Responde ao `getMessage` do Baileys, então quem não conseguiu descriptografar uma recebe ela de novo em vez de ficar em *aguardando esta mensagem*. Também sustenta revogações, marcações de leitura e votos em enquete. Só conteúdo, nunca os bytes de mídia. |
| Metadata de grupo | `groupCache` | O Baileys pede a lista de participantes de um grupo toda vez que criptografa uma mensagem para ele. A FAQ dele aponta esse round trip por mensagem como o jeito de contas serem limitadas por taxa. Qualquer coisa que mude o grupo derruba a entrada, então uma lista velha nunca é usada. |
| Chats | `chatStore` | As conversas que este client conhece, vindas dos eventos que o WhatsApp manda. Só metadata, nunca mensagens. |

## Onde as credenciais ficam

O store padrão é o `useMultiFileAuthState` do Baileys, que o Baileys não
recomenda mais fora de desenvolvimento: não é seguro entre processos, um crash
no meio de uma escrita deixa um arquivo corrompido, e desde a 7.2 ele guarda um
arquivo por segredo de mensagem. O adapter loga um aviso enquanto ele está em
uso. Escolha um store com `authStore`:

| Store | Para |
|---|---|
| `SqliteAuthStore({ dir, driver? })` | O estado SQLite do próprio Baileys, um arquivo por client. Atômico e seguro entre processos. Usa o `better-sqlite3` quando ele está instalado e, senão, o `node:sqlite` nativo do Node (22.13+). |
| `createAuthStore({ … })` | O banco que a aplicação já usa, pelo ORM ou client dela |
| `MemoryAuthStore()` | Testes e clients descartáveis; nada sobrevive a um restart |
| `MultiFileAuthStore({ dir })` | O padrão. Só para desenvolvimento. |

```typescript
import { BaileysAdapterFactory, SqliteAuthStore } from '@nestwhats/platform-baileys';

new BaileysAdapterFactory({ authStore: new SqliteAuthStore({ dir: '.baileys_auth' }) })
```

Trocar não custa um novo pareamento: na primeira vez que um client sobe sem
sessão no store novo, a pasta `session-<nome>` dele no `authDir` é copiada,
só lida, e o log avisa quando ela pode ser apagada.

Para o seu próprio banco, o `createAuthStore` recebe um backend de sete métodos
para uma sessão — `readCreds`, `writeCreds`, `read`, `write`, `entries`, `ids` e
`clear`. Os valores chegam já serializados como strings, então o backend só os
guarda por `(sessão, tipo, id)`; a única exigência é que o `write` aplique um
lote inteiro ou nada. Com `forRootAsync` o backend recebe o acesso ao banco por
injeção. [O README do pacote](https://github.com/NedcloarBR/NestWhats/tree/master/packages/platform-baileys#where-credentials-live)
tem um backend completo com Prisma.

## Autenticando

Por padrão um client mostra um QR code. Defina `phoneNumber` e ele pede um
código de 8 dígitos, digitado em *Dispositivos conectados → Conectar com número
de telefone*:

```typescript
new NestWhatsClientConfig(BaileysAdapterFactory, {
  name: 'business',
  options: { phoneNumber: '5511999998888' },
})
```

### Passkeys

Algumas contas só conseguem vincular um dispositivo assinando um desafio
WebAuthn. Dê um signer à factory e ele serve todo client, virtuais inclusive:

```typescript
new BaileysAdapterFactory({ passkey: mySigner })
```

Sem um signer o desafio chega como evento, para ser respondido quando você
puder produzir a assertion:

```typescript
@BaileysOn('passkeyChallenge')
public onChallenge(@Context() [, challenge]: ContextOf<'passkeyChallenge'>) {
  challenge.resolve(assertion);   // or challenge.reject()
}
```

O `BaileysMessagingService` expõe `resolvePasskey` e `rejectPasskey` para a
mesma coisa fora de um handler, e o `passkeyResult` reporta como o pareamento
terminou.

:::warning Protocolo não documentado
O handshake de passkey não faz parte do Baileys. Este adapter fala ele direto
no socket cru, e os números de campo vêm de observar o WhatsApp Web. Está
verificado contra a `7.0.0-rc14`; uma mudança do lado do WhatsApp pode quebrar.
:::

## O que ele acrescenta sobre uma sessão de navegador

Duas capacidades portáveis que o whatsapp-web.js não tem de jeito nenhum:

```typescript
await client.postStatus('good morning', { audience: [contactId] });

await client.subscribePresence(contactId);
client.on('presenceUpdate', ({ state, lastSeenAt }) => { /* … */ });
```

O `lastSeenAt` está ausente muito mais vezes do que presente, porque o WhatsApp
esconde isso por padrão. Trate a ausência como "não visível", nunca como "nunca
visto".

## Enviando o que só o Baileys envia

O `BaileysMessagingService` acrescenta, por nome de client, o que o contrato
portável não tem como dizer:

| Método | O que faz |
|---|---|
| `sendHdMedia(chatId, media, hd)` | Envia `media` e depois `hd` como a cópia em resolução cheia |
| `sendAlbum(chatId, items)` | Duas ou mais imagens e vídeos agrupados num álbum |
| `sendImagePoll(chatId, poll)` | Uma enquete cujas opções são imagens; os votos chegam como `pollVote` |
| `sendEvent(chatId, { name, startsAt, endsAt?, location?, call? })` | Um evento que as pessoas respondem com vou, não vou ou talvez. As respostas chegam como `eventResponse` |
| `sendSticker(chatId, sticker, { sound? })` | Uma figurinha, com som quando um é dado |
| `sendStickerPack(chatId, pack)` | Até 60 figurinhas que quem recebe abre e salva como um pacote; um pacote recebido é baixado como ZIP |
| `sendInteractive(chatId, content)` | Botões de native flow — respostas rápidas ou chamadas para ação — ou um carrossel de cards |
| `sendList(chatId, list)` / `sendReplyButtons(chatId, buttons)` | Uma lista de seleção única, ou botões de resposta, enviados como respostas rápidas que todo cliente mostra |
| `postStatus(content, { audience, mentions })` | Um status mencionando até cinco contatos ou grupos |
| `postGroupStatus(groupId, content, options)` | Um status que só os membros do grupo veem |
| `sendGroupHistory(groupId, receivers, options)` | As mensagens recentes do grupo, para quem entrou depois delas |
| `importGroupHistory(message)` | Importa um pacote de histórico que outro membro enviou |
| `setGroupHistoryShareMode(groupId, mode)` / `setGroupHistoryToggle(groupId, on)` | Quem pode compartilhar o histórico do grupo, e se esta conta oferece |
| `getPhoneNumber(id)` / `getLid(id)` | A outra metade de um par LID ↔ telefone, do que a conta tem guardado |
| `getCatalog(businessId?, catalogOptions?)` / `getCollections(businessId?, limit?)` | O catálogo de uma empresa, uma página por vez, e as coleções dele; o desta conta sem id |
| `createProduct(product)` / `updateProduct(id, product)` / `deleteProducts(ids)` | Adicionar, substituir e remover produtos do catálogo desta conta |
| `getCommunities()` | As comunidades de que esta conta participa |
| `scheduleMessage(chatId, content, at)` / `unscheduleMessage(chatId, messageId)` | Texto, ou uma imagem ou um vídeo, que o WhatsApp publica em `at`, e o cancelamento até lá |
| `getUsername()` / `setUsername(name)` / `removeUsername()` / `checkUsernameAvailability(name)` / `setUsernameKey(key)` / `removeUsernameKey()` | O nome de usuário desta conta, e a chave que as pessoas precisam além dele |
| `resolveUsername(name, key?)` / `getUsernames(ids)` | Quem tem um nome de usuário, como id LID canônico, e os nomes de usuário de contatos; `contact.username` e `message.senderUsername` mostram o que o WhatsApp compartilhou |
| `getAgents()` / `getChatAssignment(chatId)` / `getAssignedChats(agent)` / `assignChat(chatId, agent)` / `unassignChat(chatId)` | Conversas do WhatsApp Business e os atendentes a que estão atribuídas; `agentUpdate` e `chatAssignmentUpdate` acompanham as mudanças |
| `requestPhoneNumber(chatId)` / `sharePhoneNumber(chatId)` | Pede o número a um contato só com LID, ou compartilha o desta conta |
| `sendRaw(chatId, content, options)` | Todo o resto, com a superfície inteira de opções do Baileys |

```typescript
await this.baileys.sendInteractive(chatId, {
  body: 'Como foi o atendimento?',
  nativeFlow: {
    buttons: [
      { type: 'quick_reply', id: 'good', text: 'Bom' },
      { type: 'quick_reply', id: 'bad', text: 'Ruim' },
    ],
  },
}, { client: 'support' });
```

A resposta chega como `interactiveReply`, veja [Eventos](#eventos).

:::warning Botões são recurso de empresa
O WhatsApp fez botões e listas para contas business. O WhatsApp Web renderiza
eles de qualquer remetente, mas os apps de celular podem desativar ou esconder —
o iOS em especial — então teste com os clientes que seus usuários usam.
Templates não são oferecidos: o WhatsApp só mostra eles vindos da Business API.
:::

Uma mensagem recebida diz o que ela é, no `BaileysMessage`:

| Membro | Responde |
|---|---|
| `isStatus` | Qualquer status, os de grupo inclusive |
| `isGroupStatus` / `statusKind` | Um status de grupo; `personal`, `group` ou `channel` |
| `interactiveResponse` | O que a resposta a um botão, linha de lista ou native flow trouxe |
| `statusMention` | Alguém mencionou este chat no status |
| `isGroupHistoryBundle` | Um pacote de histórico, pronto para o `importGroupHistory` |

`react()` e `delete(true)` num status de grupo mandam a flag que o WhatsApp
exige para ele; uma resposta é uma mensagem de grupo comum citando ele.

## Chamadas

Chamadas de voz e vídeo passam pelo `baileys-voip`, um peer opcional que roda a
pilha de chamadas do WhatsApp em WebAssembly:

```bash npm2yarn
npm install baileys-voip node-datachannel
```

Elas vêm desligadas, porque custam: o motor de chamadas roda na thread
principal do processo, e enviar vídeo codifica no mesmo processo. O `voip`
decide quanto disso um client assume.

| `voip` | O que acontece |
|---|---|
| `false` / `'off'` | Sem chamadas. O padrão. |
| `'outgoing'` | Só faz chamadas. O motor carrega com a primeira chamada e descarrega quando elas acabaram há `idleShutdownMs` (30s). As ofertas continuam tocando nos outros dispositivos da conta. |
| `true` / `'full'` | Faz e atende chamadas. O motor roda enquanto o client está conectado, já que uma oferta só pode ser atendida por um motor que a viu chegar. |

Um objeto define o modo e os limites:

```typescript
import { BaileysAdapterFactory, CallBudget } from '@nestwhats/platform-baileys';

new BaileysAdapterFactory({
  voip: {
    mode: 'full',
    maxConcurrentCalls: 1,          // por client, feitas e atendidas juntas
    budget: new CallBudget(4),      // dividido entre todos os clients desta factory
    maxCallDurationMs: 10 * 60_000,
    video: false,                   // o padrão
  },
})
```

```typescript
@BaileysOn('incomingCall')
public async onCall(@Context() [, offer]: ContextOf<'incomingCall', BaileysEvents>) {
  const call = await offer.accept();
  // toque áudio com o createAudioPlayer do baileys-voip, grave com call.receiver
}

await this.baileys.placeCall('5511999998888@user', undefined, { client: 'support' });
```

`placeCall`, `placeGroupCall` e `offer.accept()` rejeitam com
`CallRefusedError` — `reason` é `off`, `limit` ou `video` — quando as
configurações não permitem a chamada. Uma oferta que chega sem espaço dispara
`callRefused` em vez de `incomingCall` e fica intocada, então continua tocando
no celular, a não ser que o handler a rejeite.

`enableVoip`, `disableVoip` e `getVoipStatus` no `BaileysMessagingService`
mudam e leem isso com o client rodando; mudar desliga as chamadas em andamento,
e a mudança vale até a aplicação reiniciar. Um modo mantém os limites
configurados no client; um objeto os substitui. A linha **Chamadas** do
dashboard faz o mesmo. Um pacote faltando é avisado uma
vez na inicialização e deixa as chamadas desligadas, em vez de falhar a cada
reconexão.

Clients virtuais, criados com a aplicação rodando, recebem e fazem chamadas
como os declarados: herdam o `voip` da factory e são encontrados pelo nome. Um
`voip` nas opções do próprio client substitui o da factory inteiro, então esse
client fica fora do `CallBudget` da factory. Essas opções são salvas em JSON
para o client voltar depois de reiniciar, então um `CallBudget` ou uma função
em `manager` não sobrevive ali: deixe-os na factory e dê ao client virtual só
valores simples (`mode`, `maxConcurrentCalls`, `maxCallDurationMs`, `video`,
`idleShutdownMs`).

:::tip Dê às chamadas um dispositivo próprio
Um dispositivo vinculado que atende chamadas disputa elas com o celular. Para um
bot cujo trabalho inclui chamadas, vincule uma conta separada só para isso, de
preferência em outro processo, para um motor de chamadas ocupado nunca atrasar
os clients de mensagem.
:::

Para ouvir o outro lado, use `call.receiver.subscribe()` sem jid: o
`call.peer` muda do usuário para o aparelho que atendeu, e um stream aberto no
primeiro fica mudo quando isso acontece.

### Softphones e centrais de atendimento: a ponte de VoIP

O `VoipBridgeService` entrega as chamadas de um client a um
programa externo — um softphone numa aba do navegador, o sistema de uma central
de atendimento — que faz e atende as chamadas e leva o áudio e o vídeo delas,
enquanto a aplicação continua dona da conexão com o WhatsApp. É infraestrutura,
não um servidor: a aplicação decide onde os programas conectam, como se
autenticam e qual número cada um usa. Quarenta operadores com um número cada
são quarenta clients.

```typescript title="src/phone.gateway.ts"
import { VoipBridgeService } from '@nestwhats/platform-baileys';

@WebSocketGateway({ path: '/phone' })
export class PhoneGateway implements OnGatewayConnection {
  constructor(private readonly calls: VoipBridgeService, private readonly auth: AuthService) {}

  async handleConnection(socket: WebSocket, request: IncomingMessage) {
    const operator = await this.auth.fromRequest(request); // o seu login
    if (!operator) return socket.close(4001, 'Unauthorized');
    const line = await this.calls.attach(socket, {
      client: operator.number, // o client do próprio operador
      canRun: (command) => command.type !== 'call' || operator.mayDialOut,
    });
    line.on('callEnded', (call) => this.crm.logCall(operator, call));
  }
}
```

Importe o `VoipBridgeModule` ao lado do `NestWhatsModule.forRoot`. O
`attach()` recebe um WebSocket do `ws`, como o `@nestjs/platform-ws` entrega; o
`open()` aceita qualquer transporte, e os frames do programa são passados para
`line.receive()`. Uma linha emite `callStarted` e `callEnded`, com o motivo do
fim e quanto de mídia passou em cada sentido. O serviço reemite esses eventos de
todas as linhas, com a linha como segundo argumento, além de `lineOpened` e
`lineClosed`, então um só listener cobre todos os operadores:

```typescript
this.calls.on('callEnded', (call, line) => this.crm.logCall(line.client, call));
```

O programa fala um protocolo que não cita plataforma nenhuma:

| Sentido | Frames |
|---|---|
| Programa → linha | Comandos JSON: `call`, `accept`, `reject`, `hangup`, `mute`, `video`, `keyframe` |
| Linha → programa | Eventos JSON: `hello`, `incoming`, `call`, `state`, `speaking`, `videoRequest`, `keyframeNeeded`, `refused`, `missed`, `elsewhere`, `ok`, `error` |
| Os dois | Mídia binária: um cabeçalho de 8 bytes (tipo, flags, stream, timestamp), depois PCM mono de 16 kHz para áudio ou uma unidade H.264 para vídeo |

Toda linha de um client fica sabendo das chamadas recebidas, e a primeira a
aceitar fica com a chamada; uma chamada é desligada quando a linha dona dela
fecha. O vídeo passa sem conversão, então uma linha não roda FFmpeg.

:::note As chamadas não entram no histórico do celular
O WhatsApp não coloca no histórico de chamadas do celular as chamadas atendidas
num dispositivo vinculado. Guarde o seu a partir do `callEnded`.
:::

O exemplo 11 do repositório é uma central de atendimento com login, histórico
de chamadas e uma página de softphone que usa a API dela.

## Capacidades que só o Baileys tem

O vocabulário de capacidades é aberto, então este pacote registra as dele em vez
de escondê-las atrás do `raw`:

| Capacidade | O que cobre |
|---|---|
| `createCommunity` / `readCommunity` / `listCommunities` | Comunidades, os grupos que seguram grupos |
| `scheduleMessage` | Mensagens que o WhatsApp publica mais tarde |
| `usernames` | Nomes de usuário, desta conta e de outras pessoas |
| `assignChats` | Atribuir conversas do WhatsApp Business a atendentes |
| `readCatalog` | Catálogos de empresas, desta conta ou de outra |
| `manageCatalog` | Adicionar, editar e remover produtos do catálogo desta conta |
| `createNewsletter` / `readNewsletter` | Canais, por id ou código de convite |
| `joinGroup` | Entrar num grupo por código de convite |
| `previewInvite` | Espiar um grupo antes de entrar |
| `setDisappearing` | O timer padrão da conta para chats novos |
| `rejectCall` | Recusar uma chamada recebida |
| `groupHistory` | Enviar o histórico de um grupo para membros novos |
| `readPrivacy` / `setPrivacy` | As configurações de privacidade da conta |

Elas são conferidas e derivadas exatamente como as embutidas:

```typescript
if (client.supports('createCommunity')) {
  await client.createCommunity('Neighbourhood');
}
```

## Listando chats

O `getChats()` devolve as conversas diretas que este client já viu, mais todo
grupo em que ele está.

O Baileys é stateless por projeto, e a documentação dele é explícita que manter
uma lista de chats é trabalho da aplicação — então o adapter mantém uma, a
partir dos eventos que o WhatsApp manda. Esse store é o que preenche nome,
contagem de não lidas, arquivado, fixado, silenciado e última atividade de um
chat, e o que permite uma conversa direta ser listada. Os grupos são pedidos
por cima disso, porque o WhatsApp responde por eles quando perguntado e a
metadata deles carrega o assunto e os participantes.

Defina `chatStore: false` e o método volta a ser só grupos.

```typescript
const chats = await client.getChats();
const unread = chats.filter((chat) => chat.unreadCount > 0);

await chats[0].archive();
await chats[0].mute(8 * 60 * 60 * 1000);
await chats[0].markRead();
```

:::note Uma sessão nova não sabe de nada
O store enche a partir do sync de histórico e do tráfego, então um client
recém-vinculado lista pouco até o WhatsApp mandar alguma coisa. O
`syncFullHistory` decide quanto chega nesse primeiro vínculo.
:::

## Eventos

Todo evento do Baileys está disponível e tipado pelo `@BaileysOn`, sob um nome
em camelCase — `message-receipt.update` vira `messageReceiptUpdate`:

```typescript
@BaileysOn('messagesUpdate')
public onUpdate(@Context() [, updates]: ContextOf<'messagesUpdate'>) {}
```

A lista nativa é derivada do próprio `BaileysEventMap` do Baileys, e uma
checagem em tempo de compilação quebra o build nomeando qualquer evento que a
dependência acrescentar e este pacote não tiver listado.

Cinco eventos não vêm de evento nenhum do Baileys:

| Evento | Carrega |
|---|---|
| `passkeyChallenge` | O WhatsApp pediu a passkey da conta e não há signer configurado |
| `passkeyResult` | Como um pareamento por passkey terminou |
| `pollVote` | Alguém votou numa enquete, com a apuração inteira |
| `eventResponse` | A resposta de uma pessoa a um evento: `going`, `notGoing` ou `maybe`. Uma resposta posterior a substitui |
| `interactiveReply` | `{ response, message }` quando alguém toca num botão, numa linha de lista ou num native flow |

```typescript
@BaileysOn('pollVote')
public onVote(@Context() [, vote]: ContextOf<'pollVote'>) {}
```

Um voto é criptografado contra a enquete que ele responde, então o `pollVote`
só dispara enquanto aquela enquete ainda está no cache de mensagens — o
`messageCacheMax` é o que decide até onde isso alcança.

:::note `call` precisa de `@BaileysOn`
O `call` é deixado de fora da augmentation global de propósito. O pacote do
whatsapp-web.js declara um evento de mesmo nome com payload diferente, e duas
augmentations discordando sobre uma propriedade é erro de compilação em
qualquer aplicação que instale os dois. O evento continua disparando; o
`@BaileysOn('call')` tipa ele, o `@On('call')` não. O
[`callUpdate`](/docs/core/listeners#eventos-base) portável é derivado dele, com
o grupo e, para quem liga por LID, o número de telefone quando conhecido.
:::

## Desconexões

O código com que o Baileys fecha é mapeado para os tipos portáveis: `loggedOut`
(401) é `logged_out`, `restartRequired` (515) `restart_required`, `forbidden`
(403) `forbidden`, `connectionLost` e `timedOut` (408) `connection_lost`,
`connectionReplaced` (440) `conflict`. O `badSession` (500) fica `unknown` e é
tentado de novo: desde o Baileys 7.2 ele significa erro do servidor, não
credenciais recusadas. No `logged_out` a sessão é limpa, então o próximo start
pede um QR em vez de falhar do mesmo jeito.

## Chegando no Baileys direto

O `BaileysMessagingService.sendRaw` envia qualquer `AnyMessageContent` com a
superfície inteira de opções, com os ids normalizados antes:

```typescript
await this.baileys.sendRaw(chatId, { text: 'hi', mentions: [id] });
```

O socket em si está no `client.raw`.
