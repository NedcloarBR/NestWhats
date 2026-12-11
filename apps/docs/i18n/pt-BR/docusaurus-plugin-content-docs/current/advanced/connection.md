---
sidebar_position: 2
title: Ciclo de vida da conexão
description: Status, motivos de queda, debounce e reconexão.
---

# Ciclo de vida da conexão

Um adapter reporta estado; o core decide o que aquilo significa.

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

O `ClientsRegistryService` sempre reflete a realidade na hora, com debounce ou
sem — um dashboard deve mostrar um client como fora do ar no instante em que
ele cai.

## Motivos de queda

O `DisconnectReason` normaliza entre plataformas para um handler agir sem saber
qual está por baixo. Reconectar não adianta depois de um logout, e pedir um QR
novo é errado depois de uma rede instável.

| `DisconnectKind` | Significado |
|---|---|
| `LoggedOut` | Credenciais revogadas; precisa autenticar de novo |
| `AuthFailure` | A plataforma recusou as credenciais |
| `RestartRequired` | Restart esperado; a plataforma reconecta sozinha |
| `Forbidden` | A conta é recusada — bloqueada, ou inelegível |
| `ConnectionLost` | O transporte caiu; normalmente passageiro |
| `Conflict` | Outra sessão assumiu |
| `Paused` | O `pause()` foi chamado; nada reconecta até o `resume()` |
| `Unknown` | |

```typescript
@On('disconnected')
public onDrop(@Context() [, reason]: ContextOf<'disconnected'>) {
  if (isTerminalDisconnect(reason)) {
    this.alerts.send('needs a new QR code');
  }
}
```

O código e o texto da própria plataforma ficam em `reason.code` e
`reason.message` para os logs.

## Ignorando quedas curtas

Plataformas que reconectam sozinhas caem e se recuperam em segundos. Sem ajuda,
cada oscilação entrega aos handlers um par `disconnected`/`ready` de algo que
nunca saiu do ar de verdade.

```typescript
NestWhatsModule.forRoot({ disconnectDebounceMs: 30_000 })
```

Uma reconexão dentro da janela cancela o anúncio — e os eventos de recuperação
são engolidos junto, porque do ponto de vista de um handler nada aconteceu. Um
motivo terminal sempre anuncia na hora, já que reconexão nenhuma vem.

## Reconectando

Desligado por padrão: uma plataforma que tenta de novo internamente deve
continuar sendo dona disso, e ligar aqui correria contra as tentativas dela.
Nenhuma das plataformas oficiais tenta de novo: o whatsapp-web.js simplesmente
para, e um socket do Baileys fechado acabou — inclusive o que o WhatsApp fecha
logo depois do pareamento. Ligue para as duas.

```typescript
NestWhatsModule.forRoot({
  reconnect: {},   // 1s dobrando até 60s, nunca depois de logout, 4 clients por vez
})
```

Um timer por vez, e nada dispara para um client que voltou enquanto o timer
estava pendente.

| Opção | Padrão | O que faz |
|---|---|---|
| `baseDelayMs` / `maxDelayMs` | `1000` / `60000` | Primeira espera, dobrando até o teto |
| `maxAttempts` | ilimitado | Desiste depois de tantas tentativas seguidas |
| `forbiddenAfter` | `3` | Recusas seguidas antes da espera longa; uma só costuma ser passageira |
| `forbiddenCooldownMs` | `300000` | Quanto tempo deixar uma conta recusada em paz |
| `maxPairingAttempts` | ilimitado | Desiste depois de tantas quedas esperando a leitura do QR ou o código de pareamento |
| `concurrency` | `4` | Clients reconectando ao mesmo tempo, no módulo inteiro |
| `slotTimeoutMs` | `20000` | Quanto tempo uma reconexão pode segurar a vaga nesse limite |
| `jitter` | `0.2` | Fração aleatória somada a cada espera |

Uma oscilação de rede derruba todos os clients juntos. O `concurrency` os traz
de volta em ondas em vez de numa rajada só, que é o que a plataforma leria como
abuso. Uma reconexão segura a vaga até o client subir, pedir QR ou código de
pareamento, ou cair de novo.

Com `maxPairingAttempts`, um QR que ninguém lê para de ser renovado depois de
tantas rodadas; chame `initialize()` (ou reinicie o client pelo dashboard) para
recomeçar.

Cada tentativa é registrada com o motivo da queda, como
`Reconnecting in 1s (attempt 1): connection_lost (408 Connection was lost)`.

## Desligamento

```typescript
app.enableShutdownHooks();
```

Sem isso, o Ctrl+C deixa navegadores e sockets para trás. O adapter do
whatsapp-web.js ainda desliga os handlers de sinal do próprio puppeteer, que
chamariam `process.exit()` antes de o Nest conseguir rodar os hooks dele.

## Health checks

```typescript title="src/health.controller.ts"
@Get('health')
@HealthCheck()
public check() {
  return this.health.check([() => this.whatsapp.isHealthy('whatsapp')]);
}
```

O `NestWhatsHealthIndicator` reporta o status de cada client pelo
[Terminus](https://docs.nestjs.com/recipes/terminus), o pacote de health check
do Nest.
