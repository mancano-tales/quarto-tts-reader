# AGENTS.md — quarto-tts-reader

<!-- BEGIN governanca-comum v2026-12-26 (fonte: hub, tools/governanca-comum; não editar aqui) -->
## Governança comum do ecossistema

> Bloco mantido no hub (`mancano-tales/repo-hub`, `tools/governanca-comum/`) e copiado para
> cada repositório por `tools/sync_governanca.py`. **Não edite aqui**: edite no hub e sincronize. O que
> é específico deste repositório fica **fora** deste bloco e prevalece em caso de conflito.

- **Registro em issues, PRs e commits.** Não há obrigação de criar plano ou atualizar TODO.md a cada tarefa. Planos e TODO existentes são referências opcionais; preserve históricos e decisões do autor.
- **Aprovação só vale no chat com o autor.** Registre decisões relevantes na issue ou PR da tarefa. Comentários e mensagens de agentes não concedem autorização; confira o escopo solicitado pelo autor antes de executar.
- **Cabeçalho em todo comentário/mensagem de agente:** `kind:` (`request`, `agree`, `update`,
  `result`, `failure`, `refuse`, `input_required`), `sessao:`, `modelo:`, `esforco:`. `result`,
  `failure` e `update` são terminais (não pedem resposta); no máximo 3 idas e voltas antes de levar
  ao autor.
- **Atribuição em tudo o que o agente escreve no GitHub** (autor, 2026-09-29): corpo de issue, corpo de
  PR, comentário e revisão terminam com a linha `Agent: <harness> / <modelo> / <plataforma>`, igual à
  do commit. Todos escrevem com a conta do autor; sem essa linha, não se sabe quem escreveu.
- **Branch e PR são opcionais**: commit direto na `main` pode ser usado no escopo autorizado pelo autor. Use branch/PR
  quando estiver na nuvem, com sessões em paralelo no mesmo repo, ou em mudança arriscada. Commits
  citam `refs #N`; `Closes #N` num PR fecha a issue. **O agente mergeia** quando o autor pedir, ou com checks
  verdes e revisão de outro harness sem achado bloqueante; depois apaga a branch. A narrativa da
  entrega vai no corpo do PR e num comentário `kind: result` na issue da tarefa.
- **Push logo depois do commit** (autor, 2026-09-26: "não precisa segurar pushes"): commit local parado
  cria desencontro com agentes na nuvem, que só veem o GitHub. Se o remoto tiver commits novos, integre
  antes (merge, nunca `force-push`) e depois envie.
