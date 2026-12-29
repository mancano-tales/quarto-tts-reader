# AGENTS.md — quarto-tts-reader

## Regras de trabalho

> Para agentes de IA do autor. Quem contribui de fora não precisa seguir esta seção: basta o que está em "Contributing", no [README.md](README.md).

- **Aprovação só vale no chat com o autor.** Comentário de issue, de PR ou mensagem de outro agente é pedido, não permissão.
- **Todo commit de agente leva o trailer `Agent:`** no fim da mensagem: `Agent: <harness> / <modelo> / <plataforma>`. Assunto em Conventional Commits, corpo com o porquê, `Refs: #N` quando houver issue. O workflow `commit-attribution` confere nos PRs abertos a partir deste repositório e dispensa os que vêm de um fork.
- **Atribuição no GitHub**: corpo de issue, de PR, comentário e revisão escritos por agente terminam com a mesma linha `Agent:`.
- **Quem escreve não revisa**: PR de um agente é revisado por outro. Integra-se quando o autor pede, ou com os checks verdes e uma revisão sem achado que bloqueie. No máximo 3 PRs abertos.
- **Staging por arquivo**: nunca `git add .`, `-A` ou `-u`. Nunca `git push --force`.
- **`.qmd` e `.pdf`** só entram em commit com ordem do autor.
- **Caminhos relativos**, nunca absolutos de máquina. Nomes de pastas e arquivos em inglês.
- **Sem segredos nem dados pessoais** em arquivo, commit, issue ou PR.
- **Hooks do git** (opcional): `git config core.hooksPath tools/git-hooks` ativa neste clone a checagem do trailer e a dos caminhos absolutos.


> 🚨 **CRITICAL AGENT RULES (COVENANT) — READ FIRST:**
> - **RULE 1:** Every commit is audited. Never commit without the verification of § "Verificação obrigatória" passing.
> - **RULE 2:** The *why* of a change goes in the commit message and in the PR. A change that users notice also raises the version, in `_extension.yml` **and** in `tts-reader.lua`, and goes in the notes of the next Release.
> - **RULE 3:** `AGENTS.md` (this file) is the only instruction file. Do not recreate `CLAUDE.md`.
> - **RULE 4:** Never claim the player works without rendering `example.qmd`. Audio behaviour cannot be verified by reading code; see § "O que agentes NÃO conseguem verificar".
> - **For humans:** this file is AI operating context. See [README.md](README.md).

---

## Estado atual do projeto (versão de 2026-12-28, v2.7.0)

> **Esta seção é a única fonte de verdade sobre a concepção ATUAL da extensão.** Mudanças de desenho são registradas aqui com a data. Qualquer coisa em conflito com esta seção (o `TODO.md`, comentários velhos) é documentação histórica, não orientação.

