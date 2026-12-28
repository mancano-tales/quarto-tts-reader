# TODO — quarto-tts-reader

> Opcional: o registro do trabalho são as issues, os PRs e os commits. Item novo no topo de cada seção, com data e quem criou ou concluiu.

## Pendente

- **[2026-12-27 — Claude Opus 5.6]** **Ouvir a v2.6.0.** Percorrer o roteiro do `example.qmd` com voz de verdade, no Edge e num celular (Android e iPhone), inclusive com a tela bloqueada e uma página gravada. Os testes automáticos usam voz de mentira.

- **[2026-12-27 — Claude Opus 5.6]** **Decisões do autor sobre o repositório público** (o GitHub Pages foi ligado em 2026-12-27; a Release v2.6.0 saiu e a inscrição foi enviada em 2026-12-28, em mcanouil/quarto-extensions#447): dizer se a governança interna (`tools/plano_issue.py`, `repo-governance/`, `.claude/`, exigência do trailer `Agent:` em PR de fora) deve continuar num repositório que recebe gente de fora.

- **[2026-07-27 18:42 — Claude Opus 5]** **Decidir se o toggle de clique sobe para a barra.** Hoje ele vive no menu ⚙, sob "Interação:" ([tts-reader.js:991](_extensions/tts-reader/tts-reader.js)). O plano original pedia um botão na barra (`🖱️ Clique ON/OFF`); **movi para o menu por julgamento meu**, não por restrição técnica: a barra já quebrava em duas linhas em tela estreita e o seletor de idioma ia entrar ao lado, e é preferência de ajustar uma vez, não de mexer enquanto se lê. O autor cobrou a ausência em 2026-07-27, o que é indício de que o menu esconde demais. Opções: (a) manter no menu e melhorar a descoberta; (b) promover para a barra aceitando o custo de espaço; (c) promover só em telas largas, via `@media (min-width: …)`. **Decisão do autor.**

## Prospectivo

- **[2026-12-27 — revisões do Neon e do Astra]** Ler só o trecho selecionado; mostrar o tempo que falta; mais línguas na interface (copiar o bloco `en` de `UI`). RevealJS e provedores novos ficam para quando alguém pedir.

- **[2026-07-27 18:42 — Claude Opus 5]** **Extensão de navegador Chromium, em repositório NOVO.** O autor prefere este player ao Read Aloud do Edge e quer usá-lo fora do Quarto. **Não fazer aqui**: a identidade e a governança deste repositório são de extensão Quarto, e `_extension.yml` não convive com `manifest.json`. Repo sugerido: `tts-reader-extension`, com o `tts-reader.js` copiado (não submodularizado a princípio — deixe divergir e reconcilie depois, quando souber o que de fato mudou).

  **O que viaja sem alteração** (é a maior parte do valor e a parte mais cara de reescrever): a IIFE inteira do `tts-reader.js`, que só depende de `document`, `speechSynthesis` e `localStorage`; o CSS; o cursor de teclado e os atalhos; o `TreeWalker` e os `data-offset`; os watchdogs de `speechSynthesis` que custaram quatro rodadas de auditoria.

  **Pacotes de trabalho, em ordem de execução:**
  1. **Esqueleto MV3.** `manifest_version: 3`, `permissions: ["activeTab", "storage", "scripting"]`, um `action` que injeta sob demanda. `activeTab` em vez de `<all_urls>` evita o aviso assustador de instalação — e o clique no botão fornece o gesto de usuário que o `speak()` exige em algumas plataformas.
  2. **Porte do content script.** Injetar o JS com `chrome.scripting.executeScript` e o CSS com `chrome.scripting.insertCSS` (esta última é isenta do CSP da página; um `<style>` injetado à mão nem sempre é). Guardar contra dupla injeção.
  3. **Migrar a persistência.** `localStorage` num content script é **por origem**: a voz escolhida num site não valeria em outro. Trocar por `chrome.storage.sync` — atinge `readStored`/`writeStored` e as chaves `tts-reader-voice`, `-rate`, `-lang`, `-click-to-read`, `-opts`. A API é assíncrona, então `buildBar()` precisa ler antes de montar, ou ajustar os selects depois.
  4. **Heurística de raiz de conteúdo.** Hoje é `document.querySelector('main') || document.body`, que numa página qualquer coleta menu, aviso de cookie, rodapé e "leia também". Substituir por: `article` → `main` → elemento com maior volume de texto próprio; lista negra `nav, header, footer, aside, form, [role=navigation]`. **Não usar a saída do Readability.js**: ela clona e reconstrói o DOM, e sem vínculo com a árvore viva não há como destacar no lugar.
  5. **Barra em Shadow DOM** com `all: initial`, senão o CSS da página a atropela. Os realces **não** podem ir para o shadow — eles envolvem texto da página e vivem no DOM dela; ali a defesa é `!important` nas propriedades de destaque.
  6. **Sobreviver a DOM que se mexe** — *este é o pacote difícil e o único que exige decisão arquitetural*. Uma SPA troca conteúdo sem recarregar e um re-render do React apaga os `<span class="tts-word">` no meio da frase. O código **proíbe `MutationObserver`** por motivo documentado: envolver palavras é ela mesma uma mutação, e o observer dispararia com as próprias escritas, em laço. Saída conhecida: desconectar o observer enquanto `wrapWords()` escreve, ou descartar mutações cujo `target.closest('.tts-word')` não seja nulo. **Reservar uma sessão só para isto**; é onde o projeto pode dar errado.
  7. **Tabela de adaptadores por site.** As classes acadêmicas são do Pandoc: `.citation`, `.footnote-ref`, `.footnotes`. Fora do Quarto elas não existem e o item mais valioso do menu ⚙ vira no-op silencioso. Mapear por domínio: Pandoc/Quarto (`.citation`), Wikipédia (`.reference`), arXiv/LaTeXML (`.ltx_cite`), SciELO. Cresce por adição, é o diferencial real, e é o que o Edge não faz.
  8. **Limitações a documentar, não a resolver**: `querySelectorAll` não atravessa Shadow DOM (sites feitos de web components ficam invisíveis); `<iframe>` só funciona tratando frames; e o destaque palavra a palavra continua indisponível com vozes remotas, porque a limitação do `onboundary` é da Web Speech API e não deste código.

  **Escopo mínimo útil**: os pacotes 1–5 já dão uma extensão carregada como *unpacked* em `chrome://extensions`, que serve Chrome, Edge, Brave, Opera, Vivaldi e Arc de uma vez — sem loja, sem revisão, sem política de privacidade. Para uso pessoal isso basta e evita todo o custo de publicação. Publicar na Web Store só se houver intenção de distribuir.

- **[2026-07-26 11:56 — Claude Opus 5]** **Falar matemática em vez de pular.** Desde a v1.1.1, `.katex`, `mjx-container` e afins são excluídos do texto falado: ler a subárvore daria a fórmula duas vezes (cópia MathML acessível + glifos visuais), e a metade visual sai como caracteres soltos. Pular é o menos ruim, não o certo. O caminho provável é ler o atributo `alttext` do MathML, ou o LaTeX de origem, que costumam existir no DOM.

## Concluído

- **[2026-07-27 18:42 — Claude Opus 5]** **Botão de fechar a barra — correção de um defeito que a v2.0.0 criou.** Até a v1.2.0 o player só aparecia para quem o ligasse. Desde que o default virou `true`, ele aparece para **todo visitante do site publicado**, e o visitante **não tem como dispensá-lo**: a barra ocupa ~76px do rodapé e não há botão de fechar. `tts-reader-enabled` é decisão de quem renderiza, não de quem lê. O `planning-repo`, de onde veio o visual da v2.3.0, resolve isso com o `.mini-player-close`; o `×` foi a única peça que não portei. **Isto é correção, não funcionalidade nova** — sugerido `v2.3.1`. Especificação:
  1. Botão `×` (`id="tts-bar-close"`, `aria-label="Fechar o leitor"`) na ponta direita do grupo da direita, depois do menu ⚙, em `buildBar()`.
  2. Ao fechar: chamar **`stop()` primeiro** — sem isso a fala continua com a barra invisível, que é o pior resultado possível —, esconder a barra, e gravar `localStorage['tts-reader-dismissed'] = 'true'`.
  3. **Gotcha do `syncBarPadding()`**: ele escreve `document.body.style.paddingBottom` a partir do `offsetHeight` da barra, e o `ResizeObserver` de `watchBarSize()` pode redisparar depois do fechamento e restaurar o espaço. `syncBarPadding()` precisa de guarda: se dispensado, zerar o padding e retornar.
  4. **Reabrir não pode depender de limpar o `localStorage`.** Um botão discreto e fixo (`▲`, `id="tts-reader-reopen"`, anexado ao `<body>`, `position: fixed` no canto inferior direito) aparece quando dispensado e restaura a barra.
  5. **Estado dispensado torna o player inerte**: `onKeyDown` retorna cedo (`Alt+P` não pode iniciar fala com a barra escondida), `onClick` não inicia leitura, e os blocos perdem o `tabindex` — um cursor de leitura invisível seria uma parada de Tab fantasma. Concentrar isso numa função `applyDismissed()`, no mesmo espírito de `applyClickMode()`, e chamá-la no `init()`.
  6. **Não** ligar `Esc` global ao fechamento sem decidir a precedência: `Esc` já fecha o menu ⚙ e devolve o foco ao botão (listener em `buildOptsMenu`). Se for ligar, a ordem tem de ser: menu aberto → fecha o menu; menu fechado → dispensa a barra. Na dúvida, deixar de fora.
  7. Roteiro de verificação novo no `example.qmd` e entrada no `NEWS.md`, no mesmo commit.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.6.0.**

- **[2026-07-27 15:20 — Claude Opus 5, revisto 15:47]** **A v2.0.0 deixou duas instruções falsas no repositório da dissertação, e a extensão lá está velha.** Verificado em 2026-07-27: `Mancano2026-MA-Thesis` tem a **v1.2.0** instalada e `Annotated-Bibliography` tem a **v1.0.0** — nenhum dos dois tem o teclado da v2.1.0. A pergunta "publicar o player no site?" **já estava respondida**: o comentário no `_quarto.yml:344` registra a decisão do autor de 2026-07-26 de ligar no site publicado, e a flag está em `tts-reader-enabled: true` na linha 396. O que precisa de conserto são as instruções que a inversão do default tornou falsas:
  1. `Mancano2026-MA-Thesis/_quarto.yml:348-349` diz "Para tirar do site sem desinstalar nada, basta remover a linha `tts-reader-enabled: true`". **Isso deixou de funcionar**: sem a linha o default é `true`. Para tirar do site é preciso `tts-reader-enabled: false`.
  2. `Mancano2026-MA-Thesis/tools/preview-html-chapter.ps1:23` passa `-M tts-reader-enabled=true`, agora redundante (inofensivo, mas o comentário acima explica uma razão que não vale mais).
  3. Rodar `quarto update mancano-tales/quarto-tts-reader` nos dois repositórios, re-renderizar e republicar — sem isso os sites continuam servindo o player antigo.
  **Estado em 2026-07-27 16:30, com autorização explícita do autor**: (1) e (3) **feitos na dissertação** — extensão em `_extensions/mancano-tales/tts-reader/` na v2.3.0, `_quarto.yml` apontando para `mancano-tales/tts-reader` e a nota falsa corrigida; render de teste de um capítulo injeta `tts-reader-2.3.0`. **Não commitado** naquele repositório: o autor tem trabalho em curso lá e o commit é dele. **Falta**: (a) commitar isso na dissertação, (b) apagar o diretório obsoleto `_extensions/tts-reader/` (v1.2.0), que ficou órfão porque a instalação antiga não era namespaced, (c) o item 2 do `preview-html-chapter.ps1`, (d) republicar, (e) tudo isso ainda por fazer em `Annotated-Bibliography`, que segue na v1.0.0.
  **→ 2026-12-27 (Claude Opus 5.6): Superado: a dissertação já usa a extensão atualizada pelo próprio repositório dela.**

- **[2026-07-26 07:43 — Claude Opus 5]** **Verificação manual do player no navegador.** Nada do comportamento de áudio foi verificado: nenhum agente reproduz som nem clica em botão. Rodar `quarto render example.qmd --to html`, abrir no Edge e percorrer o roteiro escrito no próprio `example.qmd` — fala inicia; pause/resume retoma perto de onde parou; clique numa palavra começa dali; links de citação navegam sem iniciar a leitura; o texto **não** salta enquanto as palavras acendem; o epígrafe é lido **uma** vez; com voz "Natural"/"Online" o bloco inteiro destaca em vez de a interface travar. *Bloqueia o uso na dissertação.*
  **→ 2026-12-27 (Claude Opus 5.6): Substituído pelo item novo em Pendente, com o roteiro reescrito do `example.qmd`.**

- **[2026-07-26 07:43 — Claude Opus 5]** **Instalar na dissertação (WP4 do plano).** Rodar `quarto add mancano-tales/quarto-tts-reader` em `Mancano2026-MA-Thesis`, registrar o filtro no `_quarto.yml` sob `format: html:` (liga em todos os capítulos de uma vez), ajustar `tools/preview-html-chapter.ps1` para passar `-M tts-reader-enabled=true`, confirmar que `tools/publish.ps1` **não** passa nada, e remover o bloco `{=html}` do capítulo `0102`. Lembrete de governança: o agente não faz staging de `.qmd` de `3-texts/` por conta própria, e deve usar `git commit --only` para não arrastar prosa do autor. *Depende da verificação manual acima.*
  **→ 2026-12-27 (Claude Opus 5.6): Feito em 2026-07-27.**

- **[2026-07-26 07:43 — Claude Opus 5]** **Registrar no meta-repositório.** Adicionar este repo ao `README.md` da raiz (papel: "Extensão Quarto de leitura em voz alta"; status: `ATIVO`) e ao `NEWS.md` da raiz, no mesmo commit. **Exige sessão própria na raiz e plano em `0-meta/plan/`** — não pode ser feito de uma sessão aberta na dissertação nem aqui.
  **→ 2026-12-27 (Claude Opus 5.6): Feito.**

- **[2026-07-26 11:56 — Claude Opus 5]** **Decidir se tabela deve mesmo ser lida célula a célula.** A v1.1.1 acrescentou `td`/`th` ao seletor porque o conteúdo era pulado em silêncio — perda de conteúdo é pior que leitura tediosa. Mas ouvir o apêndice do codebook célula a célula pode ser insuportável na prática. Se for, a decisão deve ser **explícita e documentada**, não um esquecimento do seletor: remover `td, th` e registrar aqui o porquê. Avaliar depois do primeiro teste de escuta real.
  **→ 2026-12-27 (Claude Opus 5.6): Resolvido na v2.4.0: tabela simples é lida por linha, como frase.**

- **[2026-07-26 11:31 — Claude Opus 5]** **Iniciar leitura a partir do teclado.** Hoje a barra é totalmente operável por teclado, mas não há como focar uma palavra do meio do texto e ler dali sem mouse (apontado em auditoria, 2026-07-26). **Não** resolver com `tabindex="0"` nas palavras: um capítulo tem milhares delas, e milhares de paradas de Tab tornariam a página inutilizável para quem navega por teclado — o remédio seria pior que o problema. Caminhos a avaliar: navegação por bloco (atalho que move o "cursor de leitura" entre blocos), ou ler a partir do elemento que já tem foco.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.1.0.**

- **[2026-07-26 07:43 — Claude Opus 5]** Suporte a idioma por documento: hoje a voz é escolhida na barra e o `lang` vem da voz. Ler `lang` do documento e pré-selecionar uma voz compatível seria mais previsível para textos em português.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.4.0 e, na interface, na v2.6.0.**

- **[2026-07-26 07:43 — Claude Opus 5]** Atalhos de teclado (espaço para play/pause, setas para bloco anterior/próximo), com cuidado para não sequestrar a digitação em campos de formulário.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.1.0.**

- **[2026-07-26 07:43 — Claude Opus 5]** Persistir voz e velocidade escolhidas em `localStorage`, para não reconfigurar a cada render do preview.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.2.0.**

- **[2026-07-26 07:43 — Claude Opus 5]** Avaliar tema escuro: as cores de destaque (`#facc15`, `#e0f2fe`) foram escolhidas sobre fundo claro e podem ficar ruins no tema escuro do Quarto.
  **→ 2026-12-27 (Claude Opus 5.6): Feito na v2.3.0.**

- **[2026-07-27 16:19 — Claude Opus 5]** **v2.3.0: visual portado do `planning-repo`.** Papel/tinta/terracota no lugar do vidro fosco; régua de 3px, tipografia mono editorial sem fonte de rede, um único botão preenchido, ponto pulsante de fala em curso com guarda de movimento reduzido, realces fora da paleta Tailwind com contrastes calculados e dois azuis de link para os dois fundos. Realces permanecem idênticos em tema claro e escuro, de propósito. **Aparência inteiramente por verificar** — roteiro na § "Visual" do `example.qmd`.

- **[2026-07-27 16:04 — Claude Opus 5]** **v2.2.0: persistência, filtro de idioma e clique desligável.** Voz (por `voiceKey`) e velocidade passam a viver no `localStorage`; seletor `Lang` agrupa por subtag primária com opção "Todos" e nunca interrompe a leitura ao filtrar; clique na palavra desligável no menu ⚙, com chave própria e sem passar por `applyOpts()`. **Por verificar no navegador** — roteiro na § "Persistência, filtro de idioma e clique" do `example.qmd`.

- **[2026-07-27 15:31 — Claude Opus 5]** **v2.1.0: operação por teclado.** Cursor de leitura por *roving tabindex* (uma parada de Tab no documento inteiro), `↑`/`↓` entre parágrafos e `Enter` para ler dali; atalhos `Alt+P`, `Alt+Shift+←/→`, `Alt+.`, `Alt+↑/↓`; `Esc` fecha o menu ⚙ devolvendo o foco; região `aria-live` separada só para mudanças de estado. Resolve o item Prospectivo de 2026-07-26 11:31 ("Iniciar leitura a partir do teclado"), respeitando a advertência dele de não usar `tabindex="0"` nas palavras. **Comportamento de teclado por verificar no navegador** — roteiro na § "Operação por teclado" do `example.qmd`.

- **[2026-07-27 15:20 — Claude Opus 5]** **v2.0.1: correções do commit da v2.0.0.** Removida a flag `tts-reader-enabled: true` do front matter do `example.qmd` (ela mascarava o próprio default que o teste de render deveria provar); comentário de cabeçalho do `tts-reader.lua` e seção "Estado atual" do `CLAUDE.md`, que ainda descreviam o default `false` e "não recurso de publicação"; hard link `AGENTS.md` ↔ `CLAUDE.md`, que estava quebrado (dois arquivos separados de mesmo conteúdo); registro da consequência da inversão sobre os scripts da dissertação (item novo em Pendente).

- **[2026-07-27 15:13 — Antigravity / Gemini 3.6 Flash]** **v2.0.0: Default passou a TRUE, kill switch por flag, redefinição de público no README.** O leitor agora é injetado por padrão ao registrar a extensão no YAML; passar `tts-reader-enabled: false` atua como kill switch de publicação. Reescritas regras de verificação no `CLAUDE.md`/`AGENTS.md` e reposicionado público no `README.md` com aviso de leitores de tela nativos.

- **[2026-07-26 07:43 — Claude Opus 5]** Extração do bloco `{=html}` da dissertação para extensão Quarto standalone: estrutura, filtro Lua com os dois guardas, porte do JS com preparação sob demanda / `position: fixed` / fallback de `onboundary`, CSS sem reflow, `example.qmd` como banco de testes, governança de IA (`CLAUDE.md`/`AGENTS.md`/`NEWS.md`/`README.md`/`TODO.md`), licença MIT e primeiro commit. Verificação mecânica completa; comportamento de áudio por verificar (ver Pendente).