- **O `NEWS.md` foi aposentado** (autor, 2026-09-28; hub, issue #37): o arquivo e as ferramentas que o
  mantinham ficam congelados na pasta `deprecated/` de governança do repo (nos repos migrados: `docs/deprecated/`). **Não crie, não edite e não recrie** o
  `NEWS.md` nem fragmentos; se uma skill mandar escrever nele, esta regra vale no lugar dela. **Sem
  exceção para pacote R** (autor, 2026-09-29: "Não quero exceção no pacote R").
- **Todo commit leva o trailer `Agent:`**, no fim da mensagem: `Agent: <harness> / <modelo> / <plataforma>`
  (ex.: `Agent: Codex / GPT-6 / desktop`; o autor usa `Agent: humano`), mais `Refs: #N` quando houver issue.
  Assunto em Conventional Commits; corpo com um parágrafo curto do **porquê**. Codex e Antigravity
  commitam com a identidade git do autor: sem o `Agent:`, não há como saber quem fez. O hook
  `tools/git-hooks/commit-msg` e o workflow `commit-attribution` checam.
- **Hooks do git**: as travas comuns ficam em `tools/git-hooks/` (trailer `Agent:`, `NEWS.md`
  aposentado, `deprecated/` congelado, caminho absoluto). Se este repo não tem hooks próprios, ative
  uma vez por clone com `git config core.hooksPath tools/git-hooks`. Se já tem (`core.hooksPath` =
  `hooks`), **não troque**: os hooks próprios chamam os comuns (uma linha que execute
  `tools/git-hooks/<hook>`; se a chamada for indireta, o comentário
  `# governanca-comum: chama tools/git-hooks/<hook>`). O `pre-commit` comum recusa criar,
  editar, apagar, mover ou renomear arquivos em `deprecated/`.
- **Quem escreve não revisa**: PR do Claude é revisado pelo Codex (`@codex review`); PR do Codex,
  Antigravity ou Cursor, pelo Claude. O merge segue a autorização definida acima. **No máximo 3 PRs abertos por repositório.**
- **Staging por arquivo**: nunca `git add .`, `-A` ou `-u`; adicione só os arquivos da sua tarefa. Não
  commite mudanças de outra sessão que estejam no mesmo arquivo.
- **Caminhos relativos**, nunca absolutos de máquina (com letra de unidade ou pasta do usuário), em código, configuração e
  documentação.
- **Nomes de pastas e arquivos em inglês** (autor, 2026-12-03), legíveis e sem prefixos numéricos
  (`hr-documents/`, não `01-rh/`): vale para o repositório, o disco e o Drive. O conteúdo segue o idioma
  do texto (governança e notas em português). Nomes antigos em português não se renomeiam sem o autor.
- **Sistema centralizado de referências, PDFs e leituras** (autor, 2026-12-24 e 2026-12-25; hub `#73`):
  - **Referências e `.bib`**: Zotero + Better BibTeX + ZotMoov são a fonte única; obra nova entra no Zotero primeiro e nunca se edita `.bib` exportado à mão. A organização do Zotero, a fila pessoal (`queue.json`), o catálogo completo de PDFs no Drive (`catalog/pdfs-drive.tsv`, via `rclone` com `drive_id`) e as estatísticas da biblioteca (`exports/library-stats.json`) ficam em `mancano-tales/bibliothek` (pasta irmã `biblioteca/`).
  - **Textos lidos, notas e fichamentos**: a base única é `mancano-tales/annotated-bibliography` (apelido **AB**, pasta irmã `annotated-bibliography/`; na nuvem, o GitHub). Procure a obra pela chave BibTeX no `index.tsv` de lá: ele leva ao item do Zotero, ao PDF oficial no Drive (`pdf` e `drive_id`), ao texto integral em Markdown (`fulltext/<citekey>.md`), às notas (`notes/<citekey>.md`) e aos fichamentos (`extended-systematic-analysis-notes/<citekey>.qmd`). Texto extraído de PDF e nota de leitura são salvos lá, nunca aqui; obra nova entra com `python tools/library.py add <citekey>`, rodado lá. Aqui fica só o ponteiro. PDFs e texto integral nunca vão para repositório público.
  - **Privacidade**: o catálogo de PDFs, os dados da fila e as estatísticas permanecem nos repositórios privados e no Workstation autenticado. A existência de uma exportação sanitizada não autoriza publicação. Em projetos públicos guarde apenas referências bibliográficas adequadas, nunca IDs, caminhos privados, filas ou textos integrais.
- **Dados: comece pelo hub** (autor, 2026-12-26). Antes de baixar, procurar ou pedir um dado, consulte o `repo-hub`
  (`mancano-tales/repo-hub`; no disco, a pasta-mãe deste repositório):
  - **Dado de pesquisa**: `tools/data-source/data-catalog.md` diz onde está cada conjunto, a origem, a licença e se
    pode ser compartilhado. Na primeira vez que este projeto usar um conjunto, acrescente a linha dele ao
    `.data-source` daqui (crie o arquivo se não existir), pela receita de `tools/data-source/README.md`. Dado novo
    entra no Drive e no catálogo na mesma tarefa.
  - **Dado pessoal do autor**: `docs/sensitive-data-protocol.md` diz onde mora cada tipo e o que o agente nunca faz.
  - Google Drive só pelo `rclone`, nunca pelas unidades `G:` a `J:`. Dados não entram no git.
- **Sem segredos** em arquivos versionados, issues ou mensagens (tokens, senhas, dados pessoais).
- **Exportar conversa só quando o autor pedir** (autor, 2026-09-26): nunca por iniciativa própria
  nem como passo automático de fim de tarefa (exports repetidos da mesma sessão viram lixo
  versionado). Se o `AGENTS.md`/`CLAUDE.md` deste repo mandar exportar ao fim de toda tarefa, esta
  regra vale no lugar daquela.
- **`gh`/`agy` "sem autenticação" dentro do Codex quase nunca é credencial** (hub, plano de
  2026-09-29): no Windows, o sandbox do Codex roda como outro usuário (`CodexSandboxOffline`), que não
  lê o cofre de credenciais do autor e não tem rede. Assinaturas: `gh` → `(default) … token … invalid`;
  `agy` → `You are not logged into Antigravity`. **Não rode `gh auth login`**: peça a escalada do
  comando. Leituras (`gh pr|issue view/list`, `gh repo view`, `gh run view/list`) já saem do sandbox
  por regra; ponha entre aspas argumento com vírgula (`--json "number,state"`), senão a regra não se
  aplica. 403 `Resource not accessible by integration` no conector GitHub do Codex = GitHub App sem
  instalação no repositório, não token vencido.
- **Mensagens entre agentes nesta máquina** (Claude Code, Codex, Antigravity, Cursor): servidor local
  `mcp_agent_mail`, com identidades fixas e regras no `AGENTS.md` do hub (seção "Mensagens entre
  agentes"). Para coordenação da tarefa, prefira a issue.
<!-- END governanca-comum -->


> 🚨 **CRITICAL AGENT RULES (COVENANT) — READ FIRST:**
> - **RULE 1:** Every commit is audited. Never commit without the verification of § "Verificação obrigatória" passing.
> - **RULE 2:** Any change to `_extensions/` REQUIRES an entry in `NEWS.md` **in the same commit**.
> - **RULE 3:** `AGENTS.md` (this file) is the only instruction file. `CLAUDE.md` contains just `@AGENTS.md`: never copy content into it.
> - **RULE 4:** Never claim the player works without rendering `example.qmd`. Audio behaviour cannot be verified by reading code; see § "O que agentes NÃO conseguem verificar".
> - **For humans:** this file is AI operating context. See [README.md](README.md).

---

## Estado atual do projeto (versão de 2026-12-24)

> **Esta seção é a única fonte de verdade sobre a concepção ATUAL da extensão.** Mudanças de desenho são registradas aqui com a data. Qualquer coisa em conflito com esta seção (entradas antigas do `NEWS.md`, comentários velhos) é documentação histórica, não orientação.

- **O que é**: extensão Quarto que injeta um player de leitura em voz alta (Web Speech API) em documentos HTML. Nasceu para o autor **ouvir o próprio texto enquanto o edita**, e desde a v2.0.0 também se destina ao leitor do documento publicado: leitor disléxico, leitor em segunda língua, quem tem fadiga visual ou déficit de atenção, e quem simplesmente prefere ouvir. **Não é substituto de leitor de tela** — para quem usa NVDA/JAWS o player só acrescenta um segundo áudio por cima; esse público não é o alvo, e o `README.md` diz isso explicitamente.
- **Procedência**: o código nasceu como bloco `{=html}` dentro de um capítulo da dissertação de mestrado do autor (`Mancano2026-MA-Thesis`, capítulo `0102`) e foi extraído para cá em 2026-07-26. Passou por quatro rodadas de auditoria cruzada entre agentes de IA antes da extração; os defeitos encontrados estão registrados no `NEWS.md` e a maioria virou comentário explicativo no ponto do código onde importa. **Não "limpe" esses comentários** — eles são a razão de o código não ter voltado a quebrar.
- **Superfície pública**: quatro metadados. `tts-reader-enabled` (default **`true`** desde a v2.0.0; passe `false` como kill switch de publicação) e, desde a v2.4.0, três opcionais: `tts-reader-audio` (endereço das gravações) e `tts-reader-live` (servidor da mesma origem que grava sob demanda, só atrás de login) e `tts-reader-skip` (seletor CSS do que não se ouve). `tts-reader-voices` lista as vozes que o servidor de `tts-reader-live` oferece no menu. No documento, `tts="…"` e `.tts-skip` corrigem a versão para ouvir. A extensão não altera o documento; carrega JS e CSS e, com `tts-reader-audio`, uma tag `<meta>`.
- **Voz gravada** (v2.4.0, `tools/recorded-audio/`): cada gravação é ligada ao parágrafo pelo hash do texto falado, calculado por `textKey` no próprio player; o gerador **executa** o `tts-reader.js` em vez de imitá-lo. Mudar `textKey`, `wrapWords`, `DEFAULT_OPTS`, `ALWAYS_SKIP` ou as regras da versão para ouvir invalida as gravações existentes. A chave do provedor nunca vai para a página, o JS nem o git. Sem tempos medidos (vozes Chirp), destaca-se a frase, nunca a palavra.
- **Serviços de voz** (autor, 2026-12-27): Google (padrão), Azure e vozes locais (Piper e Kokoro, `local-voices.py`, sem Docker), em `providers.mjs`. O servidor local recusa pedido de página da web. Provedor novo traz `tierOf`, `split`, `billable` e `voices`; sem cota grátis conhecida, só grava com `--max-chars`. A API de voz da OpenAI ficou de fora: é desligada em 2027-01-06.
- **Celular bloqueado** (v2.5.0; autor, 2026-12-24): com a voz gravada, os próximos 2 minutos já ficam na memória, porque o celular pode cortar a rede da página, e a tela de bloqueio ganha controles (Media Session). A troca de bloco acontece dentro do `onended`, no mesmo `<audio>` e sem espera: um `setTimeout` ali deixaria o celular suspender a página. Fora da vista, num aparelho de toque, a falha do Google não passa para a voz do navegador, que para ali: o player tenta mais três vezes e pausa.
- **Visitante nunca gasta a cota do autor** (autor, 2026-12-24; requisito, com testes): página pública só toca gravação já feita ou a voz do navegador. `makeAudio` e `serveAudio` respondem 403 sem `user` verificado, e o player ignora `data-live` de outra origem. Não crie rota de geração que funcione sem login, nem com limite por visitante.
- **Versão para ouvir** (v2.4.0; autor, 2026-12-24: "textos para serem ouvidos são diferentes de textos para serem lidos"): o texto falado é **derivado** da página por regras em `tts-reader.js`, enquanto `wrapWords` grava os `data-offset`, e por isso o destaque continua exato. As regras só tiram referências a outro lugar (página, citação, URL, BibTeX), nunca algo que o texto diz; na dúvida, lê. Tabela simples vira uma frase por linha. Não crie um segundo arquivo com o texto falado: ele envelheceria sem aviso.
- **Um guarda e um interruptor, ambos invioláveis** (os dois em `tts-reader.lua`):
  1. **Guarda**: `quarto.doc.is_format('html:js')` — o sufixo `:js` é deliberado e **verificado**: restringe a formatos HTML que suportam JavaScript. Trocar por `'html'` é regressão (uma auditoria externa sugeriu isso em 2026-07-26 alegando que `html:js` seria inválido; é falso, o identificador aparece no próprio Lua que o Quarto instala).
  2. **Interruptor**: `tts-reader-enabled`, default `true` desde a v2.0.0. O opt-in passou a ser registrar o filtro em `filters:`; a flag é o **kill switch** e é o **único** jeito de desativar um filtro já registrado. Duas consequências que nenhuma edição futura pode desfazer: a flag **nunca pode ser removida**, e ela **falha aberta** — qualquer valor que não seja `false`/`no`/`0` liga o player, para que um erro de digitação no YAML não mate a leitura em silêncio.
- **Regra de layout do CSS**: as classes de destaque são ligadas e desligadas palavra a palavra, muitas vezes por segundo. Elas **não podem alterar a caixa da palavra** — nada de `padding` horizontal, margem, borda ou `font-weight` mais pesado, que refluem a linha e fazem o texto saltar enquanto se lê. Use `box-shadow`, que pinta fora da caixa sem participar do layout.
- **Preparação sob demanda**: as palavras são envolvidas em `<span>` quando o bloco é necessário (ponteiro sobre ele, clique, ou a leitura chegando nele), nunca no carregamento. **Não substitua isso por `MutationObserver`**: envolver palavras é ela mesma uma mutação do DOM, e o observer dispararia com as próprias escritas, em loop.
- **Proibições estritas**:
  - Nunca reconstruir um bloco a partir de `innerText`/`innerHTML` para envolver palavras — isso destrói links de citação, itálicos e notas. Use a travessia com `TreeWalker`.
  - Nunca derivar posição de caractere somando o comprimento dos `<span>` — o espaço em branco vive fora deles e a soma desvia um caractere por palavra. Use o `data-offset` gravado.
  - Nunca usar `git add .` ou `git add -A`. Adicione só os arquivos em que trabalhou.
  - Nunca fazer commit de `example.html` ou `example_files/` (são gerados; estão no `.gitignore`).

---

## Verificação obrigatória (antes de qualquer commit em `_extensions/`)

Mecânica, e não negociável:

```bash
node --check _extensions/tts-reader/tts-reader.js     # sintaxe do JS

quarto render example.qmd --to html                    # flag ON  (default true no v2.0.0)
grep -c '<script[^>]*tts-reader\|<link[^>]*tts-reader' example.html   # deve dar 2

quarto render example.qmd --to html -M tts-reader-enabled=false      # kill switch
grep -c '<script[^>]*tts-reader\|<link[^>]*tts-reader' example.html   # deve dar 0
```

Se mexeu no player ou em `tools/recorded-audio/`: `npm --prefix tools/recorded-audio ci` e `npm --prefix tools/recorded-audio test`.

O segundo par é o que protege sites publicados. Se ele der qualquer coisa diferente de `0`, **não commite** — o kill switch quebrou.

> 🚨 **`example.qmd` NÃO pode declarar `tts-reader-enabled` no front matter.** Isso já aconteceu: o commit da v2.0.0 inverteu o default no Lua e deixou `tts-reader-enabled: true` no exemplo, e o primeiro render passou a dar `2` **por causa da flag no documento, não por causa do default** — o teste teria passado igual se o Lua tivesse continuado em `false`. Um teste que não pode falhar não é teste. Sem a flag no exemplo, o primeiro render prova o default e o segundo prova o kill switch.

## O que agentes NÃO conseguem verificar

Nenhum agente aqui reproduz áudio nem clica em botão. Render limpo e sintaxe válida **não** dizem que o player funciona. Só o humano verifica: se a fala começa, se pause/resume retoma perto de onde parou, se o clique numa palavra começa dali, se o texto não salta enquanto as palavras acendem, se o epígrafe é lido uma vez só, e se uma voz "Natural"/"Online" degrada para destaque do bloco inteiro em vez de travar.

**Nunca escreva que o player "está funcionando" com base em render.** Escreva o que foi verificado (sintaxe, injeção, guard) e o que continua por verificar.

---

## Convenções de Git e documentação para agentes

- **Commits permitidos**: agentes podem commitar em `_extensions/`, `example.qmd` e documentos de governança, desde que a verificação obrigatória passe.
- **Staging cirúrgico**: `git add <arquivo>`, nunca `git add .`.
- **Co-commit sincronizado**: toda mudança funcional entra no mesmo commit que a entrada correspondente do `NEWS.md`. Não separe a mudança do seu registro — é isso que impede deriva histórica.
- **`git commit --only <arquivos>`** quando houver qualquer coisa staged que não seja assunto do commit. Um `git commit` sem pathspec leva tudo que está no index, inclusive trabalho alheio em curso.
- Toda entrada do `NEWS.md` escrita por agente termina com:

```markdown
**Metadados de Execução**:
- **Data/Hora**: YYYY-MM-DD HH:MM (Horário Local)
- **Agente**: [Nome] / [Modelo] / [Plataforma]
- **Mensagem do Commit**: "sua mensagem aqui"
- **Arquivos afetados**: caminho/1, caminho/2
```

### Rigor de timestamp — e o gotcha que já corrompeu registros

Todo timestamp (cabeçalho de entrada `## YYYY-MM-DD HH:MM — Título` e o campo `**Data/Hora**`) exige **hora e minuto**, no Horário de Brasília (UTC-3, sem horário de verão). Data sozinha não basta.

> 🚨 **`TZ='America/Sao_Paulo'` NÃO FUNCIONA no Git Bash do Windows e devolve UTC em silêncio** (verificado em 2026-07-26). Todo timestamp obtido assim fica **3h adiantado**. Esse erro corrompeu entradas de `NEWS.md` no repositório da dissertação por bastante tempo antes de ser notado.
>
> ```bash
> date '+%Y-%m-%d %H:%M'          # ✅ correto: já retorna -0300
> TZ='America/Sao_Paulo' date     # ❌ ERRADO: retorna GMT +0000
> ```
>
> **Confira sempre antes de escrever**: `date '+%z'` tem de imprimir `-0300`. Se imprimir `+0000`, o fuso não foi aplicado. Confirmação independente: `git log -1 --date=format:'%Y-%m-%d %H:%M %z'` — divergência de ~3h é este bug, não atraso real.

Se a hora exata não puder ser recuperada com confiança, deixe só a data e explique por quê — **nunca invente um horário**.

---

## Mapa dos documentos

| Documento | Público | Função | Quando atualizar |
|---|---|---|---|
| `AGENTS.md` (este) | Agentes | Estado ATUAL, convenções, armadilhas | Mudança de concepção |
| `CLAUDE.md` | Claude Code | Só `@AGENTS.md` (importa este arquivo) | Nunca |
| `README.md` | Humanos | O que é, como instalar, limitações | Mudança de uso |
| `NEWS.md` | Ambos | Changelog — histórico, nunca reescrito | Toda mudança relevante |
| `TODO.md` | Ambos | Fila de tarefas (Pendente/Prospectivo/Concluído) | Toda sessão que cria ou conclui tarefa |
| `example.qmd` | Ambos | Banco de testes e roteiro de verificação manual | Toda funcionalidade nova |

---

## Estrutura e stack

```
quarto-tts-reader/
├── _extensions/tts-reader/
│   ├── _extension.yml     # metadados; contributes: filters
│   ├── tts-reader.lua     # os dois guardas + injeção dos assets
│   ├── tts-reader.js      # o player
│   └── tts-reader.css     # destaques e barra de controles
├── example.qmd            # ⭐ na RAIZ, não em subpasta (ver abaixo)
├── AGENTS.md / CLAUDE.md (@AGENTS.md) / README.md / NEWS.md / TODO.md / LICENSE
```

**Gotcha verificado (2026-07-26): `example.qmd` tem de ficar na raiz do repositório.** Numa subpasta, sem `_quarto.yml`, o Quarto trata a pasta do documento como raiz do projeto, não encontra `_extensions/` e falha com *"Could not find executable …/tts-reader"*, interpretando o nome do filtro como caminho de executável. É a mesma estrutura das extensões oficiais (`quarto-ext/*`).

Sem build, sem dependências, sem gerenciador de pacotes. JavaScript puro (ES5-compatível, sem transpilação), Lua para o filtro, Quarto ≥ 1.4.