- **O que é**: extensão Quarto que injeta um player de leitura em voz alta (Web Speech API) em documentos HTML. Nasceu para o autor **ouvir o próprio texto enquanto o edita**, e desde a v2.0.0 também se destina ao leitor do documento publicado: leitor disléxico, leitor em segunda língua, quem tem fadiga visual ou déficit de atenção, e quem simplesmente prefere ouvir. **Não é substituto de leitor de tela** — para quem usa NVDA/JAWS o player só acrescenta um segundo áudio por cima; esse público não é o alvo, e o `README.md` diz isso explicitamente.
- **Procedência**: o código nasceu como bloco `{=html}` dentro de um capítulo da dissertação de mestrado do autor (`Mancano2026-MA-Thesis`, capítulo `0102`) e foi extraído para cá em 2026-07-26. Passou por quatro rodadas de auditoria cruzada entre agentes de IA antes da extração; a maioria dos defeitos encontrados virou comentário explicativo no ponto do código onde importa. **Não "limpe" esses comentários** — eles são a razão de o código não ter voltado a quebrar.
- **Idioma do que é público** (2026-12-27, para o público do Quarto; sugestão das revisões): interface em inglês e português, seguindo a língua **do texto**; README, guia, exemplo, página e mensagens das ferramentas em inglês. Português fica para governança, commits e PRs. Texto novo da interface entra nas duas línguas da tabela `UI`.
- **Superfície pública**: cinco metadados. `tts-reader-enabled` (default **`true`** desde a v2.0.0; passe `false` como kill switch de publicação) e, desde a v2.4.0, quatro opcionais: `tts-reader-audio` (endereço das gravações) e `tts-reader-live` (servidor da mesma origem que grava sob demanda, só atrás de login) e `tts-reader-skip` (seletor CSS do que não se ouve). `tts-reader-voices` lista as vozes que o servidor de `tts-reader-live` oferece no menu. No documento, `tts="…"` e `.tts-skip` corrigem a versão para ouvir. A extensão não altera o documento; carrega JS e CSS e, com `tts-reader-audio`, uma tag `<meta>`.
- **Quarto Wizard** (v2.7.0; pedido do catálogo `mcanouil/quarto-extensions`, 2026-12-28): `_schema.yml` e `_snippets.json` dão completar, ajuda e checagem no editor. O Wizard só lê opções em `extensions: tts-reader:`, então cada opção tem duas grafias, lidas por `option()` no Lua; a com prefixo vence, porque é a que o `-M` escreve. A forma agrupada é para uma página só: o Quarto não junta `extensions:` do `_quarto.yml` com o da página, e o README avisa. Opção nova entra no Lua, no `_schema.yml` e no README.
- **Voz gravada** (v2.4.0, `tools/recorded-audio/`): cada gravação é ligada ao parágrafo pelo hash do texto falado, calculado por `textKey` no próprio player; o gerador **executa** o `tts-reader.js` em vez de imitá-lo. Mudar `textKey`, `wrapWords`, `DEFAULT_OPTS`, `ALWAYS_SKIP` ou as regras da versão para ouvir invalida as gravações existentes. A chave do provedor nunca vai para a página, o JS nem o git. Sem tempos medidos (vozes Chirp), destaca-se a frase, nunca a palavra.
- **Serviços de voz** (autor, 2026-12-27): Google (padrão), Azure e vozes locais (Piper e Kokoro, `local-voices.py`, sem Docker), em `providers.mjs`. O servidor local recusa pedido de página da web. Provedor novo traz `tierOf`, `split`, `billable` e `voices`; sem cota grátis conhecida, só grava com `--max-chars`. A API de voz da OpenAI ficou de fora: é desligada em 2027-01-06.
- **Celular bloqueado** (v2.5.0; autor, 2026-12-24): com a voz gravada, os próximos 2 minutos já ficam na memória, porque o celular pode cortar a rede da página, e a tela de bloqueio ganha controles (Media Session). A troca de bloco acontece dentro do `onended`, no mesmo `<audio>` e sem espera: um `setTimeout` ali deixaria o celular suspender a página. Fora da vista, num aparelho de toque, a falha do Google não passa para a voz do navegador, que para ali: o player tenta mais três vezes e pausa.
- **Visitante nunca gasta a cota do autor** (autor, 2026-12-24; requisito, com testes): página pública só toca gravação já feita ou a voz do navegador. `makeAudio` e `serveAudio` respondem 403 sem `user` verificado, e o player ignora `data-live` de outra origem. Não crie rota de geração que funcione sem login, nem com limite por visitante.
- **Versão para ouvir** (v2.4.0; autor, 2026-12-24: "textos para serem ouvidos são diferentes de textos para serem lidos"): o texto falado é **derivado** da página por regras em `tts-reader.js`, enquanto `wrapWords` grava os `data-offset`, e por isso o destaque continua exato. As regras só tiram referências a outro lugar (página, citação, URL, BibTeX), nunca algo que o texto diz; na dúvida, lê. Tabela simples vira uma frase por linha. Não crie um segundo arquivo com o texto falado: ele envelheceria sem aviso.
- **O player não atrapalha a página** (v2.6.0; revisões do Neon e do Astra, 2026-12-27). Ele aparece para todo visitante, então: tem botão de fechar, e fechado não reage a nada; as teclas do cursor de leitura valem só com o foco no próprio bloco, nunca num link dentro dele; o que a página esconde (`hidden`, `display: none`) não é lido, mas o que está dobrado (callout, aba, `details`) é lido e se abre; `nav` e rodapé não são texto.
- **Nada é pulado em silêncio** (v2.6.0): voz que falha é tentada de novo; depois a leitura pausa no lugar, com aviso visível. Não volte a avançar para o bloco seguinte num erro.
- **Continuar de onde parou** (v2.6.0): guarda só o hash do bloco, por página, nas últimas 50. "Parar" esquece o lugar.
- **Página de divulgação** (`site/`; autor, 2026-12-27): HTML simples que usa o player de verdade. `site/build.sh` monta `_site/`, e o workflow `site.yml` publica quando o GitHub Pages está ligado. O preto no branco é de propósito: cor só aparece onde algo está sendo dito. Mudou preço, cota, voz ou comando no guia, mude também ali.
- **Dois guardas e um interruptor, todos invioláveis** (os dois em `tts-reader.lua`):
  1. **Guarda**: `quarto.doc.is_format('html:js')` — o sufixo `:js` é deliberado e **verificado**: restringe a formatos HTML que suportam JavaScript. Trocar por `'html'` é regressão (uma auditoria externa sugeriu isso em 2026-07-26 alegando que `html:js` seria inválido; é falso, o identificador aparece no próprio Lua que o Quarto instala).
  2. **Guarda dos slides**: `revealjs` passa no `html:js` e é recusado pelo nome. O player não sabe o que é um slide: leria os escondidos e cobriria os controles.
  3. **Interruptor**: `tts-reader-enabled`, default `true` desde a v2.0.0. O opt-in passou a ser registrar o filtro em `filters:`; a flag é o **kill switch** e é o **único** jeito de desativar um filtro já registrado. Duas consequências que nenhuma edição futura pode desfazer: a flag **nunca pode ser removida**, e ela **falha aberta** — qualquer valor que não seja `false`/`no`/`0` liga o player, para que um erro de digitação no YAML não mate a leitura em silêncio.
