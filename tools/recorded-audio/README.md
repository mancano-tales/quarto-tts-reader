# Voz gravada para o tts-reader

O player lê com a voz do navegador. Com isto, ele passa a tocar também um áudio de alta qualidade, feito uma vez por parágrafo com o Google Cloud Text-to-Speech e guardado. O parágrafo sem gravação, ou editado depois dela, continua com a voz do navegador.

Há dois caminhos, que podem conviver:

| | Página fechada (recomendado para uso próprio) | Página pública |
|---|---|---|
| Quando grava | Na primeira vez que alguém ouve o parágrafo | Antes de publicar, com `generate.mjs` |
| Quem gasta a cota | Só quem passou pelo login | Só o autor; visitante nunca aciona o Google |
| Onde fica a chave | Segredo do Worker | Cofre do Windows |
| Onde fica o áudio | Bucket R2 privado | Bucket R2 público, ou uma pasta do site |

**Visitante nunca gasta a cota.** São três travas independentes, todas com teste:

1. **Servidor**: `makeAudio` responde 403, sem tocar no bucket nem no Google, se o Worker não lhe entregar `user`, o e-mail de um login verificado. Recusa também pedido vindo de outra origem.
2. **Player**: só pede gravação a um endereço da própria origem da página. Numa página pública com `tts-reader-audio`, o parágrafo sem gravação vai para a voz do navegador.
3. **Chave**: existe só no Worker e no cofre do Windows. Não há como chamar o Google a partir da página.

Ainda assim, não ponha `tts-reader-live` em site público: não serviria para nada.

## A chave (só o autor)

1. No [console do Google Cloud](https://console.cloud.google.com/), escolha o projeto, ative a **cobrança** e a **Cloud Text-to-Speech API**. A cota grátis exige cobrança ativa; crie também um alerta de orçamento. O alerta avisa, mas não interrompe o uso.
2. Em *APIs e serviços > Credenciais*, crie uma chave de API e **restrinja-a** à Cloud Text-to-Speech API.
3. Guarde a chave, sem colá-la em conversa nem arquivo:
   - Worker: `npx wrangler secret put GOOGLE_TTS_API_KEY`
   - Computador (cofre do Windows): `python -m keyring set tts-reader google`

## Página fechada: Worker

`worker-route.mjs` traz `makeAudio` (grava sob demanda) e `serveAudio` (entrega o áudio, com `Range`, que o Safari exige). As duas ficam fechadas até receberem `user`, que o Worker tira do login verificado do Cloudflare Access (nunca de um cabeçalho ou cookie lido sem conferir). É preciso:

- um bucket R2 privado ligado ao Worker como `AUDIO`;
- `"compatibility_flags": ["nodejs_compat"]`;
- as linhas do comentário no topo do arquivo, com `await` na conferência do login.

Na página Quarto:

```yaml
tts-reader-audio: /audio/
tts-reader-live: /api/tts
tts-reader-voices: "Kore (feminina), Charon (masculina)"   # opcional: vozes no menu do player
```

As vozes aceitas são as de `CHOICES`, em `providers.mjs`. Cada voz grava e conta em separado.

O player prepara os próximos 2 minutos enquanto toca, para o celular continuar com a tela bloqueada. Quem para no meio terá gastado a cota desse trecho, cerca de 1.800 caracteres; ele fica guardado para a próxima vez.

Para o espaço não crescer sem fim, apague os áudios antigos do bucket por regra: `npx wrangler r2 bucket lifecycle add <bucket> delete-old-audio live/ --expire-days 365`. O que for apagado é gravado de novo quando alguém ouvir.

Numa página que não é Quarto, carregue `tts-reader.js` e `tts-reader.css` e ponha no `<head>`:

```html
<meta name="tts-reader-audio" content="/audio/" data-live="/api/tts">
```

O texto lido precisa estar dentro de `<main>`.

## Página pública: gravar ao publicar

```yaml
tts-reader-audio: https://audio.exemplo.org/   # ou uma pasta do site, como audio/
```

```powershell
npm --prefix tools/recorded-audio ci
node tools/recorded-audio/generate.mjs docs/posts/Texto.html --out audio            # só conta, não envia nada
$env:GOOGLE_TTS_API_KEY = python -m keyring get tts-reader google
node tools/recorded-audio/generate.mjs docs/posts/Texto.html --out audio --send     # grava
```

Depois envie a pasta `audio` para o endereço configurado, menos o `state.json`. Guarde esse arquivo: é ele que evita gravar e contar duas vezes. Num endereço de outro domínio, libere CORS (`GET`) para o site. `--mock` gera bipes no lugar da voz, para testar sem chave.

## O que é gravado

O texto da [versão para ouvir](../../README.md#the-listening-version), não o da tela: sem páginas, citações, URLs e BibTeX, e com as tabelas em frases. O gerador e o Worker recebem do próprio player esse texto pronto. Quem muda as opções do menu ⚙ ouve gravações diferentes; em página pública, a voz do navegador.

## Vozes

`--pt` e `--en` trocam a voz; `DEFAULT_VOICES` faz o mesmo no Worker. A língua é identificada parágrafo a parágrafo.

| Família | Grátis por mês | Destaque |
|---|---|---|
| `pt-BR-Chirp3-HD-*` (padrão) | 1 milhão de caracteres | frase, estimada |
| `pt-BR-Neural2-*` | 1 milhão | palavra, medida pelo Google |
| `pt-BR-Wavenet-*` | 4 milhões | palavra, medida pelo Google |

Cotas lidas em 2026-12-24 na [página de preços](https://cloud.google.com/text-to-speech/pricing). Cada caminho para em 45% da cota, porque os dois contam em separado; quem usa só um pode subir o limite (`--max-chars`, ou `limit` em `makeAudio`). Nenhum dos dois enxerga outros usos do mesmo projeto do Google.

## Testes

`npm --prefix tools/recorded-audio test`