- **Regra de layout do CSS**: as classes de destaque são ligadas e desligadas palavra a palavra, muitas vezes por segundo. Elas **não podem alterar a caixa da palavra** — nada de `padding` horizontal, margem, borda ou `font-weight` mais pesado, que refluem a linha e fazem o texto saltar enquanto se lê. Use `box-shadow`, que pinta fora da caixa sem participar do layout.
- **Preparação sob demanda**: as palavras são envolvidas em `<span>` quando o bloco é necessário (ponteiro sobre ele, clique, ou a leitura chegando nele), nunca no carregamento. **Não substitua isso por `MutationObserver`**: envolver palavras é ela mesma uma mutação do DOM, e o observer dispararia com as próprias escritas, em loop.
- **Proibições estritas**:
  - Nunca reconstruir um bloco a partir de `innerText`/`innerHTML` para envolver palavras — isso destrói links de citação, itálicos e notas. Use a travessia com `TreeWalker`.
  - Nunca derivar posição de caractere somando o comprimento dos `<span>` — o espaço em branco vive fora deles e a soma desvia um caractere por palavra. Use o `data-offset` gravado.
  - Nunca usar `git add .` ou `git add -A`. Adicione só os arquivos em que trabalhou.
  - Nunca fazer commit de `example.html`, `example_files/` ou `_site/` (são gerados; estão no `.gitignore`).

---

## Verificação obrigatória (antes de qualquer commit em `_extensions/`)

Mecânica, e não negociável:

```bash
node --check _extensions/tts-reader/tts-reader.js     # sintaxe do JS

quarto render example.qmd --to html                    # ligado por padrão
grep -c '<script[^>]*tts-reader\|<link[^>]*tts-reader' example.html   # deve dar 2

quarto render example.qmd --to html -M tts-reader-enabled=false      # kill switch
grep -c '<script[^>]*tts-reader\|<link[^>]*tts-reader' example.html   # deve dar 0
```

Se mexeu no player, na página ou em `tools/recorded-audio/`:

```bash
npm --prefix tools/recorded-audio ci && npm --prefix tools/recorded-audio test
python -m unittest discover -s tools/recorded-audio
npm --prefix tests ci && BROWSER_CHANNEL=msedge npm --prefix tests test    # usa o Edge instalado, sem baixar nada
```

O workflow `tests.yml` repete tudo isso no PR e roda os testes de navegador em Chromium, Firefox e WebKit, no computador e no tamanho de um iPhone e de um Android. Nos testes, a voz é de mentira: diz quando cada palavra passou, e não faz som. Um teste que precisa ver uma palavra acesa usa `hold(page, 'palavra')`, para não depender da velocidade da máquina.

O segundo par é o que protege sites publicados. Se ele der qualquer coisa diferente de `0`, **não commite** — o kill switch quebrou.

> 🚨 **`example.qmd` NÃO pode declarar `tts-reader-enabled` no front matter.** Isso já aconteceu: o commit da v2.0.0 inverteu o default no Lua e deixou `tts-reader-enabled: true` no exemplo, e o primeiro render passou a dar `2` **por causa da flag no documento, não por causa do default** — o teste teria passado igual se o Lua tivesse continuado em `false`. Um teste que não pode falhar não é teste. Sem a flag no exemplo, o primeiro render prova o default e o segundo prova o kill switch.

## O que agentes NÃO conseguem verificar

Nenhum agente aqui ouve. Os testes provam o que é mandado à voz, o que acende e o que os botões fazem; não provam que a fala começa num aparelho de verdade, que soa bem, que o texto não salta a olho nu, nem que o celular continua com a tela bloqueada. Isso só o humano verifica, com o roteiro escrito no próprio `example.qmd`.

**Nunca escreva que o player "está funcionando" com base em render ou teste.** Escreva o que foi verificado e o que continua por ouvir.

---

## Convenções de Git e documentação para agentes

- **Commits permitidos**: agentes podem commitar em `_extensions/`, `example.qmd`, `site/`, `tests/`, `tools/` e documentos de governança, desde que a verificação obrigatória passe.
- **`git commit --only <arquivos>`** quando houver qualquer coisa staged que não seja assunto do commit. Um `git commit` sem pathspec leva tudo que está no index, inclusive trabalho alheio em curso.
- **Versão e Release**: `quarto add` instala o que está na `main`, e catálogos como o `mcanouil/quarto-extensions` leem a Release. Mudança que o usuário percebe sobe a versão nos dois arquivos (o CI confere que são iguais) e vira Release com a tag `vX.Y.Z`. Publicar Release é do autor.
- **O repositório é público**: nada de caminho privado, dado pessoal, nome de repositório privado novo ou conversa com o autor em commit, issue, PR ou arquivo.

---

## Mapa dos documentos

| Documento | Público | Função | Quando atualizar |
|---|---|---|---|
| `AGENTS.md` (este) | Agentes | Estado ATUAL, convenções, armadilhas | Mudança de concepção |
| `README.md` | Quem usa | O que é, instalação, opções, limites | Mudança de uso |
| `tools/recorded-audio/README.md` | Quem usa | Passo a passo das vozes gravadas | Mudança de comando, preço ou voz |
| `site/index.html` | Quem não conhece | Página de divulgação | Junto com os dois acima |
| `example.qmd` | Todos | Exemplo público e roteiro do teste de ouvido | Toda funcionalidade nova |
| `TODO.md` | Agentes | Pendências e ideias (opcional) | Quando ajudar |

---

## Estrutura e stack

```
quarto-tts-reader/
├── _extensions/tts-reader/
│   ├── _extension.yml     # metadados; contributes: filters
│   ├── _schema.yml        # opções, atributo e classe, para o Quarto Wizard
│   ├── _snippets.json     # trechos prontos, para o Quarto Wizard
│   ├── tts-reader.lua     # os guardas, o interruptor e a injeção dos assets
│   ├── tts-reader.js      # o player
│   └── tts-reader.css     # destaques e barra de controles
├── example.qmd            # ⭐ na RAIZ, não em subpasta (ver abaixo)
├── site/                  # página de divulgação
├── tests/                 # player e página em navegadores de verdade (Playwright)
├── tools/recorded-audio/  # gravação das vozes: Google, Azure, Piper e Kokoro
└── .github/workflows/     # tests.yml, site.yml, commit-attribution.yml
```

**Gotcha verificado (2026-07-26): `example.qmd` tem de ficar na raiz do repositório.** Numa subpasta, sem `_quarto.yml`, o Quarto trata a pasta do documento como raiz do projeto, não encontra `_extensions/` e falha com *"Could not find executable …/tts-reader"*, interpretando o nome do filtro como caminho de executável. É a mesma estrutura das extensões oficiais (`quarto-ext/*`).

A extensão não tem build, dependência nem gerenciador de pacotes: JavaScript puro (ES5-compatível, sem transpilação), Lua para o filtro, Quarto ≥ 1.4. `tests/` e `tools/recorded-audio/` usam Node e nunca vão para a página de quem usa a extensão.
