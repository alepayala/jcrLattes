// report_utils.js
// Shared utility functions for generating JCR Lattes reports

window.JCRReportUtils = {
  // Faixas de JCR na paleta "Vibrant" de Paul Tol, legivel por daltonicos: as quatro
  // cores continuam distintas com protanopia, deuteranopia e tritanopia (a anterior,
  // verde e vermelho, confundia Alto com Sem JCR). Os graficos usam as mesmas cores.
  // CORES_PADRAO e a paleta de fabrica (o botao "Restaurar cores" volta a ela);
  // CORES_PADRAO_ANTIGAS e a anterior, para reconhecer quem a tem salva sem ter
  // escolhido cor nenhuma.
  CORES_PADRAO: { high: '#009988', mid: '#0077BB', low: '#EE7733', none: '#CC3311' },
  CORES_PADRAO_ANTIGAS: { high: '#3daa43', mid: '#a838ca', low: '#e65100', none: '#e03535' },

  // ---- Endereco do curriculo ----
  // http://lattes.cnpq.br/<id> foi desativado pelo CNPq (nov/2026); o curriculo abre em
  // https://busca-cv-lattes.cnpq.br/curriculo/<id>. Todo link que a extensao MOSTRA ou
  // ABRE sai daqui. O que fica GRAVADO nos registros (cvLink) continua no formato antigo:
  // la ele e identificador, casado por expressoes regulares na leitura das propostas, e
  // os bancos ja existentes estao cheios dele.
  //
  // Aceita o ID de 16 digitos ou um link de curriculo (formato antigo ou novo). Outro
  // endereco qualquer (o CV congelado de uma proposta, por exemplo) volta como veio;
  // sem nada reconhecivel, ''.
  URL_CURRICULO: 'https://busca-cv-lattes.cnpq.br/curriculo/',

  // Média de autores por artigo (coluna μ de "Autores" no painel do CV). Desligada em
  // 2026-11-24 porque o Lattes novo corta a lista de autores de parte dos artigos
  // ("et.al") e a contagem deixa de ser confiável. Religada em 2026-12-08, agora
  // decidida CURRÍCULO A CURRÍCULO: o formato antigo continua no ar e traz a lista
  // inteira, então nele o número vale. Quem mostra consulta autoriaConfiavel(cv) —
  // com ela falsa a coluna segue com traços. Os somatórios (sumAuthors,
  // sumAuthorsNonGc) são calculados e gravados dos dois jeitos.
  MEDIA_DE_AUTORES_ATIVA: true,

  // "Último autor" (coluna Últ das tabelas, barra Últ do histograma de rank, marca
  // "Último" na anotação do artigo, filtro "Último autor"). Desligado em 2026-11-24
  // pelo mesmo motivo: nas listas com "et.al" do Lattes novo não dá para saber quem
  // fecha a lista. Religado em 2026-12-08 por currículo, como a média de autores: nos
  // lidos no formato antigo o número vale. Onde autoriaConfiavel(cv) é falsa a coluna
  // fica com traços, o filtro não se aplica e quem é último autor conta como "outras
  // posições". lastAuthorCount é calculado e gravado dos dois jeitos.
  ULTIMO_AUTOR_ATIVO: true,

  // Posição de autoria fora do 1º lugar ("ordem: N" na anotação do artigo, histograma
  // "Distribuição por Rank de Autoria", campo "Rank do autor" das opções). Desligada em
  // 2026-11-24: a posição só foi confirmada (pelo DOI) para o 1º autor. Desligada, o
  // rank alvo vale sempre 1 e o histograma dá lugar a um aviso.
  POSICAO_DE_AUTOR_ATIVA: false,

  // Número de autores do artigo ("N autores" na anotação do artigo). Desligado em
  // 2026-11-24: nas listas com "et.al" do Lattes novo é só um mínimo.
  NUMERO_DE_AUTORES_ATIVO: false,

  // Grandes colaborações (coluna GC das tabelas, barra GC do histograma de rank, filtro
  // "Grandes colaborações", marca na anotação do artigo). Desligadas em 2026-11-24: no
  // Lattes novo o "et.al" não distingue grande colaboração de lista cortada. Religadas
  // em 2026-12-10 por currículo, como o último autor e a média: no formato antigo o
  // "et.al" só aparece a partir de 21 autores, então a contagem vale. Onde
  // autoriaConfiavel(cv) é falsa a coluna fica com traços, o filtro fica travado e
  // nenhum artigo é tratado como GC. gcCount e hasEtAl são gravados dos dois jeitos.
  GRANDES_COLABORACOES_ATIVAS: true,

  // Rank alvo em vigor: o pedido, ou 1 enquanto a posição de autoria está desligada.
  rankAlvoEfetivo: function (pedido) {
    if (!this.POSICAO_DE_AUTOR_ATIVA) return 1;
    const n = parseInt(pedido, 10);
    return isNaN(n) || n < 1 ? 1 : n;
  },
  TEXTO_DESABILITADO: 'Temporariamente desabilitado',
  // Mostrado onde o indicador existe, mas este CV veio do Lattes novo.
  TEXTO_SO_NO_ANTIGO: 'Indisponível: currículo lido na nova Plataforma Lattes, que corta a lista de autores',

  // Grandes colaboracoes no CV lido no site novo. No formato antigo "et.al" significa
  // 21 autores ou mais; no site novo a mesma marca aparece em artigo comum de lista
  // cortada, e os dois casos ficam indistinguiveis.
  //
  // ATENCAO: estes textos vao para atributos title="...". Aspas retas aqui dentro
  // fecham o atributo e o navegador mostra so o comeco da frase -- use as tipograficas
  // (“ ”). Quem monta o HTML escapa com _esc, mas a frase ja nasce segura.
  TEXTO_GC_DESABILITADA: 'Desabilitado: na nova Plataforma Lattes o “et.al” marca tanto uma grande colaboração quanto uma lista de autores cortada, e os dois casos não se distinguem.',

  // Marca de aviso no cabecalho de uma coluna que nao da para calcular aqui. Vai junto
  // do rotulo, para que o traco das celulas nao passe por zero a quem nao conhece o
  // problema; a explicacao inteira fica na dica do proprio cabecalho.
  AVISO_COLUNA: ' <span style="color: #E65100; font-weight: normal;" aria-hidden="true">⚠</span>',
  // ok = a coluna pode ser calculada aqui; falso devolve a marca.
  avisoSeNao: function (ok) { return ok ? '' : this.AVISO_COLUNA; },

  // ---- De que formato do Lattes veio o currículo ----
  //
  // lidoNoLattesNovo e gravado por quem le o CV (false no formato antigo, true na
  // pagina nova e na API). Registro antigo nao tem a chave: ela se incorpora sozinha
  // nas proximas leituras, e ate la vale a deducao abaixo.
  //
  // A deducao e exata. O leitor antigo (lattes_parser.js) marca hasEtAl em QUALQUER
  // referencia que contenha "et.al" e, com isso, forca authorCount a pelo menos
  // AUTORES_GRANDE_COLABORACAO (21). O leitor novo escreve o mesmo "et.al" quando o
  // site corta a lista, mas ali hasEtAl so e verdadeiro com COLLABORATION ou com 21
  // nomes listados. Logo "et.al" na referencia com hasEtAl falso so pode ter saido do
  // site novo -- e hasEtAl e justamente a forma gravada do criterio "21 autores ou
  // mais", por isso a conta nao e refeita aqui.
  //
  // Mede o que da para medir: um CV do site novo em que nenhum artigo foi cortado e
  // indistinguivel de um do formato antigo, e nesse caso os numeros valem igual.
  listaDeAutoresCortada: function (pub) {
    if (!pub || pub.hasEtAl) return false;
    return String(pub.reference || '').includes('et.al');
  },

  // Os indicadores que dependem da lista inteira de autores (ultimo autor, numero
  // medio de autores, grandes colaboracoes, histograma de rank) valem neste CV?
  //
  // SOLUCAO TRANSITORIA, ate o CNPq corrigir as listas de autores do site novo. A chave
  // grava a ORIGEM do CV, nao a confiabilidade: no dia da correcao, os CVs lidos depois
  // dela continuarao com lidoNoLattesNovo true. A saida sao dois pontos -- esta funcao
  // passa a decidir so pelos artigos (a deducao abaixo ja separa os lidos antes da
  // correcao, que guardam o "et.al" cortado) e AUTORIA_COMPLETA, em content.js, vira
  // verdadeiro. Sem migracao.
  autoriaConfiavel: function (cv) {
    if (!cv) return false;
    if (typeof cv.lidoNoLattesNovo === 'boolean') return !cv.lidoNoLattesNovo;
    const pubs = Array.isArray(cv.publications) ? cv.publications : [];
    return !pubs.some(p => this.listaDeAutoresCortada(p));
  },

  // Num relatorio de grupo o total soma CVs de varias origens: basta um lido no site
  // novo para a soma ficar sem sentido, entao ela so aparece se TODOS servirem.
  autoriaConfiavelNoGrupo: function (cvs) {
    const lista = Array.isArray(cvs) ? cvs.filter(Boolean) : [];
    return lista.length > 0 && lista.every(cv => this.autoriaConfiavel(cv));
  },

  // A ordem de participacao nos papers deste CV pode ser mostrada? O interruptor geral
  // (POSICAO_DE_AUTOR_ATIVA) libera para todos; fora dele, ainda vale onde a lista de
  // autores veio inteira, isto e, no formato antigo do Lattes -- la a posicao de cada
  // autor e exata. No site novo a lista e cortada e so o 1o autor e confiavel.
  posicaoConfiavel: function (autoriaOk) {
    return this.POSICAO_DE_AUTOR_ATIVA || autoriaOk === true;
  },

  urlCurriculo: function (idOuLink) {
    const t = String(idOuLink || '').trim();
    if (!t) return '';
    if (/^\d{16}$/.test(t)) return this.URL_CURRICULO + t;
    const m = t.match(/^https?:\/\/(?:www\.)?(?:lattes\.cnpq\.br|busca-cv-lattes\.cnpq\.br\/curriculo)\/(\d{16})\/?$/i);
    if (m) return this.URL_CURRICULO + m[1];
    return /^https?:\/\//i.test(t) ? t : '';
  },

  // ---- Opcoes da extensao ----
  // Limiares de JCR, periodo customizado, rank do autor, cores e filtros sao UMA
  // configuracao, compartilhada pelo painel do CV Lattes e pelos relatorios, gravada
  // em chrome.storage na chave abaixo (a mesma que o content.js ja usava). Os filtros
  // (mostrar/ocultar por faixa e por autoria, e o periodo do CV) so sao lembrados
  // quando lembrarFiltros esta ligado; desligado, cada tela comeca mostrando tudo.
  OPCOES_CHAVE: 'jcr_lattes_settings',

  // Valores efetivos a partir do objeto gravado, que pode faltar ou vir incompleto.
  opcoesEfetivas: function (salvo) {
    const s = salvo || {};
    const num = (v, d) => { const n = parseFloat(v); return isNaN(n) ? d : n; };
    const int = (v, d, min) => { const n = parseInt(v, 10); return isNaN(n) || n < min ? d : n; };
    const antigas = this.CORES_PADRAO_ANTIGAS, padrao = this.CORES_PADRAO;
    const cor = (k) => {
      const v = s.colors && s.colors[k];
      return v && /^#[0-9a-f]{6}$/i.test(v) && v.toLowerCase() !== antigas[k] ? v : padrao[k];
    };
    const lembrar = s.lembrarFiltros !== false;
    const t = (lembrar && s.toggles) || {};
    const j = t.jcr || {}, a = t.author || {};
    return {
      highJcr: num(s.highJcr, 7),
      lowJcr: num(s.lowJcr, 1.5),
      customYears: int(s.customYears, 1, 0),
      targetAuthorRank: this.rankAlvoEfetivo(s.targetAuthorRank),
      cores: { high: cor('high'), mid: cor('mid'), low: cor('low'), none: cor('none') },
      lembrarFiltros: lembrar,
      filtros: {
        jcr: { high: j.high !== false, mid: j.mid !== false, low: j.low !== false, none: j.none !== false },
        author: { first: a.first !== false, last: a.last !== false, others: a.others !== false, gc: a.gc !== false },
        period: ['all', 'recent', 'last10', 'custom'].includes(t.period) ? t.period : 'all'
      }
    };
  },

  // Faixas e graficos passam a usar estas cores ({ high, mid, low, none }).
  aplicarCores: function (cores) {
    const c = cores || this.CORES_PADRAO;
    this.COLORS.highJcr = this.GRAPH_COLORS.highJcr = c.high;
    this.COLORS.midJcr = this.GRAPH_COLORS.midJcr = c.mid;
    this.COLORS.lowJcr = this.GRAPH_COLORS.lowJcr = c.low;
    this.COLORS.noJcr = this.GRAPH_COLORS.noJcr = c.none;
    this.COLORS.authorRank = c.high;
  },

  // Mescla `parcial` no objeto gravado (toggles.jcr/author um nivel abaixo), sem
  // apagar o que o content.js guarda junto (tabelas recolhidas, secoes do CV...).
  mesclarOpcoes: function (salvo, parcial) {
    const s = Object.assign({}, salvo || {});
    const p = parcial || {};
    Object.keys(p).forEach(k => {
      if (k === 'colors') s.colors = Object.assign({}, s.colors || {}, p.colors);
      else if (k === 'toggles') {
        const t = Object.assign({}, s.toggles || {});
        Object.keys(p.toggles).forEach(tk => {
          const v = p.toggles[tk];
          t[tk] = (v && typeof v === 'object' && !Array.isArray(v)) ? Object.assign({}, t[tk] || {}, v) : v;
        });
        s.toggles = t;
      } else s[k] = p[k];
    });
    return s;
  },

  lerOpcoes: function () {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(this.OPCOES_CHAVE, (r) => {
          resolve((!chrome.runtime.lastError && r && r[this.OPCOES_CHAVE]) || {});
        });
      } catch (e) { resolve({}); }
    });
  },

  salvarOpcoes: async function (parcial) {
    const atual = await this.lerOpcoes();
    const novo = this.mesclarOpcoes(atual, parcial);
    await new Promise((resolve) => {
      try { chrome.storage.local.set({ [this.OPCOES_CHAVE]: novo }, () => resolve()); }
      catch (e) { resolve(); }
    });
    return novo;
  },

  // Dialogo de opcoes, o mesmo no CV Lattes e nos relatorios. Cada tela passa os ids
  // dos seus controles (`ids`), porque a logica que ja reage a eles continua a de
  // cada lado; `o` sao os valores (formato de opcoesEfetivas). `comPeriodo` inclui o
  // filtro por periodo, que so existe no CV. Nasce escondido; ligarDialogoOpcoes o
  // abre pelo botao da engrenagem.
  // cfg: { ids, o, comPeriodo, autoriaConfiavel }
  dialogoOpcoesHTML: function (cfg) {
    const ids = cfg.ids, o = cfg.o, rank = o.targetAuthorRank;
    // O filtro "Ultimo autor" so faz sentido onde a lista de autores vem inteira. Num
    // CV do Lattes novo ninguem e ultimo, e marcar o filtro esconderia os artigos sem
    // mostrar nada no lugar -- entao ali a caixa fica travada, como quando o indicador
    // inteiro estava desligado. Quem chama informa; sem informar, so o interruptor
    // geral decide (nao trava um controle por omissao de quem montou o dialogo).
    const ultimoAqui = this.ULTIMO_AUTOR_ATIVO && cfg.autoriaConfiavel !== false;
    const gcAqui = this.GRANDES_COLABORACOES_ATIVAS && cfg.autoriaConfiavel !== false;
    const marc = (v) => (v ? ' checked' : '');
    const caixa = 'border: 1px solid #ddd; border-radius: 6px; padding: 10px 12px; margin: 0;';
    const leg = 'font-weight: bold; padding: 0 4px; color: #333;';
    const num = 'width: 56px; padding: 3px; text-align: center;';
    const faixa = (k, rotulo) => `
        <div style="display: flex; align-items: center; gap: 8px; margin: 3px 0;">
          <input type="color" id="${ids.cor[k]}" value="${o.cores[k]}" title="Cor da faixa ${rotulo}" style="width: 26px; height: 22px; padding: 0; border: 1px solid #ccc; cursor: pointer; background: transparent;">
          <label style="cursor: pointer;"><input type="checkbox" id="${ids.jcr[k]}"${marc(o.filtros.jcr[k])}> ${rotulo}</label>
        </div>`;
    const periodo = !cfg.comPeriodo ? '' : `
      <fieldset style="${caixa}">
        <legend style="${leg}">Produções do CV por período</legend>
        ${[['all', 'Todas'], ['recent', 'Últimos 5 anos'], ['last10', 'Últimos 10 anos'], ['custom', 'Período customizado']].map(([v, r]) =>
          `<label style="display: block; cursor: pointer; margin: 3px 0;"><input type="radio" name="${ids.periodo}" value="${v}"${marc(o.filtros.period === v)}> ${r}</label>`).join('')}
      </fieldset>`;
    return `
<div id="${ids.dialogo}" class="no-print" role="dialog" aria-modal="true" aria-labelledby="${ids.dialogo}-titulo"
     style="display: none; position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,0.35); align-items: center; justify-content: center; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;">
  <div style="background: #fff; color: #333; border-radius: 8px; width: min(640px, 94vw); max-height: 90vh; overflow: auto; padding: 16px 18px; box-shadow: 0 8px 30px rgba(0,0,0,0.3); font-size: 13px; text-align: left;">
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
      <h3 id="${ids.dialogo}-titulo" style="margin: 0; font-size: 1.15em; color: #1565C0;">⚙️ Opções</h3>
      <button type="button" data-fechar-opcoes title="Fechar (Esc)" style="border: none; background: none; font-size: 20px; cursor: pointer; color: #666; line-height: 1;">×</button>
    </div>
    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(270px, 1fr)); gap: 12px;">
      <fieldset style="${caixa}">
        <legend style="${leg}">Limiares de JCR</legend>
        <div style="margin: 3px 0;">Alto: JCR ≥ <input type="number" id="${ids.high}" value="${o.highJcr}" step="0.5" min="0" style="${num}"></div>
        <div style="margin: 3px 0;">Médio: JCR ≥ <input type="number" id="${ids.low}" value="${o.lowJcr}" step="0.5" min="0" style="${num}"></div>
        <div style="color: #777; font-size: 0.9em; margin-top: 4px;">Abaixo do médio, Baixo; sem fator de impacto, Sem JCR.</div>
      </fieldset>
      <fieldset style="${caixa}">
        <legend style="${leg}">Período customizado</legend>
        <div style="margin: 3px 0;"><input type="number" id="${ids.custom}" value="${o.customYears}" min="0" style="${num}"> anos</div>
        <div style="color: #777; font-size: 0.9em; margin-top: 4px;">N anos completos mais o ano atual (0 = só o ano atual). É a linha "período customizado" das tabelas.</div>
      </fieldset>
      <fieldset style="${caixa}">
        <legend style="${leg}">Faixas de JCR: cor e exibição</legend>
        ${faixa('high', 'Alto')}${faixa('mid', 'Médio')}${faixa('low', 'Baixo')}${faixa('none', 'Sem JCR')}
        <button type="button" id="${ids.restaurar}" style="margin-top: 8px; padding: 4px 10px; cursor: pointer; border: 1px solid #1565C0; color: #1565C0; background: #fff; border-radius: 4px;" title="Volta à paleta padrão, legível por daltônicos">↺ Restaurar cores padrão</button>
      </fieldset>
      <fieldset style="${caixa}">
        <legend style="${leg}">Autoria</legend>
        <div style="margin: 3px 0 6px;"><span${this.POSICAO_DE_AUTOR_ATIVA ? '' : ` title="${this.TEXTO_DESABILITADO}" style="color: #999;"`}>Rank do autor: <input type="number" id="${ids.rank}" value="${rank}" min="1" max="99" style="${num}"${this.POSICAO_DE_AUTOR_ATIVA ? '' : ' disabled'}></span></div>
        <label style="display: block; cursor: pointer; margin: 3px 0;"><input type="checkbox" id="${ids.autor.first}"${marc(o.filtros.author.first)}> <span id="${ids.rotuloRank}">${rank}º Autor</span></label>
        <label style="display: block; cursor: pointer; margin: 3px 0;${ultimoAqui ? '' : ' color: #999;'}"${ultimoAqui ? '' : ` title="${this.ULTIMO_AUTOR_ATIVO ? this.TEXTO_SO_NO_ANTIGO : this.TEXTO_DESABILITADO}"`}><input type="checkbox" id="${ids.autor.last}"${marc(o.filtros.author.last)}${ultimoAqui ? '' : ' disabled'}> Último autor</label>
        <label style="display: block; cursor: pointer; margin: 3px 0;"><input type="checkbox" id="${ids.autor.others}"${marc(o.filtros.author.others)}> Outras posições</label>
        <label style="display: block; cursor: pointer; margin: 3px 0;${gcAqui ? '' : ' color: #999;'}"${gcAqui ? '' : ` title="${this._esc(this.GRANDES_COLABORACOES_ATIVAS ? this.TEXTO_GC_DESABILITADA : this.TEXTO_DESABILITADO)}"`}><input type="checkbox" id="${ids.autor.gc}"${marc(o.filtros.author.gc)}${gcAqui ? '' : ' disabled'}> Grandes colaborações (et al.)</label>
      </fieldset>
      ${periodo}
    </div>
    <label style="display: block; cursor: pointer; margin-top: 12px;" title="Ligado: os filtros de exibição valem para o CV Lattes e para os relatórios e continuam na próxima vez. Desligado: cada tela começa mostrando tudo.">
      <input type="checkbox" id="${ids.lembrar}"${marc(o.lembrarFiltros)}> Lembrar os filtros de exibição entre telas e sessões
    </label>
    <div style="display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 14px; border-top: 1px solid #eee; padding-top: 10px;">
      <span style="color: #777; font-size: 0.9em;">Limiares, período, rank e cores valem para o CV Lattes e para os relatórios.</span>
      <button type="button" data-fechar-opcoes style="padding: 6px 16px; cursor: pointer; border: none; background: #1565C0; color: #fff; border-radius: 4px; font-weight: bold;">Fechar</button>
    </div>
  </div>
</div>`;
  },

  // Abre e fecha o dialogo (engrenagem, X, Fechar, Esc, clique fora) e liga o
  // "Restaurar cores". Como as telas se remontam a cada mudanca, a janela guarda se
  // o dialogo estava aberto, e ele reabre sozinho depois da remontagem.
  ligarDialogoOpcoes: function (doc, ids) {
    const dlg = doc.getElementById(ids.dialogo);
    if (!dlg) return;
    const win = doc.defaultView || window;
    const abrir = () => { dlg.style.display = 'flex'; win.__jcrOpcoesAbertas = true; };
    const fechar = () => { dlg.style.display = 'none'; win.__jcrOpcoesAbertas = false; };
    const botao = doc.getElementById(ids.abrir);
    if (botao) botao.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); abrir(); });
    dlg.querySelectorAll('[data-fechar-opcoes]').forEach(b => b.addEventListener('click', fechar));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) fechar(); });
    // um ouvinte de Esc por documento: a remontagem do relatorio (document.open)
    // apaga os ouvintes, entao o anterior e trocado, nunca acumulado
    if (win.__jcrOpcoesEsc) doc.removeEventListener('keydown', win.__jcrOpcoesEsc);
    win.__jcrOpcoesEsc = (e) => {
      const d = doc.getElementById(ids.dialogo);
      if (e.key === 'Escape' && d && d.style.display !== 'none') { d.style.display = 'none'; win.__jcrOpcoesAbertas = false; }
    };
    doc.addEventListener('keydown', win.__jcrOpcoesEsc);
    const restaurar = doc.getElementById(ids.restaurar);
    if (restaurar) restaurar.addEventListener('click', () => {
      const ks = ['high', 'mid', 'low', 'none'];
      ks.forEach(k => { const c = doc.getElementById(ids.cor[k]); if (c) c.value = this.CORES_PADRAO[k].toLowerCase(); });
      // um evento so: quem escuta le as quatro cores de uma vez
      const ult = doc.getElementById(ids.cor.none);
      if (ult) ult.dispatchEvent(new Event('change', { bubbles: true }));
    });
    if (win.__jcrOpcoesAbertas) dlg.style.display = 'flex';
  },
  COLORS: {
    highJcr: '#009988',
    midJcr: '#0077BB',
    lowJcr: '#EE7733',
    noJcr: '#CC3311',
    authorRank: '#009988',
    authorCount: '#666',
    footerText: '#333',
    border: '#ddd',
    borderLight: '#eee',
    backgroundHeader: '#f2f2f2',
    backgroundSubHeader: '#f9f9f9',
    alertBorder: '#ccc',
    spinnerBorder: '#f3f3f3',
    spinnerAccent: '#3498db'
  },

  GRAPH_COLORS: {
    highJcr: '#009988',
    midJcr: '#0077BB',
    lowJcr: '#EE7733',
    noJcr: '#CC3311',
    posDoc: '#EE3377'
  },

  // Linha vertical sutil que separa as colunas fora do eixo horizontal das que o
  // seguem: Ult/GC no grafico de autoria (o eixo e o rank) e EA/IC/Out. no de
  // orientacoes (o eixo e o ano). Sem ela essas barras parecem mais um rank ou
  // mais um ano. Tracejada e de baixo contraste para separar sem competir com as
  // barras; align-self: stretch a faz ir do topo ate a linha de base do grafico.
  SEPARADOR_FORA_DO_EIXO: '<div aria-hidden="true" style="flex: 0 0 0; align-self: stretch; margin: 0 6px; border-left: 1px dashed rgba(0,0,0,0.25);"></div>',

  JOURNAL_STRIP_SUFFIXES: ['(print)', '(online)','(Cambridge. Online)','(Impresso)','(Internet)','(Philadelphia, PA)','(New York)','(São Paulo. Impresso)','(London. 1996. Print)'],

  // Fator de impacto de uma publicacao. Existem DOIS formatos, e isso nao e
  // descuido:
  //   impactFactor  e o que os leitores devolvem, em memoria (lattes_parser)
  //   jif           e o que fica gravado no banco — extractData converte na hora de
  //                 salvar (jif: pub.impactFactor ? parseFloat(...) : 0)
  //
  // Por isso cada lado prefere o formato do seu contexto: aqui e em content.js, que
  // trabalham com dados recem-lidos, impactFactor vem primeiro; o filtro do
  // relatorio em db_tools, que le do banco, inverte a ordem de proposito. Nao
  // "unifique" aquela ordem: ela esta certa para o lado dela.
  //
  // cvNeedsUpdate usa a presenca de impactFactor num registro GRAVADO como sinal de
  // formato antigo, que e o mesmo raciocinio visto do outro lado.
  valorJcr: function (pub) {
    if (!pub) return undefined;
    return pub.impactFactor !== undefined ? pub.impactFactor : pub.jif;
  },

  // Faixa de JCR de um valor de fator de impacto. Uma implementacao so: a regra
  // estava repetida em cinco lugares (tres aqui, uma em db_tools e uma em
  // content.js) e um limiar interpretado de forma diferente em qualquer uma delas
  // faria os mesmos artigos cairem em faixas distintas conforme a tela.
  //
  // Os limiares sao INCLUSIVOS: um artigo com JCR exatamente igual ao limiar alto
  // conta como alto. Valor ausente, zero, negativo ou nao numerico e 'noJcr' — o
  // artigo existe, so nao tem fator de impacto conhecido.
  //
  // O vocabulario aqui e o das estatisticas ('noJcr'). lattes_parser.faixaJcr usa
  // 'none' na mesma conta porque aquele valor vai para o atributo data-jcr-level do
  // DOM da pagina do Lattes, onde o CSS ja espera esse nome.
  faixaDeJcr: function (valor, alto, baixo) {
    if (valor === null || valor === undefined || valor === '' || valor === 0) return 'noJcr';
    const v = parseFloat(valor);
    if (isNaN(v) || v <= 0) return 'noJcr';
    if (v >= alto) return 'high';
    if (v >= baixo) return 'mid';
    return 'low';
  },

  formatNum: function(num) {
    return num.toFixed(2);
  },

  getAvg: function(sum, count) {
    return count > 0 ? this.formatNum(sum / count) : '0.00';
  },

  getSoftColor: function(hex, factor = 0.85) {
    let c = hex.startsWith('#') ? hex.substring(1) : hex;
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    if (c.length === 8) c = c.substring(0, 6); // #rrggbbaa: descarta o canal alpha
    const rgb = parseInt(c, 16);
    let r = (rgb >> 16) & 0xff;
    let g = (rgb >> 8) & 0xff;
    let b = (rgb >> 0) & 0xff;
    r = Math.round(r + (255 - r) * factor);
    g = Math.round(g + (255 - g) * factor);
    b = Math.round(b + (255 - b) * factor);
    return `rgb(${r}, ${g}, ${b})`;
  },


  calculateReportStats: function(publications, patents, events, supervisions, declaredCitations, currentYear, customYears, startYearRecent, startYearLast10, startYearCustom, highJcr, lowJcr, targetAuthorRank = 1) {
    const createStatObj = () => ({ count: 0, sum: 0 });
    const createCitationObj = () => ({ wos: [], scopus: [] });
    const createPatentObj = () => ({ total: 0, statusCounts: {} });
    const createEventObj = () => ({ total: 0, typeCounts: {} });

    const createTotalStatObj = () => ({
      count: 0,
      sum: 0,
      countWithJcr: 0,
      gcCount: 0,
      firstAuthorCount: 0,
      lastAuthorCount: 0,
      sumIfDivAuthors: 0,
      sumAuthors: 0,
      sumAuthorsNonGc: 0,
      countNonGc: 0
    });

    const stats = {
      all: { high: createStatObj(), mid: createStatObj(), low: createStatObj(), noJcr: 0, total: createTotalStatObj(), citations: createCitationObj(), patents: createPatentObj(), events: createEventObj() },
      recent: { high: createStatObj(), mid: createStatObj(), low: createStatObj(), noJcr: 0, total: createTotalStatObj(), citations: createCitationObj(), patents: createPatentObj(), events: createEventObj() },
      last10: { high: createStatObj(), mid: createStatObj(), low: createStatObj(), noJcr: 0, total: createTotalStatObj(), citations: createCitationObj(), patents: createPatentObj(), events: createEventObj() },
      custom: { high: createStatObj(), mid: createStatObj(), low: createStatObj(), noJcr: 0, total: createTotalStatObj(), citations: createCitationObj(), patents: createPatentObj(), events: createEventObj() }
    };

    let minYear = currentYear;
    let maxYear = currentYear;

    const targetRank = this.rankAlvoEfetivo(targetAuthorRank);

    if (publications && Array.isArray(publications)) {
      for (const pub of publications) {
        if (!isNaN(pub.year)) {
          if (pub.year < minYear) minYear = pub.year;
          if (pub.year > maxYear) maxYear = pub.year;
        }
        
        const impactFactorStr = this.valorJcr(pub);
        
        let isFirstAuthor = false;
        if (targetRank === 1) {
          isFirstAuthor = pub.isFirstAuthor;
          if (isFirstAuthor === undefined) {
            isFirstAuthor = pub.authorRank === 1;
          }
        } else {
          isFirstAuthor = pub.authorRank === targetRank;
        }
        
        let isLastAuthor = pub.isLastAuthor;
        if (isLastAuthor === undefined) {
            isLastAuthor = (pub.authorRank === pub.authorCount && !pub.hasEtAl && pub.authorCount > 1);
        }
        
        // ifVal so e usado para somar impacto, entao vale 0 sempre que a faixa e noJcr
        const category = this.faixaDeJcr(impactFactorStr, highJcr, lowJcr);
        const ifVal = category === 'noJcr' ? 0 : parseFloat(impactFactorStr);

        const updateStats = (periodStats) => {
          if (category === 'noJcr') {
            periodStats.noJcr++;
          } else {
            periodStats[category].count++;
            periodStats[category].sum += ifVal;
            periodStats.total.sum += ifVal;
            periodStats.total.countWithJcr++;

            if (pub.authorCount > 0) {
              periodStats.total.sumIfDivAuthors += (ifVal / pub.authorCount);
            }
          }

          if (pub.authorCount > 0) {
            periodStats.total.sumAuthors += pub.authorCount;
          }
          periodStats.total.count++;
          
          if (pub.hasEtAl) {
            periodStats.total.gcCount++;
          } else {
            periodStats.total.countNonGc++;
            if (pub.authorCount > 0) {
              periodStats.total.sumAuthorsNonGc += pub.authorCount;
            }
          }
          
          if (isFirstAuthor) {
            periodStats.total.firstAuthorCount++;
          }
          if (isLastAuthor) {
            periodStats.total.lastAuthorCount++;
          }

          if (pub.wosCitations) periodStats.citations.wos.push(pub.wosCitations);
          if (pub.scopusCitations) periodStats.citations.scopus.push(pub.scopusCitations);
        };

        updateStats(stats.all);
        if (pub.year >= startYearRecent) updateStats(stats.recent);
        if (pub.year >= startYearLast10) updateStats(stats.last10);
        if (pub.year >= startYearCustom) updateStats(stats.custom);
      }
    }

    if (patents && Array.isArray(patents)) {
        for (const patent of patents) {
          const updatePatentStats = (periodStats) => {
            periodStats.patents.total++;
            const status = patent.currentStatus || 'Desconhecido';
            periodStats.patents.statusCounts[status] = (periodStats.patents.statusCounts[status] || 0) + 1;
          };
          updatePatentStats(stats.all);
          if (patent.year >= startYearRecent) updatePatentStats(stats.recent);
          if (patent.year >= startYearLast10) updatePatentStats(stats.last10);
          if (patent.year >= startYearCustom) updatePatentStats(stats.custom);
        }
    }

    if (events && Array.isArray(events)) {
        for (const event of events) {
          const updateEventStats = (periodStats) => {
            periodStats.events.total++;
            let type = event.type || 'Desconhecido';
            type = type.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
            periodStats.events.typeCounts[type] = (periodStats.events.typeCounts[type] || 0) + 1;
          };
          updateEventStats(stats.all);
          if (event.year >= startYearRecent) updateEventStats(stats.recent);
          if (event.year >= startYearLast10) updateEventStats(stats.last10);
          if (event.year >= startYearCustom) updateEventStats(stats.custom);
        }
    }

    const processCitations = (citationObj) => {
      const calculateHIndex = (citations) => {
        citations.sort((a, b) => b - a);
        let h = 0;
        for (let i = 0; i < citations.length; i++) {
          if (citations[i] >= i + 1) h = i + 1;
          else break;
        }
        return h;
      };
      const sum = (arr) => arr.reduce((a, b) => a + b, 0);
      return {
        wos: { sum: sum(citationObj.wos), hIndex: calculateHIndex(citationObj.wos) },
        scopus: { sum: sum(citationObj.scopus), hIndex: calculateHIndex(citationObj.scopus) }
      };
    };

    return {
      all: { ...stats.all, citations: processCitations(stats.all.citations) },
      recent: { ...stats.recent, citations: processCitations(stats.recent.citations) },
      last10: { ...stats.last10, citations: processCitations(stats.last10.citations) },
      custom: { ...stats.custom, citations: processCitations(stats.custom.citations) },
      supervisions: supervisions || {},
      patents: patents || { total: 0, statusCounts: {} },
      events: events || { total: 0, typeCounts: {} },
      declaredCitations: declaredCitations || null,
      highJcr,
      lowJcr,
      minYear,
      maxYear,
      customYears
    };
  },

  // Corpo da tabela de estatisticas de publicacoes: Total, 10 anos, 5 anos e o
  // periodo escolhido pelo usuario, nesta ordem.
  //
  // Existe porque as quatro linhas estavam escritas em TRES lugares — a tabela do
  // topo do CV, a mesma tabela redesenhada quando se mexe nos filtros, e o
  // relatorio — e uma delas tinha 5 e 10 anos trocados. Os numeros estavam certos
  // nas duas, mas as linhas mudavam de lugar ao marcar o filtro, o que faz o leitor
  // comparar periodos diferentes sem perceber.
  //
  // rotuloPeriodo e o unico texto que varia: no CV e um <input> editavel, no
  // relatorio e so o numero.
  //
  // autoriaOk: a lista de autores destes dados vem inteira (autoriaConfiavel). Falso
  // por omissao -- quem nao sabe responder nao mostra numero que possa enganar.
  corpoTabelaPublicacoes: function (stats, anos, rotuloPeriodo, autoriaOk) {
    return [
      this.generateRow(`Total (${anos.min} - ${anos.max})`, stats.all, autoriaOk),
      this.generateRow(`10 anos (${anos.last10} - ${anos.max})`, stats.last10, autoriaOk),
      this.generateRow(`5 anos (${anos.recent} - ${anos.max})`, stats.recent, autoriaOk),
      this.generateRow(rotuloPeriodo, stats.custom, autoriaOk),
    ].join(String.fromCharCode(10));
  },

  // Cada faixa de JCR (alto, médio, baixo) mostra quantidade e média; a soma do JCR
  // aparece só no total. São 15 colunas — quem monta o cabeçalho tem de acompanhar.
  generateRow: function(label, data, autoriaOk) {
    // Ultimo autor e media de autores so saem quando a lista de autores vem inteira:
    // ver autoriaConfiavel. O interruptor geral continua valendo por cima.
    const ultimoOk = this.ULTIMO_AUTOR_ATIVO && autoriaOk === true;
    const mediaOk = this.MEDIA_DE_AUTORES_ATIVA && autoriaOk === true;
    const semAutoria = this.ULTIMO_AUTOR_ATIVO ? this.TEXTO_SO_NO_ANTIGO : this.TEXTO_DESABILITADO;
    // GC segue o mesmo desenho: no formato antigo o "et.al" so e marcado a partir de
    // AUTORES_GRANDE_COLABORACAO, entao a contagem vale. Com o interruptor ligado, o
    // motivo do traco passa a ser o "et.al" ambiguo do site novo -- que e exatamente o
    // que TEXTO_GC_DESABILITADA explica.
    const gcOk = this.GRANDES_COLABORACOES_ATIVAS && autoriaOk === true;
    const semGc = this.GRANDES_COLABORACOES_ATIVAS ? this.TEXTO_GC_DESABILITADA : this.TEXTO_DESABILITADO;
    const bgTotal = '#f8f9fa';
    const bgHigh = this.getSoftColor(this.COLORS.highJcr, 0.85);
    const bgMid = this.getSoftColor(this.COLORS.midJcr, 0.85);
    const bgLow = this.getSoftColor(this.COLORS.lowJcr, 0.85);
    const bgNone = this.getSoftColor(this.COLORS.noJcr, 0.85);

    return `
      <tr style="border-bottom: 1px solid #ddd;">
        <td style="padding: 8px; text-align: left;">${label}</td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};"><strong>${data.total.count}</strong></td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: #ffffff;"><strong>${this.formatNum(data.total.sum)}</strong></td>
        <td style="padding: 8px; text-align: center; background-color: #ffffff;"><strong>${this.getAvg(data.total.sum, data.total.countWithJcr)}</strong></td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};"><strong>${data.total.firstAuthorCount}</strong></td>
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};"${ultimoOk ? '' : ` title="${semAutoria}"`}><strong>${ultimoOk ? data.total.lastAuthorCount : '—'}</strong></td>
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};" title="${mediaOk ? 'Média de Autores (exclui GC)' : semAutoria}"><strong>${mediaOk ? this.getAvg(data.total.sumAuthorsNonGc, data.total.countNonGc) : '—'}</strong></td>
        <td style="padding: 8px; border-left: 1px solid #ccc; text-align: center;"${gcOk ? '' : ` title="${this._esc(semGc)}"`}><strong>${gcOk ? data.total.gcCount : '—'}</strong></td>

        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgHigh};"><strong>${data.high.count}</strong></td>
        <td style="padding: 8px; text-align: center; background-color: ${bgHigh};">${this.getAvg(data.high.sum, data.high.count)}</td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgMid};"><strong>${data.mid.count}</strong></td>
        <td style="padding: 8px; text-align: center; background-color: ${bgMid};">${this.getAvg(data.mid.sum, data.mid.count)}</td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgLow};"><strong>${data.low.count}</strong></td>
        <td style="padding: 8px; text-align: center; background-color: ${bgLow};">${this.getAvg(data.low.sum, data.low.count)}</td>
        
        <td style="padding: 8px; border-left: 1px solid #eee; text-align: center; background-color: ${bgNone};"><strong>${data.noJcr}</strong></td>
      </tr>
    `;
  },

  generateHistogramHTML: function(publications, highVal = 7.0, lowVal = 1.5) {
    highVal = parseFloat(highVal);
    lowVal = parseFloat(lowVal);
    const allJcrValues = publications
      .map(pub => {
        const val = this.valorJcr(pub);
        return val !== null && val !== undefined && val !== '' ? parseFloat(val) : 0;
      });

    const jcrZeroCount = allJcrValues.filter(v => v === 0).length;
    const jcrValues = allJcrValues.filter(v => v > 0);

    if (allJcrValues.length === 0) {
      return `
        <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
          <div style="font-weight: bold; margin-bottom: 8px; color: ${this.COLORS.footerText};">Distribuição de JCR</div>
          <div style="display: flex; flex-grow: 1; align-items: center; justify-content: center; color: #666; font-size: 0.9em;">Sem dados de JCR</div>
        </div>
      `;
    }

    let maxJcr = jcrValues.length > 0 ? Math.ceil(Math.max(...jcrValues)) : 0;
    const binSize = maxJcr > 20 ? Math.ceil(maxJcr / 20) : 1;
    const numBins = maxJcr > 0 ? Math.ceil(maxJcr / binSize) : 0;

    const bins = new Array(numBins).fill(0);
    jcrValues.forEach(val => {
      let binIndex = Math.floor(val / binSize);
      if (binIndex >= numBins) binIndex = numBins - 1;
      bins[binIndex]++;
    });

    const maxCount = Math.max(jcrZeroCount, ...bins);

    let mergedBins = [];
    let zeroStreak = [];

    function flushZeros() {
      if (zeroStreak.length > 1) {
        mergedBins.push({
          count: 0,
          rangeStart: zeroStreak[0].rangeStart,
          rangeEnd: zeroStreak[zeroStreak.length - 1].rangeEnd,
          isMerged: true
        });
      } else {
        zeroStreak.forEach(b => mergedBins.push(b));
      }
      zeroStreak = [];
    }

    bins.forEach((count, i) => {
      const b = { count, rangeStart: i * binSize, rangeEnd: (i + 1) * binSize, isMerged: false };
      if (count === 0) {
        zeroStreak.push(b);
      } else {
        flushZeros();
        mergedBins.push(b);
      }
    });
    flushZeros();

    let barsHTML = '';
    if (jcrZeroCount > 0) {
      const heightPercent = maxCount > 0 ? (jcrZeroCount / maxCount) * 100 : 0;
      barsHTML += `
        <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 0 0 20px; margin: 0 4px; height: 100%;">
          <div style="font-size: 0.8em; color: #666; margin-bottom: 4px;" title="${jcrZeroCount} publicações">${jcrZeroCount > 0 ? jcrZeroCount : ''}</div>
          <div style="width: 100%; background-color: ${this.GRAPH_COLORS.noJcr}; height: ${heightPercent}%; min-height: 1px; border-radius: 2px 2px 0 0;" title="JCR 0: ${jcrZeroCount} publicações"></div>
          <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; text-align: center;">0</div>
        </div>
      `;
    }

    mergedBins.forEach((binObj) => {
      const { count, rangeStart, rangeEnd, isMerged } = binObj;
      const label = `${rangeStart}-${rangeEnd}`;

      const binValues = count === 0 ? [] : jcrValues.filter(val => {
        let binIndex = Math.floor(val / binSize);
        if (binIndex >= numBins) binIndex = numBins - 1;
        const binOriginalStart = binIndex * binSize;
        return binOriginalStart >= rangeStart && binOriginalStart < rangeEnd;
      });

      let subBounds = [rangeStart, rangeEnd];
      if (lowVal > rangeStart && lowVal < rangeEnd) subBounds.push(lowVal);
      if (highVal > rangeStart && highVal < rangeEnd) subBounds.push(highVal);
      subBounds = [...new Set(subBounds)].sort((a, b) => a - b);

      let subBarsHTML = '';

      if (subBounds.length === 2) {
        let colorMid = rangeStart + binSize / 2;
        let color = this.GRAPH_COLORS.lowJcr;
        if (colorMid >= highVal) color = this.GRAPH_COLORS.highJcr;
        else if (colorMid >= lowVal) color = this.GRAPH_COLORS.midJcr;

        const heightPercent = maxCount > 0 ? (count / maxCount) * 100 : 0;
        subBarsHTML = `<div style="flex: 1; background-color: ${color}; height: ${heightPercent}%; min-height: ${count > 0 ? 1 : 0}px; border-radius: 2px 2px 0 0;" title="JCR ${label}: ${count} publicações"></div>`;
      } else {
        for (let j = 0; j < subBounds.length - 1; j++) {
          const subStart = subBounds[j];
          const subEnd = subBounds[j + 1];

          let subCount = 0;
          binValues.forEach(v => {
            if (j === subBounds.length - 2) {
              if (v >= subStart) subCount++;
            } else {
              if (v >= subStart && v < subEnd) subCount++;
            }
          });

          const subHeightPercent = maxCount > 0 ? (subCount / maxCount) * 100 : 0;
          const subMid = subStart + (subEnd - subStart) / 2;
          let color = this.GRAPH_COLORS.lowJcr;
          if (subMid >= highVal) color = this.GRAPH_COLORS.highJcr;
          else if (subMid >= lowVal) color = this.GRAPH_COLORS.midJcr;

          subBarsHTML += `<div style="flex: 1; background-color: ${color}; height: ${subHeightPercent}%; min-height: ${subCount > 0 ? 1 : 0}px; border-radius: 2px 2px 0 0;" title="JCR ${subStart}-${subEnd} (parte do bin ${label}): ${subCount} publicações"></div>`;
        }
      }

      barsHTML += `
        <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 2px; height: 100%;">
          <div style="font-size: 0.8em; color: #666; margin-bottom: 4px;" title="${count} publicações no total para ${label}">${count > 0 ? count : ''}</div>
          <div style="display: flex; flex-direction: row; align-items: flex-end; width: 100%; height: 100%;">
            ${subBarsHTML}
          </div>
          <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; text-align: center;">${label}</div>
        </div>
      `;
    });

    return `
      <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
        <div style="font-weight: bold; margin-bottom: 25px; color: ${this.COLORS.footerText};">Distribuição de JCR</div>
        <div style="display: flex; align-items: flex-end; flex-grow: 1; min-height: 150px; padding-bottom: 10px; border-bottom: 1px solid ${this.COLORS.border};">
          ${barsHTML}
        </div>
      </div>
    `;
  },

  generatePapersPerYearGraphHTML: function(publications, highVal = 7.0, lowVal = 1.5) {
    highVal = parseFloat(highVal);
    lowVal = parseFloat(lowVal);
    const papersByYear = {};
    let minYear = Infinity;
    let maxYear = new Date().getFullYear();

    publications.forEach(pub => {
      if (isNaN(pub.year)) return;
      if (pub.year < minYear) minYear = pub.year;
      if (pub.year > maxYear) maxYear = pub.year;

      if (!papersByYear[pub.year]) {
        papersByYear[pub.year] = { high: 0, mid: 0, low: 0, none: 0, total: 0 };
      }

      let category = 'none';
      const impactFactorStr = this.valorJcr(pub);
      
      category = this.faixaDeJcr(impactFactorStr, highVal, lowVal);
      papersByYear[pub.year][category]++;
      papersByYear[pub.year].total++;
    });

    if (minYear === Infinity) {
      return `
        <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
          <div style="font-weight: bold; margin-bottom: 8px; color: ${this.COLORS.footerText};">Publicações por Ano</div>
          <div style="display: flex; flex-grow: 1; align-items: center; justify-content: center; color: #666; font-size: 0.9em;">Sem dados de publicações</div>
        </div>
      `;
    }

    const years = [];
    for (let y = minYear; y <= maxYear; y++) {
      years.push(y);
    }

    const maxTotal = Math.max(...Object.values(papersByYear).map(d => d.total));

    const span = maxYear - minYear;
    let labelInterval = 1;
    if (span > 10) labelInterval = 5;
    if (span > 25) labelInterval = 10;

    let barsHTML = '';
    years.forEach(year => {
      const data = papersByYear[year] || { high: 0, mid: 0, low: 0, none: 0, total: 0 };

      const hH = maxTotal > 0 ? (data.high / maxTotal) * 100 : 0;
      const mH = maxTotal > 0 ? (data.mid / maxTotal) * 100 : 0;
      const lH = maxTotal > 0 ? (data.low / maxTotal) * 100 : 0;
      const nH = maxTotal > 0 ? (data.none / maxTotal) * 100 : 0;

      const showLabel = (year === minYear || year === maxYear || year % labelInterval === 0);

      barsHTML += `
        <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 1px; height: 100%; min-width: 4px;">
          <div style="font-size: 0.7em; color: #666; margin-bottom: 2px;">${data.total > 0 ? data.total : ''}</div>
          <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="Ano ${year}: ${data.total} publicações (${data.high} alto, ${data.mid} médio, ${data.low} baixo, ${data.none} sem JCR)">
            <div style="height: ${hH}%; background-color: ${this.GRAPH_COLORS.highJcr}; width: 100%; ${hH > 0 && (mH > 0 || lH > 0 || nH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${mH}%; background-color: ${this.GRAPH_COLORS.midJcr}; width: 100%; ${mH > 0 && (lH > 0 || nH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${lH}%; background-color: ${this.GRAPH_COLORS.lowJcr}; width: 100%; ${lH > 0 && nH > 0 ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${nH}%; background-color: ${this.GRAPH_COLORS.noJcr}; width: 100%;"></div>
            ${data.total === 0 ? '<div style="height: 1px; background-color: transparent; width: 100%;"></div>' : ''}
          </div>
          <div style="font-size: 0.65em; color: #666; margin-top: 4px; white-space: nowrap; height: 12px; line-height: 12px; text-align: center;">${showLabel ? year : ''}</div>
        </div>
      `;
    });

    return `
      <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
        <div style="font-weight: bold; margin-bottom: 25px; color: ${this.COLORS.footerText};">Publicações por Ano</div>
        <div style="display: flex; align-items: flex-end; flex-grow: 1; min-height: 150px; padding-bottom: 10px; border-bottom: 1px solid ${this.COLORS.border};">
          ${barsHTML}
        </div>
      </div>
    `;
  },

  generateAuthorRankHistogramHTML: function(publications, highVal = 7.0, lowVal = 1.5, showLast = true, showGc = true, autoriaOk = false) {
    if (!this.posicaoConfiavel(autoriaOk)) {
      return `
        <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
          <div style="font-weight: bold; margin-bottom: 8px; color: ${this.COLORS.footerText};">Distribuição por Rank de Autoria</div>
          <div style="display: flex; flex-grow: 1; align-items: center; justify-content: center; color: #666; font-size: 0.9em;">${this.TEXTO_SO_NO_ANTIGO}</div>
        </div>
      `;
    }
    highVal = parseFloat(highVal);
    lowVal = parseFloat(lowVal);

    const rankData = {};
    const lastData = { high: 0, mid: 0, low: 0, none: 0, total: 0 };
    const gcData = { high: 0, mid: 0, low: 0, none: 0, total: 0 };
    const semPosData = { high: 0, mid: 0, low: 0, none: 0, total: 0 };
    let maxRankFound = 1;

    // A barra GC so sai quando as grandes colaboracoes estao ligadas -- senao o grafico
    // mostraria um recorte que as tabelas nao mostram. Fora dela, o artigo de 21+ autores
    // nao some do grafico: entra na sua propria posicao, como qualquer outro.
    const gcSeparado = showGc !== false && this.GRANDES_COLABORACOES_ATIVAS && autoriaOk === true;

    publications.forEach(pub => {
      let category = 'none';
      const impactFactorStr = this.valorJcr(pub);
      
      category = this.faixaDeJcr(impactFactorStr, highVal, lowVal);

      if (gcSeparado && pub.hasEtAl) {
        gcData[category]++;
        gcData.total++;
      } else {
        let rank = pub.authorRank;
        if (rank === undefined || rank === null || rank < 1) {
          // Posicao desconhecida: o nome do pesquisador nao foi achado na lista de
          // autores (ou a lista veio cortada, no Lattes novo). So conta no 1o quem o
          // leitor marcou como primeiro autor; os demais vao para a barra "?" -- contados
          // no 1o, como era, inflavam a barra (37 no grafico contra 13 na tabela, num CV
          // real) e contradiziam a coluna "1o Autor" ao lado.
          if (pub.isFirstAuthor === true) {
            rank = 1;
          } else {
            semPosData[category]++;
            semPosData.total++;
            return;
          }
        }
        if (rank > maxRankFound) maxRankFound = rank;

        if (!rankData[rank]) {
          rankData[rank] = { high: 0, mid: 0, low: 0, none: 0, total: 0 };
        }
        rankData[rank][category]++;
        rankData[rank].total++;

        let isLast = pub.isLastAuthor;
        if (isLast === undefined) {
          isLast = pub.authorCount > 1 && rank === pub.authorCount;
        }
        if (isLast) {
          lastData[category]++;
          lastData.total++;
        }
      }
    });

    if (publications.length === 0) {
      return `
        <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
          <div style="font-weight: bold; margin-bottom: 8px; color: ${this.COLORS.footerText};">Distribuição por Rank de Autoria</div>
          <div style="display: flex; flex-grow: 1; align-items: center; justify-content: center; color: #666; font-size: 0.9em;">Sem dados de publicações</div>
        </div>
      `;
    }

    const rankColumns = [];
    const limitRank = Math.max(5, Math.min(maxRankFound, 15));
    for (let r = 1; r <= limitRank; r++) {
      rankColumns.push({
        key: `rank_${r}`,
        label: `${r}º`,
        title: `${r}º Autor`,
        isSpecial: false,
        data: rankData[r] || { high: 0, mid: 0, low: 0, none: 0, total: 0 }
      });
    }

    const histogramMax = Math.max(0, ...rankColumns.map(c => c.data.total));
    const scaleMax = histogramMax > 0 ? histogramMax : Math.max(1, lastData.total, gcData.total, semPosData.total);

    const columns = [...rankColumns];

    if (showLast !== false && this.ULTIMO_AUTOR_ATIVO) {
      columns.push({
        key: 'last',
        label: 'Ult',
        title: 'Último Autor',
        isSpecial: true,
        data: lastData
      });
    }

    if (gcSeparado) {
      columns.push({
        key: 'gc',
        label: 'GC',
        title: 'Grandes Colaborações (et al.)',
        isSpecial: true,
        data: gcData
      });
    }

    // So aparece quando ha algum: na maioria dos CVs a barra ficaria vazia.
    if (semPosData.total > 0) {
      columns.push({
        key: 'semPos',
        label: '?',
        title: 'Posição não identificada (o nome do pesquisador não foi encontrado na lista de autores)',
        isSpecial: true,
        data: semPosData
      });
    }

    // primeira coluna que nao pertence ao eixo de rank (Ult, ou GC se Ult sair)
    const primeiraForaDoEixo = columns.findIndex(c => c.isSpecial);

    let barsHTML = '';
    columns.forEach((col, idx) => {
      if (idx === primeiraForaDoEixo) barsHTML += this.SEPARADOR_FORA_DO_EIXO;
      const data = col.data;
      let hH = 0, mH = 0, lH = 0, nH = 0;

      if (col.isSpecial && data.total > scaleMax) {
        const colTotal = data.total > 0 ? data.total : 1;
        hH = (data.high / colTotal) * 100;
        mH = (data.mid / colTotal) * 100;
        lH = (data.low / colTotal) * 100;
        nH = (data.none / colTotal) * 100;
      } else {
        hH = scaleMax > 0 ? (data.high / scaleMax) * 100 : 0;
        mH = scaleMax > 0 ? (data.mid / scaleMax) * 100 : 0;
        lH = scaleMax > 0 ? (data.low / scaleMax) * 100 : 0;
        nH = scaleMax > 0 ? (data.none / scaleMax) * 100 : 0;
      }

      const isCapped = col.isSpecial && data.total > scaleMax;

      barsHTML += `
        <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 2px; height: 100%; min-width: 15px;">
          <div style="font-size: 0.75em; color: ${isCapped ? '#d32f2f' : '#666'}; font-weight: ${isCapped ? 'bold' : 'normal'}; margin-bottom: 2px;" title="${data.total} publicações">${data.total > 0 ? data.total : ''}</div>
          <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="${col.title}: ${data.total} publicações (${data.high} alto, ${data.mid} médio, ${data.low} baixo, ${data.none} sem JCR)">
            <div style="height: ${hH}%; background-color: ${this.GRAPH_COLORS.highJcr}; width: 100%; ${hH > 0 && (mH > 0 || lH > 0 || nH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${mH}%; background-color: ${this.GRAPH_COLORS.midJcr}; width: 100%; ${mH > 0 && (lH > 0 || nH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${lH}%; background-color: ${this.GRAPH_COLORS.lowJcr}; width: 100%; ${lH > 0 && nH > 0 ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${nH}%; background-color: ${this.GRAPH_COLORS.noJcr}; width: 100%;"></div>
            ${data.total === 0 ? '<div style="height: 1px; background-color: transparent; width: 100%;"></div>' : ''}
          </div>
          <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; height: 14px; line-height: 14px; text-align: center;">${col.label}</div>
        </div>
      `;
    });

    return `
      <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
        <div style="font-weight: bold; margin-bottom: 25px; color: ${this.COLORS.footerText};">Distribuição por Rank de Autoria</div>
        <div style="display: flex; align-items: flex-end; flex-grow: 1; min-height: 150px; padding-bottom: 10px; border-bottom: 1px solid ${this.COLORS.border};">
          ${barsHTML}
        </div>
      </div>
    `;
  },

  // Classificacao de uma orientacao. Eram tres closures dentro do grafico de
  // orientacoes por ano; sao regras de dominio, entao viram metodos com teste.
  //
  // A ordem importa: "pos-doutorado" CONTEM "doutorado", por isso o primeiro teste
  // exclui explicitamente as quatro grafias de pos (com e sem hifen, com e sem
  // acento). Inverter os dois faria toda supervisao de pos-doutorado virar
  // doutorado, inflando a contagem que mais pesa na avaliacao.
  //
  // O teste de IC aceita a sigla solta ('ic'), o que e frouxo — qualquer categoria
  // com essas duas letras casaria. Nas oito categorias que o Lattes usa de fato
  // (conferidas nos curriculos de test_pages) nenhuma outra contem "ic", entao a
  // regra fica como esta; apertar isso e mudanca de comportamento, nao arrumacao.
  tipoDeOrientacao: function (item) {
    const cat = (item.category || '').toLowerCase();
    const ref = (item.reference || '').toLowerCase();

    if (cat.includes('doutorado') && !cat.includes('pos-doutorado') && !cat.includes('pós-doutorado') && !cat.includes('pos doutorado') && !cat.includes('pós doutorado')) {
      return 'doutorado';
    }
    if (cat.includes('pos-doutorado') || cat.includes('pós-doutorado') || cat.includes('pos doutorado') || cat.includes('pós doutorado') || ref.includes('pós-doutorado') || ref.includes('pos-doutorado')) {
      return 'posdoc';
    }
    if (cat.includes('mestrado')) {
      return 'mestrado';
    }
    if (cat.includes('iniciação científica') || cat.includes('iniciacao cientifica') || cat.includes('ic') || ref.includes('iniciação científica') || ref.includes('iniciacao cientifica')) {
      return 'ic';
    }
    return 'outras';
  },


  ehCoorientacao: function (item) {
    const cat = (item.category || '');
    const ref = (item.reference || '');
    return cat.includes('Coorientador') || cat.includes('Co-orientador') || ref.includes('Coorientador') || ref.includes('Co-orientador');
  },


  subtipoDeOutras: function (item) {
    const cat = (item.category || '').toLowerCase();
    const ref = (item.reference || '').toLowerCase();

    if (cat.includes('trabalho de conclusão') || cat.includes('graduação') || cat.includes('tcc') || ref.includes('graduação')) {
      return 'TCC / Graduação';
    }
    if (cat.includes('especialização') || cat.includes('especializacao') || cat.includes('aperfeiçoamento')) {
      return 'Especialização / Aperfeiçoamento';
    }
    if (cat.includes('outra natureza') || ref.includes('outra natureza')) {
      return 'Outra natureza';
    }
    let cleanCat = item.category ? item.category.replace(/\s*\(Coorientador\)/gi, '').trim() : 'Outras';
    return cleanCat || 'Outras';
  },


  // ------------------------------------------------------------------
  // Lista de orientacoes, para copiar para outros documentos
  // ------------------------------------------------------------------
  // O CV Lattes nao separa aluno, titulo e instituicao em campos: a captura devolve
  // a linha inteira em `reference`. As funcoes abaixo quebram essa linha nos campos
  // que a lista mostra. E processamento puro sobre texto que JA esta no registro, de
  // modo que CVs importados antes desta versao entram na lista sem reimportacao.
  //
  // Os quatro formatos que aparecem de fato (conferidos nos CVs de test_pages):
  //   Aluno. Titulo. 2023. Dissertacao (Mestrado em Fisica) - UFC, CAPES. Orientador: X.
  //   Aluno. Titulo. Inicio: 2025. Tese (Doutorado em Fisica) - UFC, CNPq. (Orientador).
  //   Aluno. Titulo. Inicio: 2026 - UFJF, FAPEMIG. (Orientador).   <- ano seguido de " - "
  //   Aluno. Inicio: 2024. UFC, FINEP.                             <- pos-doc, SEM titulo

  // Onde comeca a parte do ano. "Inicio:" manda, porque e inequivoco; sem ele vale o
  // ULTIMO ano da linha, o mesmo criterio da captura (lattes_parser._ultimoAno), para
  // que o ano da lista nunca discorde do ano das contagens.
  _ancoraDoAno: function (limpo) {
    const inicio = String(limpo || '').match(/(?:In[íi]cio)\s*:\s*((?:19|20)\d{2})/);
    if (inicio) return { indice: inicio.index, ano: parseInt(inicio[1], 10) };

    const re = /\b((?:19|20)\d{2})\b/g;
    let m, ultimo = null;
    while ((m = re.exec(String(limpo || ''))) !== null) ultimo = m;
    if (!ultimo) return { indice: -1, ano: NaN };
    return { indice: ultimo.index, ano: parseInt(ultimo[1], 10) };
  },

  // Separa "Aluno. Titulo" em dois. O ponto que fecha o nome nao serve de corte
  // sozinho: nomes trazem iniciais abreviadas ("Claudio de Oliveira A. Castro"), e
  // cortar no primeiro ponto devolveria "Claudio de Oliveira A" como aluno. So se
  // continua alem de um ponto quando o trecho termina em UMA letra — isto e, quando
  // aquele ponto e de abreviatura.
  _alunoETitulo: function (prefixo) {
    const texto = String(prefixo || '').trim().replace(/[.\s]+$/, '');
    if (!texto) return { aluno: '', titulo: '' };

    const partes = texto.split(/\.\s+/);
    let aluno = partes[0];
    let i = 1;
    while (i < partes.length && /(?:^|\s)[A-Za-zÀ-ÿ]$/.test(aluno)) {
      aluno += '. ' + partes[i];
      i++;
    }
    return { aluno: aluno.trim(), titulo: partes.slice(i).join('. ').trim() };
  },

  // Instituicao a partir do trecho que vem depois do ano. So e usada quando a captura
  // nao trouxe o campo — acontece na Iniciacao cientifica escrita "Inicio: 2026 - UFJF",
  // em que o ano nao e seguido de ponto e a regra da captura nao casa.
  // Depois do ano o texto tem sempre a mesma forma:
  //
  //     <ano>[. <natureza>[ (<area>)] ] - <INSTITUICAO>, <financiadora>. <orientador>.
  //
  // A instituicao e, portanto, o trecho ate a PRIMEIRA virgula, e dentro dele o que
  // vem depois do ultimo travessao com espacos. Parar na virgula e o que importa: a
  // financiadora vem depois dela e tambem traz travessao no nome ("...Cientifico e
  // Tecnologico - MA"), que sem esse corte roubaria a vaga da instituicao. A natureza
  // as vezes nao tem area entre parenteses ("Orientacao de outra natureza - UFC"),
  // entao o travessao e o unico separador em que se pode confiar.
  _instituicaoDaOrientacao: function (resto) {
    const texto = String(resto || '');
    const apos = texto.replace(/^[\s\S]*?(?:19|20)\d{2}/, '');
    if (apos === texto) return '';

    const ateVirgula = apos.split(',')[0];
    const partes = ateVirgula.split(/\s-\s/);
    // Sem financiadora nao ha virgula nenhuma, e o trecho segue direto para
    // "Orientador: Fulano." — o ponto final da instituicao e o corte.
    const bruto = partes.length > 1 ? partes[partes.length - 1] : partes[0].replace(/^[.\s-]+/, '');
    return (bruto.split('.')[0] || '').trim();
  },

  // ------------------------------------------------------------------
  // Lista de publicacoes
  // ------------------------------------------------------------------
  // Mesma ideia da lista de orientacoes: agrupar, montar a linha e o texto para copiar
  // ficam aqui; desenhar fica em db_tools. As duas listas devolvem blocos com o MESMO
  // formato ({ titulo, grupos: [{ titulo, itens }], total }), para que um desenhista so
  // sirva as duas e o estilo nao volte a divergir.
  //
  // As publicacoes nao tem segundo nivel, entao cada ano traz um grupo unico e sem nome.

  // A lista de autores de uma referencia costuma vir em CAIXA ALTA ("NONATO, A. ;
  // PASCHOAL, C.W.A."), as vezes misturada com nomes ja escritos direito ("Silva, R.X.").
  // Aqui a caixa e normalizada AUTOR A AUTOR, e nao no bloco inteiro: assim quem ja esta
  // certo fica intacto e so os que gritam sao corrigidos.
  //
  // O corte entre autores e titulo e o MESMO que a captura usa para contar autores
  // (lattes_parser: bruto.indexOf(doCvuri.titulo)). Nao e heuristica nova, e o titulo
  // esta gravado no registro — entao isto vale para os CVs que ja estao no banco, sem
  // reimportar nada.
  //
  // Sem titulo localizado, ou com a referencia comecando por ele — o caso da planilha de
  // producoes do efomento, que nem traz nomes de autores —, nada e tocado. So a parte
  // dos autores muda: nome de periodico em caixa alta fica como esta.
  _normalizarAutoresDaReferencia: function (referencia, titulo) {
    const ref = String(referencia || '');
    const alvo = String(titulo || '').trim();
    if (!alvo) return ref;

    const i = ref.indexOf(alvo);
    if (i <= 0) return ref;

    return ref.slice(0, i).split(';').map(a => this._normalizarAutor(a)).join(';') + ref.slice(i);
  },

  // A referencia como o Lattes a escreve, sem o que o proprio relatorio ja mostra em
  // separado: o numero da lista original, o fator de impacto e as citacoes.
  _referenciaLimpa: function (pub) {
    if (!pub) return '';
    const bruta = pub.reference
      || [pub.paperTitle || pub.title, pub.journalName, pub.year].filter(Boolean).join('. ')
      || 'Referência indisponível';
    const limpa = String(bruta)
      .replace(/^\s*\d+\.\s*/, '')
      .replace(/\s*Fator de Impacto:\s*[\d.]+\s*(?:\(.*?\))?/g, '')
      .replace(/\s*Não classificado\s*(?:\(.*?\))?/g, '')
      .replace(/\s*Citações:\s*\d+(?:\|\d+)?/g, '')
      .trim();
    return this._normalizarAutoresDaReferencia(limpa, pub.paperTitle || pub.title);
  },

  // Periodo dos seletores "Periodo (anos)" do relatorio — todos seguem esta regra.
  // N = N anos completos mais o ano em curso, a definicao usada pelos editais: entram
  // os itens com ano >= anoAtual - N. Zero e o ano corrente sozinho. Nao ha teto: um
  // artigo ja datado do ano que vem entra sem ajuste. "Toda a carreira" e null (ou
  // vazio): sem corte, e e o checkbox ao lado do campo que manda null.
  inicioDoPeriodo: function (anos, anoAtual) {
    if (anos === null || anos === undefined || anos === '') return null;
    const n = parseInt(anos, 10);
    if (isNaN(n)) return null;
    const atual = parseInt(anoAtual, 10) || new Date().getFullYear();
    return atual - Math.max(0, n);
  },

  // O periodo por extenso, para tooltip: "2021 em diante (5 anos completos + o atual)".
  descricaoPeriodo: function (anos, anoAtual) {
    const inicio = this.inicioDoPeriodo(anos, anoAtual);
    if (inicio === null) return 'Toda a carreira';
    const atual = parseInt(anoAtual, 10) || new Date().getFullYear();
    const n = atual - inicio;
    const conta = n === 0 ? 'só o ano atual' : `${n} ${n === 1 ? 'ano completo' : 'anos completos'} + o atual`;
    return `${inicio} em diante (${conta})`;
  },

  // Publicacoes do periodo, por ano decrescente e, dentro do ano, do maior JCR para o
  // menor.
  //
  // `ordem` = 'jcr' ou 'citacoes' troca os blocos por ano por um bloco unico, do maior
  // para o menor (citacoes: o maior entre WoS e Scopus, que contam quase os mesmos
  // artigos — somar dobraria). Empates caem no ano mais recente. Qualquer outro valor
  // e a ordem por ano.
  //
  // `anosCorte` segue inicioDoPeriodo: zero e o ano corrente sozinho, null e a
  // carreira toda.
  publicacoesAgrupadas: function (publicacoes, anosCorte, anoAtual, ordem) {
    const lista = Array.isArray(publicacoes) ? publicacoes : [];
    const anoInicial = this.inicioDoPeriodo(anosCorte, anoAtual);

    const noPeriodo = lista.filter(p => {
      if (!p) return false;
      const y = parseInt(p.year, 10);
      if (isNaN(y)) return false;
      return anoInicial === null || y >= anoInicial;
    });

    noPeriodo.sort((a, b) => {
      const yA = parseInt(a.year, 10) || 0;
      const yB = parseInt(b.year, 10) || 0;
      if (yB !== yA) return yB - yA;
      return (parseFloat(b.jif) || 0) - (parseFloat(a.jif) || 0);
    });

    if (ordem === 'jcr' || ordem === 'citacoes') {
      const jcr = p => parseFloat(p.jif) || 0;
      const cit = p => Math.max(parseInt(p.wosCitations, 10) || 0, parseInt(p.scopusCitations, 10) || 0);
      const [principal, secundario] = ordem === 'jcr' ? [jcr, cit] : [cit, jcr];
      // sort estavel: o desempate final e a ordem por ano que ja saiu acima
      noPeriodo.sort((a, b) => (principal(b) - principal(a)) || (secundario(b) - secundario(a)));
      if (noPeriodo.length === 0) return [];
      return [{
        titulo: ordem === 'jcr' ? 'Por JCR (maior primeiro)' : 'Por citações (mais citadas primeiro)',
        grupos: [{ titulo: '', itens: noPeriodo }],
        total: noPeriodo.length
      }];
    }

    const porAno = new Map();
    noPeriodo.forEach(p => {
      const ano = String(p.year || 'Desconhecido');
      if (!porAno.has(ano)) porAno.set(ano, []);
      porAno.get(ano).push(p);
    });

    // A ordem ja saiu do sort acima; percorrer o Map preserva a ordem de insercao.
    return Array.from(porAno.entries()).map(([ano, itens]) => ({
      titulo: ano,
      grupos: [{ titulo: '', itens: itens }],
      total: itens.length
    }));
  },

  // Uma publicacao em uma linha de texto. `opcoes` espelha as caixas de selecao da tela
  // ({ jcr, doi, citacoes }), para que o que se copia seja o que se ve.
  publicacaoEmLinha: function (pub, opcoes) {
    if (!pub) return '';
    const o = opcoes || {};
    const extras = [];

    const jif = parseFloat(pub.jif) || 0;
    if (o.jcr !== false && jif > 0) extras.push('JCR: ' + jif.toFixed(3));

    if (o.citacoes !== false && ((pub.wosCitations || 0) > 0 || (pub.scopusCitations || 0) > 0)) {
      const partes = [];
      if (pub.wosCitations > 0) partes.push('WoS: ' + pub.wosCitations);
      if (pub.scopusCitations > 0) partes.push('Scopus: ' + pub.scopusCitations);
      extras.push('Citações: ' + partes.join(' / '));
    }

    if (o.doi !== false && pub.doi) extras.push('DOI: ' + pub.doi);

    const ref = this._referenciaLimpa(pub);
    return extras.length > 0 ? ref + ' | ' + extras.join(' | ') : ref;
  },

  // Texto puro para colar num documento. Sem numeracao por padrao, pelo mesmo motivo da
  // lista de orientacoes: numero colado vira texto fixo e qualquer edicao obriga a
  // renumerar tudo a mao. `opcoes.numerar` liga a numeracao continua.
  // `opcoes.reiniciar` recomeca a contagem a cada conjunto (o grupo mais interno), como
  // na tela.
  publicacoesEmTexto: function (blocos, opcoes) {
    const o = opcoes || {};
    const numerar = !!o.numerar;
    const linhas = [];
    let n = 0;
    (Array.isArray(blocos) ? blocos : []).forEach(bloco => {
      if (linhas.length > 0) linhas.push('');
      linhas.push(bloco.titulo);
      bloco.grupos.forEach(grupo => {
        if (o.reiniciar) n = 0;
        if (grupo.titulo) linhas.push('  ' + grupo.titulo);
        grupo.itens.forEach(pub => {
          n++;
          linhas.push('    ' + (numerar ? n + '. ' : '') + this.publicacaoEmLinha(pub, o));
        });
      });
    });
    return linhas.join('\n');
  },


  // Boa parte dos nomes e titulos e digitada no Lattes em CAIXA ALTA. Numa lista para
  // colar num documento isso grita; aqui a caixa e normalizada.
  //
  // So mexe no texto que esta TODO em maiuscula — 85% das letras, com pelo menos
  // quatro. Assim um titulo escrito normalmente nunca e tocado, e ainda pega os que
  // trazem formula quimica no meio ("...PEROVSKITA CsPbBr 3 VIA LARP...").
  _emCaixaAlta: function (texto) {
    const letras = String(texto || '').match(/\p{L}/gu);
    if (!letras || letras.length < 4) return false;
    const maiusculas = String(texto).match(/\p{Lu}/gu);
    return !!maiusculas && (maiusculas.length / letras.length) >= 0.85;
  },

  // Palavras que ficam em minuscula no meio de um nome ou titulo. Boa parte das teses
  // tem titulo em ingles, entao as duas listas convivem aqui.
  _CONECTIVOS: ['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas',
                'a', 'o', 'as', 'os', 'ao', 'aos', 'com', 'para', 'por', 'sob', 'sobre',
                'di', 'del', 'la', 'van', 'von', 'y',
                'the', 'and', 'of', 'in', 'on', 'for', 'with', 'at', 'to', 'from',
                'by', 'an', 'or', 'as', 'into', 'under', 'over'],

  // Caixa de titulo, e nao de frase: "Espectroscopia Raman" continua com o R maiusculo.
  // Em caixa de frase o sobrenome viraria "raman", que para um leitor da area e erro
  // visivel; ja um conectivo em maiuscula so parece estranho, e esses sao rebaixados.
  //
  // Palavra que JA tem minuscula fica como esta — e onde moram as formulas quimicas
  // ("CsPbBr", "Rb2InCl5"). Palavra com digito idem.
  // Uma palavra em caixa de titulo. Palavra que JA tem minuscula, ou que tem digito,
  // passa intacta — e onde moram as formulas quimicas ("CsPbBr", "Rb2InCl5") e os nomes
  // que ja estao escritos direito.
  _palavraNormalizada: function (palavra, ehPrimeira) {
    if (/\p{Ll}/u.test(palavra) || /\d/.test(palavra)) return palavra;

    return palavra.replace(/\p{L}[\p{L}’']*/gu, (bloco, pos) => {
      // Letra solta seguida de ponto e INICIAL, nao palavra: "NONATO, A." tem de virar
      // "Nonato, A." e nao "Nonato, a." — o "a" esta na lista de conectivos.
      if (bloco.length === 1 && palavra.charAt(pos + 1) === '.') return bloco.toUpperCase();

      const minuscula = bloco.toLowerCase();
      if (!(ehPrimeira && pos === 0) && this._CONECTIVOS.indexOf(minuscula) !== -1) return minuscula;
      return minuscula.charAt(0).toUpperCase() + minuscula.slice(1);
    });
  },

  _normalizarCaixa: function (texto) {
    const original = String(texto || '');
    if (!this._emCaixaAlta(original)) return original;

    let primeira = true;
    return original.replace(/[^\s]+/g, (palavra) => {
      const convertida = this._palavraNormalizada(palavra, primeira);
      primeira = false;
      return convertida;
    });
  },

  // Um autor da referencia. O SOBRENOME — o que vem antes da primeira virgula — e
  // normalizado sempre que estiver em caixa alta, palavra a palavra, sem depender de o
  // autor inteiro estar gritando. O Lattes escreve muito "FREITAS, Gabrielle Cavalcante",
  // "PERAZZO, P. K. de" e "de la PRESA, P. M": ali o nome ja esta certo e so o sobrenome
  // grita, de modo que o teste de caixa alta do autor inteiro nunca dispararia.
  //
  // Do outro lado da virgula valem as regras de sempre — so mexe se aquele trecho estiver
  // todo em maiuscula —, para nao reescrever prenome que ja veio certo.
  _normalizarAutor: function (autor) {
    const texto = String(autor || '');
    const i = texto.indexOf(',');
    if (i < 0) return this._normalizarCaixa(texto);

    let primeira = true;
    const sobrenome = texto.slice(0, i).replace(/[^\s]+/g, (palavra) => {
      const convertida = this._palavraNormalizada(palavra, primeira);
      primeira = false;
      return convertida;
    });
    return sobrenome + this._normalizarCaixa(texto.slice(i));
  },

  // Quem orientou. O nome sai do dono do CV de onde a linha veio — quem monta a lista
  // marca isso em `_orientador`, e so ele serve para as orientacoes em andamento, cujo
  // texto diz apenas "(Orientador)." sem nome. Quando falta, sobra o fim da propria
  // linha, que nas concluidas traz "Orientador: Fulano." ou "Coorientador: Fulano.".
  _orientadorDoItem: function (item) {
    if (!item) return [];
    const coorientador = this.ehCoorientacao(item);
    const marcado = item && item._orientador ? String(item._orientador).trim() : '';
    if (marcado) return [{ nome: this._normalizarCaixa(marcado), coorientador: coorientador }];

    const noTexto = String((item && item.reference) || '').match(/\bCo-?orientador(?:a)?:\s*([^.]+)/i)
                 || String((item && item.reference) || '').match(/\bOrientador(?:a)?:\s*([^.]+)/i);
    if (!noTexto) return [];
    return [{ nome: this._normalizarCaixa(noTexto[1].trim()), coorientador: coorientador }];
  },

  // Junta orientadores sem repetir a mesma pessoa. Quem aparece como orientador tem
  // precedencia sobre a mesma pessoa marcada como coorientador.
  _juntarOrientadores: function (atuais, novos) {
    (novos || []).forEach(novo => {
      if (!novo || !novo.nome) return;
      const chave = novo.nome.toLowerCase();
      const existente = atuais.find(x => x.nome.toLowerCase() === chave);
      if (!existente) { atuais.push(novo); return; }
      if (existente.coorientador && !novo.coorientador) existente.coorientador = false;
    });
    return atuais;
  },

  // "Orientador: A" / "Coorientador: B", na forma que vai no fim da linha.
  textoDeOrientadores: function (orientadores) {
    const lista = Array.isArray(orientadores) ? orientadores : [];
    const orient = lista.filter(x => x && !x.coorientador).map(x => x.nome);
    const coor = lista.filter(x => x && x.coorientador).map(x => x.nome);
    const partes = [];
    if (orient.length > 0) partes.push((orient.length > 1 ? 'Orientadores: ' : 'Orientador: ') + orient.join(', '));
    if (coor.length > 0) partes.push((coor.length > 1 ? 'Coorientadores: ' : 'Coorientador: ') + coor.join(', '));
    return partes.join('; ');
  },

  // Os campos de uma orientacao, na ordem em que a lista os mostra.
  //
  // Campo que a captura ja tenha separado vence a leitura do texto. A planilha de
  // producoes do efomento vem em colunas e traz student/title/institution prontos;
  // so o CV Lattes obriga a quebrar a linha.
  camposDaOrientacao: function (item) {
    const limpo = String((item && item.reference) || '').replace(/\s+/g, ' ').trim();
    const ancora = this._ancoraDoAno(limpo);
    const prefixo = ancora.indice >= 0 ? limpo.slice(0, ancora.indice) : limpo;
    const resto = ancora.indice >= 0 ? limpo.slice(ancora.indice) : '';

    const nome = this._alunoETitulo(prefixo);
    if (item && item.student) nome.aluno = String(item.student).trim();
    if (item && item.title) nome.titulo = String(item.title).trim();
    else if (item && item.student) nome.titulo = '';

    let ano = parseInt(item && item.year, 10);
    if (isNaN(ano)) ano = ancora.ano;

    const capturada = (item && item.institution) ? String(item.institution).trim() : '';
    const instituicao = capturada || this._instituicaoDaOrientacao(resto);

    // "(Coorientador)" sai da categoria: quem coorientou agora aparece por nome no fim
    // da linha, e manter a marca aqui partiria o mesmo trabalho em duas categorias.
    const categoria = String((item && item.category) || '')
      .replace(/\s*\(Co-?orientador(?:a)?\)/gi, '').trim() || 'Outras';
    const emAndamento = !!(item && item.status === 'Em andamento');

    return {
      aluno: this._normalizarCaixa(nome.aluno),
      titulo: this._normalizarCaixa(nome.titulo),
      instituicao: instituicao,
      ano: ano,
      tipo: categoria,
      emAndamento: emAndamento,
      orientadores: this._orientadorDoItem(item)
    };
  },

  // Ordem das categorias: da mais graduada para a menos.
  _ordemDeOrientacao: function (item) {
    const ordem = { posdoc: 0, doutorado: 1, mestrado: 2, outras: 3, ic: 4 };
    const t = this.tipoDeOrientacao(item);
    return ordem[t] !== undefined ? ordem[t] : 5;
  },

  // Titulo da secao das orientacoes que ainda nao terminaram. Elas NAO entram pelo ano
  // de inicio: uma tese que comecou em 2023 e continua em curso nao e producao de 2023,
  // e listada entre as de 2023 daria a entender que foi concluida ali. Vao todas para
  // uma secao propria, antes do primeiro ano.
  EM_ANDAMENTO: 'Em andamento',

  // Agrupa as orientacoes em dois niveis, para uma lista numerada.
  //
  //   ordem 'ano'       -> nivel 1 = Em andamento / ano (decrescente), nivel 2 = categoria
  //   ordem 'categoria' -> nivel 1 = categoria, nivel 2 = Em andamento / ano
  //
  // `anosCorte` segue a mesma regra da lista de publicacoes: conta para tras a partir do
  // ano atual, e zero e o ano corrente sozinho, nao "tudo". O corte so vale para as
  // CONCLUIDAS; as em andamento aparecem sempre, porque sao o que esta acontecendo agora
  // — filtra-las pelo ano de inicio esconderia justamente os doutorados longos.
  //
  // Num relatorio de equipe o mesmo aluno aparece no CV do orientador e no do
  // coorientador. Mesmo aluno, mesmo ano e mesmo titulo e o mesmo trabalho, entao
  // entra uma vez so; sem titulo (o caso do pos-doutorado) o desempate e a categoria.
  orientacoesAgrupadas: function (itens, anosCorte, anoAtual, ordem) {
    const lista = Array.isArray(itens)
      ? itens
      : (itens && Array.isArray(itens.raw) ? itens.raw : []);

    const porCategoria = String(ordem || 'ano').toLowerCase() === 'categoria';
    const anoInicial = this.inicioDoPeriodo(anosCorte, anoAtual);

    const vistos = new Map();
    const pares = [];

    lista.forEach(item => {
      if (!item) return;
      const campos = this.camposDaOrientacao(item);
      if (!campos.emAndamento) {
        if (!campos.ano || isNaN(campos.ano)) return;
        if (anoInicial !== null && campos.ano < anoInicial) return;
      }

      const assinatura = [
        campos.emAndamento ? 'curso' : 'fim',
        campos.aluno.toLowerCase(),
        campos.ano,
        campos.titulo ? campos.titulo.toLowerCase() : campos.tipo.toLowerCase()
      ].join('|');

      // Repetido nao e descartado: e a MESMA orientacao vista do CV de outra pessoa da
      // equipe, e e dali que sai o coorientador. O registro fica um so e ganha mais um
      // nome no fim da linha.
      const jaVisto = vistos.get(assinatura);
      if (jaVisto) {
        this._juntarOrientadores(jaVisto.campos.orientadores, campos.orientadores);
        return;
      }

      const par = { campos: campos, item: item };
      vistos.set(assinatura, par);
      pares.push(par);
    });

    // Chave "temporal": a secao Em andamento vem antes de qualquer ano.
    const chaveTempo = (p) => p.campos.emAndamento ? this.EM_ANDAMENTO : String(p.campos.ano);
    const ordemTempo = (a, b) => {
      if (a === this.EM_ANDAMENTO) return b === this.EM_ANDAMENTO ? 0 : -1;
      if (b === this.EM_ANDAMENTO) return 1;
      return parseInt(b, 10) - parseInt(a, 10);
    };

    const chaveCategoria = (p) => p.campos.tipo;
    const ordemCategoria = (a, b, pa, pb) =>
      (this._ordemDeOrientacao(pa.item) - this._ordemDeOrientacao(pb.item)) || a.localeCompare(b, 'pt-BR');

    const chave1 = porCategoria ? chaveCategoria : chaveTempo;
    const chave2 = porCategoria ? chaveTempo : chaveCategoria;

    const agrupar = (lista_, chave) => {
      const m = new Map();
      lista_.forEach(p => {
        const k = chave(p);
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(p);
      });
      return m;
    };

    const ordenarChaves = (mapa, porCat) => {
      const chaves = Array.from(mapa.keys());
      if (!porCat) return chaves.sort(ordemTempo);
      return chaves.sort((a, b) => ordemCategoria(a, b, mapa.get(a)[0], mapa.get(b)[0]));
    };

    const nivel1 = agrupar(pares, chave1);
    return ordenarChaves(nivel1, porCategoria).map(titulo1 => {
      const nivel2 = agrupar(nivel1.get(titulo1), chave2);
      const grupos = ordenarChaves(nivel2, !porCategoria).map(titulo2 => ({
        titulo: titulo2,
        itens: nivel2.get(titulo2)
          .map(p => p.campos)
          .sort((x, y) => x.aluno.localeCompare(y.aluno, 'pt-BR'))
      }));
      return { titulo: titulo1, grupos: grupos, total: nivel1.get(titulo1).length };
    });
  },

  // Uma orientacao em uma linha, na ordem de campos que o relatorio pede:
  // aluno, titulo, instituicao, ano, tipo. Campo vazio some, em vez de deixar
  // ". ." no meio da frase.
  //
  // Para quem esta em andamento o ano e o de INICIO, e a linha diz isso: sem a
  // palavra, "2023" no fim seria lido como ano de conclusao.
  orientacaoEmLinha: function (o) {
    if (!o) return '';
    const ano = (o.ano && !isNaN(o.ano)) ? (o.emAndamento ? 'início ' + o.ano : String(o.ano)) : '';
    return [o.aluno, o.titulo, o.instituicao, ano, o.tipo, this.textoDeOrientadores(o.orientadores)]
      .filter(Boolean).join('. ');
  },

  // A mesma lista em texto puro, com os titulos das secoes — o que o botao Copiar poe
  // na area de transferencia. E o formato de colar num documento; nao e tabela, de
  // proposito.
  //
  // SEM numeracao por padrao. O numero que a tela mostra e so para leitura: colado num
  // documento ele vira texto fixo, e qualquer linha inserida ou removida depois obriga
  // a renumerar tudo a mao. A numeracao do editor de texto faz isso sozinha.
  //
  // `opcoes.numerar` liga a numeracao continua, para quando quisermos oferecer as duas
  // formas de copiar; hoje nenhum caminho passa essa opcao.
  orientacoesEmTexto: function (blocos, opcoes) {
    const numerar = !!(opcoes && opcoes.numerar);
    const reiniciar = !!(opcoes && opcoes.reiniciar);
    const linhas = [];
    let n = 0;
    (Array.isArray(blocos) ? blocos : []).forEach(bloco => {
      if (linhas.length > 0) linhas.push('');
      linhas.push(bloco.titulo);
      bloco.grupos.forEach(grupo => {
        if (reiniciar) n = 0;
        linhas.push('  ' + grupo.titulo);
        grupo.itens.forEach(o => {
          n++;
          linhas.push('    ' + (numerar ? n + '. ' : '') + this.orientacaoEmLinha(o));
        });
      });
    });
    return linhas.join('\n');
  },

  generateSupervisionsPerYearGraphHTML: function(supervisionsInput) {
    let rawItems = [];
    if (Array.isArray(supervisionsInput)) {
      rawItems = supervisionsInput;
    } else if (supervisionsInput && Array.isArray(supervisionsInput.raw)) {
      rawItems = supervisionsInput.raw;
    }

    const itemsByYear = {};
    const inProgressData = {
      doutorado: { total: 0, coor: 0 },
      posdoc: { total: 0, coor: 0 },
      mestrado: { total: 0, coor: 0 },
      total: 0
    };
    const icData = { total: 0, coor: 0 };
    const outrasData = { total: 0, coor: 0, subTypes: {} };
    let minYear = Infinity;
    let maxYear = new Date().getFullYear();


    rawItems.forEach(item => {
      const type = this.tipoDeOrientacao(item);
      if (!type) return;

      const isCo = this.ehCoorientacao(item);
      const isEmAndamento = item.status === 'Em andamento' || (item.status !== 'Concluída' && isNaN(item.year));

      if (type === 'ic') {
        icData.total++;
        if (isCo) icData.coor++;
      } else if (type === 'outras') {
        outrasData.total++;
        if (isCo) outrasData.coor++;
        const sub = this.subtipoDeOutras(item);
        outrasData.subTypes[sub] = (outrasData.subTypes[sub] || 0) + 1;
      } else if (isEmAndamento) {
        inProgressData[type].total++;
        if (isCo) inProgressData[type].coor++;
        inProgressData.total++;
      } else {
        let year = item.year;
        if (isNaN(year) && item.reference) {
          const matches = item.reference.match(/\b(?:19|20)\d{2}\b/g);
          if (matches && matches.length > 0) {
            year = parseInt(matches[matches.length - 1]);
          }
        }

        if (isNaN(year) || year < 1900 || year > maxYear + 1) return;

        if (year < minYear) minYear = year;
        if (year > maxYear) maxYear = year;

        if (!itemsByYear[year]) {
          itemsByYear[year] = {
            doutorado: { total: 0, coor: 0 },
            posdoc: { total: 0, coor: 0 },
            mestrado: { total: 0, coor: 0 },
            total: 0
          };
        }

        itemsByYear[year][type].total++;
        if (isCo) itemsByYear[year][type].coor++;
        itemsByYear[year].total++;
      }
    });

    if (minYear === Infinity && inProgressData.total === 0 && icData.total === 0 && outrasData.total === 0) {
      return `
        <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
          <div style="font-weight: bold; margin-bottom: 8px; color: ${this.COLORS.footerText};">Orientações por Ano</div>
          <div style="display: flex; flex-grow: 1; align-items: center; justify-content: center; color: #666; font-size: 0.9em;">Sem dados de orientações</div>
        </div>
      `;
    }

    const years = [];
    if (minYear !== Infinity) {
      for (let y = minYear; y <= maxYear; y++) {
        years.push(y);
      }
    }

    const histogramMax = Math.max(0, ...years.map(y => itemsByYear[y] ? itemsByYear[y].total : 0));
    const scaleMax = histogramMax > 0 ? histogramMax : Math.max(1, inProgressData.total, icData.total, outrasData.total);

    const span = maxYear - minYear;
    let labelInterval = 1;
    if (span > 10) labelInterval = 5;
    if (span > 25) labelInterval = 10;

    let barsHTML = '';
    years.forEach(year => {
      const data = itemsByYear[year] || {
        doutorado: { total: 0, coor: 0 },
        posdoc: { total: 0, coor: 0 },
        mestrado: { total: 0, coor: 0 },
        total: 0
      };

      const dH = scaleMax > 0 ? (data.doutorado.total / scaleMax) * 100 : 0;
      const pH = scaleMax > 0 ? (data.posdoc.total / scaleMax) * 100 : 0;
      const mH = scaleMax > 0 ? (data.mestrado.total / scaleMax) * 100 : 0;

      const showLabel = (year === minYear || year === maxYear || year % labelInterval === 0);

      const tooltipParts = [];
      if (data.posdoc.total > 0) {
        tooltipParts.push(`${data.posdoc.total} Pós-doutorado${data.posdoc.coor > 0 ? ' (' + data.posdoc.coor + ' Coor.)' : ''}`);
      }
      if (data.doutorado.total > 0) {
        tooltipParts.push(`${data.doutorado.total} Doutorado${data.doutorado.coor > 0 ? ' (' + data.doutorado.coor + ' Coor.)' : ''}`);
      }
      if (data.mestrado.total > 0) {
        tooltipParts.push(`${data.mestrado.total} Mestrado${data.mestrado.coor > 0 ? ' (' + data.mestrado.coor + ' Coor.)' : ''}`);
      }

      const tooltipText = tooltipParts.length > 0
        ? `Ano ${year}: ${data.total} orientações (${tooltipParts.join(', ')})`
        : `Ano ${year}: 0 orientações`;

      barsHTML += `
        <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 1px; height: 100%; min-width: 4px;">
          <div style="font-size: 0.7em; color: #666; margin-bottom: 2px;">${data.total > 0 ? data.total : ''}</div>
          <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="${tooltipText}">
            <div style="height: ${pH}%; background-color: ${this.GRAPH_COLORS.highJcr}; width: 100%; ${pH > 0 && (dH > 0 || mH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${dH}%; background-color: ${this.GRAPH_COLORS.midJcr}; width: 100%; ${dH > 0 && mH > 0 ? 'border-bottom: 1px solid white;' : ''}"></div>
            <div style="height: ${mH}%; background-color: ${this.GRAPH_COLORS.lowJcr}; width: 100%;"></div>
            ${data.total === 0 ? '<div style="height: 1px; background-color: transparent; width: 100%;"></div>' : ''}
          </div>
          <div style="font-size: 0.65em; color: #666; margin-top: 4px; white-space: nowrap; height: 12px; line-height: 12px; text-align: center;">${showLabel ? year : ''}</div>
        </div>
      `;
    });

    // Daqui em diante as colunas nao pertencem ao eixo de anos: separa com a linha.
    barsHTML += this.SEPARADOR_FORA_DO_EIXO;

    // Append Special Column: EA (Orientações em Andamento - Pós-Graduação)
    const inProgCapped = inProgressData.total > scaleMax;
    let ipDH = 0, ipPH = 0, ipMH = 0;

    if (inProgCapped) {
      const ipColTotal = inProgressData.total > 0 ? inProgressData.total : 1;
      ipPH = (inProgressData.posdoc.total / ipColTotal) * 100;
      ipDH = (inProgressData.doutorado.total / ipColTotal) * 100;
      ipMH = (inProgressData.mestrado.total / ipColTotal) * 100;
    } else {
      ipPH = scaleMax > 0 ? (inProgressData.posdoc.total / scaleMax) * 100 : 0;
      ipDH = scaleMax > 0 ? (inProgressData.doutorado.total / scaleMax) * 100 : 0;
      ipMH = scaleMax > 0 ? (inProgressData.mestrado.total / scaleMax) * 100 : 0;
    }

    const ipTooltipParts = [];
    if (inProgressData.posdoc.total > 0) {
      ipTooltipParts.push(`${inProgressData.posdoc.total} Pós-doutorado${inProgressData.posdoc.coor > 0 ? ' (' + inProgressData.posdoc.coor + ' Coor.)' : ''}`);
    }
    if (inProgressData.doutorado.total > 0) {
      ipTooltipParts.push(`${inProgressData.doutorado.total} Doutorado${inProgressData.doutorado.coor > 0 ? ' (' + inProgressData.doutorado.coor + ' Coor.)' : ''}`);
    }
    if (inProgressData.mestrado.total > 0) {
      ipTooltipParts.push(`${inProgressData.mestrado.total} Mestrado${inProgressData.mestrado.coor > 0 ? ' (' + inProgressData.mestrado.coor + ' Coor.)' : ''}`);
    }

    const ipTooltipText = `Orientações em Andamento (EA): ${inProgressData.total}${ipTooltipParts.length > 0 ? ' (' + ipTooltipParts.join(', ') + ')' : ''}`;

    barsHTML += `
      <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 2px; height: 100%; min-width: 15px;">
        <div style="font-size: 0.75em; color: ${inProgCapped ? '#d32f2f' : '#666'}; font-weight: ${inProgCapped ? 'bold' : 'normal'}; margin-bottom: 2px;" title="${ipTooltipText}">${inProgressData.total > 0 ? inProgressData.total : ''}</div>
        <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="${ipTooltipText}">
          <div style="height: ${ipPH}%; background-color: ${this.GRAPH_COLORS.highJcr}; width: 100%; ${ipPH > 0 && (ipDH > 0 || ipMH > 0) ? 'border-bottom: 1px solid white;' : ''}"></div>
          <div style="height: ${ipDH}%; background-color: ${this.GRAPH_COLORS.midJcr}; width: 100%; ${ipDH > 0 && ipMH > 0 ? 'border-bottom: 1px solid white;' : ''}"></div>
          <div style="height: ${ipMH}%; background-color: ${this.GRAPH_COLORS.lowJcr}; width: 100%;"></div>
          ${inProgressData.total === 0 ? '<div style="height: 1px; background-color: transparent; width: 100%;"></div>' : ''}
        </div>
        <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; height: 14px; line-height: 14px; text-align: center;" title="Em Andamento">EA</div>
      </div>
    `;

    // Append Special Column: IC (Iniciação Científica)
    const icCapped = icData.total > scaleMax;
    const icHeightPercent = icCapped ? 100 : (scaleMax > 0 ? (icData.total / scaleMax) * 100 : 0);
    const icTitleText = `Iniciação Científica (IC): ${icData.total} orientações${icData.coor > 0 ? ' (' + icData.coor + ' Coor.)' : ''}`;

    barsHTML += `
      <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 2px; height: 100%; min-width: 15px;">
        <div style="font-size: 0.75em; color: ${icCapped ? '#d32f2f' : '#666'}; font-weight: ${icCapped ? 'bold' : 'normal'}; margin-bottom: 2px;" title="${icTitleText}">${icData.total > 0 ? icData.total : ''}</div>
        <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="${icTitleText}">
          <div style="height: ${icHeightPercent}%; background-color: ${this.GRAPH_COLORS.noJcr}; width: 100%; min-height: ${icData.total > 0 ? 1 : 0}px;"></div>
        </div>
        <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; height: 14px; line-height: 14px; text-align: center;">IC</div>
      </div>
    `;

    // Append Special Column: Outras (Outras orientações)
    const outrasCapped = outrasData.total > scaleMax;
    const outrasHeightPercent = outrasCapped ? 100 : (scaleMax > 0 ? (outrasData.total / scaleMax) * 100 : 0);
    const subBreakdown = Object.entries(outrasData.subTypes).map(([k, v]) => `${v} ${k}`).join(', ');
    let outrasTitleText = `Outras orientações: ${outrasData.total}`;
    if (subBreakdown) outrasTitleText += ` (${subBreakdown})`;
    if (outrasData.coor > 0) outrasTitleText += ` [${outrasData.coor} Coor.]`;

    barsHTML += `
      <div style="display: flex; flex-direction: column; justify-content: flex-end; align-items: center; flex: 1; margin: 0 2px; height: 100%; min-width: 15px;">
        <div style="font-size: 0.75em; color: ${outrasCapped ? '#d32f2f' : '#666'}; font-weight: ${outrasCapped ? 'bold' : 'normal'}; margin-bottom: 2px;" title="${outrasTitleText}">${outrasData.total > 0 ? outrasData.total : ''}</div>
        <div style="width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: flex-end; border-radius: 2px 2px 0 0; overflow: hidden; border: 1px solid rgba(0,0,0,0.05); border-bottom: none;" title="${outrasTitleText}">
          <div style="height: ${outrasHeightPercent}%; background-color: #7F8C8D; width: 100%; min-height: ${outrasData.total > 0 ? 1 : 0}px;"></div>
        </div>
        <div style="font-size: 0.7em; color: #666; margin-top: 4px; white-space: nowrap; height: 14px; line-height: 14px; text-align: center;" title="Outras Orientações">Out.</div>
      </div>
    `;

    return `
      <div style="height: 100%; display: flex; flex-direction: column; padding: 15px; margin-top: 10px; background-color: ${this.COLORS.backgroundSubHeader}; border-top: 1px solid ${this.COLORS.border}; box-sizing: border-box;">
        <div style="font-weight: bold; margin-bottom: 25px; color: ${this.COLORS.footerText};">Orientações por Ano</div>
        <div style="display: flex; align-items: flex-end; flex-grow: 1; min-height: 150px; padding-bottom: 10px; border-bottom: 1px solid ${this.COLORS.border};">
          ${barsHTML}
        </div>
      </div>
    `;
  },

  // Endereço que a extensão abre para ler um perfil do Google Scholar, a partir do link
  // que veio do currículo: sempre scholar.google.com (o único host com permissão), em
  // inglês e com 100 artigos por página, para o "Show more" ser clicado menos vezes.
  // '' quando o link não é de um perfil.
  urlDoScholar: function (link) {
    const m = String(link || '').match(/scholar\.google\.[a-z.]+\/citations\?[^\s"'<>]*\buser=([\w-]+)/i);
    return m ? `https://scholar.google.com/citations?user=${m[1]}&hl=en&pagesize=100` : '';
  },

  // As tabelas do ResearcherID e do Google Scholar têm a MESMA grade de seis colunas,
  // para os números comparáveis ficarem um embaixo do outro: base | H-Index |
  // Publicações | Citações | e, à direita, o que é específico de cada base (no
  // ResearcherID: Core Collection e citações sem autocitações; no Scholar: i10).
  _gradeDeBases: `<colgroup><col style="width: 30%;"><col style="width: 12%;"><col style="width: 14%;"><col style="width: 14%;"><col style="width: 15%;"><col style="width: 15%;"></colgroup>`,

  _tabelaDeBase: function (id, cabecalhos, celulas) {
    const th = (c, i) => `<th style="padding: 8px; text-align: ${i === 0 ? 'left' : 'center'};"${c.dica ? ` title="${this._esc(c.dica)}"` : ''}>${c.html}</th>`;
    const td = (c, i) => `<td style="padding: 8px; text-align: ${i === 0 ? 'left' : 'center'};">${c}</td>`;
    return `
      <div id="${id}" class="rodape-cv" style="margin-top: 10px; color: ${this.COLORS.footerText}; font-size: 1.1em;">
        <table style="width: 100%; table-layout: fixed; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em;">
          ${this._gradeDeBases}
          <thead>
            <tr style="background-color: ${this.COLORS.backgroundHeader}; border-bottom: 1px solid ${this.COLORS.border};">
              ${cabecalhos.map(th).join('')}
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom: 1px solid #ddd;">
              ${celulas.map(td).join('')}
            </tr>
          </tbody>
        </table>
      </div>
    `;
  },

  _dataDaBusca: function (iso, onde) {
    const quando = new Date(iso || '');
    if (isNaN(quando.getTime())) return '';
    return ` <span style="font-weight: normal; font-size: 0.9em;" title="Data em que estes dados foram buscados no ${onde}">(atualizado em ${quando.toLocaleDateString('pt-BR')})</span>`;
  },

  // Tabela do Google Scholar. stats: { hIndex, i10Index, citations, publications,
  // completo }; "completo" false = a lista de publicações não chegou ao fim (o número é
  // um mínimo).
  generateScholarTableHTML: function (stats, scholarLink, atualizadoEm) {
    if (!stats || !scholarLink) return '';
    const safeLink = this._safeUrl(scholarLink);
    const v = (x) => (x !== null && x !== undefined && x !== '' ? this._esc(String(x)) : '-');
    const pubs = v(stats.publications) === '-' ? '-' : (stats.completo === false ? '≥ ' : '') + v(stats.publications);
    // o codigo do usuario no Scholar (o "user=" do endereco), como o ResearcherID mostra o dele
    const usuario = String(scholarLink).match(/[?&]user=([\w-]+)/);
    const codigo = usuario ? this._esc(usuario[1]) : 'perfil';
    return this._tabelaDeBase('scholar-stats-table', [
      { html: 'Google Scholar' + this._dataDaBusca(atualizadoEm || stats.atualizadoEm, 'Google Scholar'), dica: 'Perfil do pesquisador no Google Scholar' },
      { html: 'H-Index', dica: 'Índice h no Google Scholar' },
      { html: 'Publicações', dica: 'Número de publicações listadas no perfil' },
      { html: 'Citações', dica: 'Total de citações no Google Scholar' },
      { html: 'i10', dica: 'Índice i10 no Google Scholar: publicações com 10 citações ou mais' },
      { html: '' }
    ], [
      safeLink ? `<a href="${safeLink}" target="_blank" rel="noopener" title="Abrir o perfil no Google Scholar" style="color: #1565C0; text-decoration: none;">${codigo}</a>` : codigo,
      v(stats.hIndex), pubs, v(stats.citations), v(stats.i10Index), ''
    ]);
  },

  // Endereço do perfil do autor no Scopus a partir do Scopus ID; '' se não for um ID.
  // Sem login a página abre como "Scopus Preview", que mostra os três números.
  urlDoScopus: function (id) {
    const m = String(id || '').match(/^\s*(\d{7,13})\s*$/);
    return m ? `https://www.scopus.com/authid/detail.uri?authorId=${m[1]}` : '';
  },

  // Tabela do perfil no Scopus, na mesma grade das do ResearcherID e do Google Scholar.
  // stats: { hIndex, publications, citations, citingDocuments, atualizadoEm }.
  generateScopusTableHTML: function (stats, scopusId, atualizadoEm) {
    const link = this.urlDoScopus(scopusId);
    if (!stats || !link) return '';
    const v = (x) => (x !== null && x !== undefined && x !== '' ? this._esc(String(x)) : '-');
    const codigo = this._esc(String(scopusId).trim());
    return this._tabelaDeBase('scopus-stats-table', [
      { html: 'Scopus' + this._dataDaBusca(atualizadoEm || stats.atualizadoEm, 'Scopus'), dica: 'Perfil do autor no Scopus (Scopus ID informado no currículo)' },
      { html: 'H-Index', dica: 'Índice h no Scopus' },
      { html: 'Publicações', dica: 'Documentos do autor indexados no Scopus' },
      { html: 'Citações', dica: 'Total de citações no Scopus' },
      { html: 'Citado por', dica: 'Número de documentos que citam o autor no Scopus' },
      { html: '' }
    ], [
      `<a href="${this._safeUrl(link)}" target="_blank" rel="noopener" title="Abrir o perfil no Scopus" style="color: #1565C0; text-decoration: none;">${codigo}</a>`,
      v(stats.hIndex), v(stats.publications), v(stats.citations), v(stats.citingDocuments), ''
    ]);
  },

  // Tabela do ResearcherID / Web of Science. atualizadoEm: quando os dados foram buscados
  // (ISO); na falta dele vale ridStats.atualizadoEm. Registros antigos nao tem a data.
  // "Publicações" e o total indexado na Web of Science; "Core Collection" e a parte
  // dele que esta na colecao principal.
  generateRidTableHTML: function(ridStats, researcherIdLink, isUnlocked, atualizadoEm) {
    if (!ridStats || !researcherIdLink) return '';
    const safeLink = this._safeUrl(researcherIdLink);
    const ridId = this._esc(String(researcherIdLink).split('/').pop());
    const v = (x) => (x !== null && x !== undefined ? this._esc(String(x)) : '-');
    return this._tabelaDeBase('rid-stats-table', [
      { html: 'ResearcherID' + this._dataDaBusca(atualizadoEm || ridStats.atualizadoEm, 'ResearcherID'), dica: 'Perfil do pesquisador no ResearcherID (Web of Science)' },
      { html: 'H-Index', dica: 'Índice h na Web of Science' },
      { html: 'Publicações', dica: 'Publicações indexadas na Web of Science (todas as coleções)' },
      { html: 'Citações', dica: 'Soma de vezes citado na Web of Science' },
      { html: 'Core Collection', dica: 'Publicações na Web of Science Core Collection, a coleção principal da base (subconjunto de "Publicações")' },
      { html: 'Citações (sem auto)', dica: 'Soma de vezes citado, sem as autocitações' }
    ], [
      safeLink ? `<a href="${safeLink}" target="_blank" style="color: #1565C0; text-decoration: none;">${ridId}</a>` : ridId,
      v(ridStats.hIndex), v(ridStats.wosPublications), v(ridStats.sumOfTimesCited), v(ridStats.publications), v(ridStats.sumOfTimesCitedWithoutSelf)
    ]);
  },

  generateCitationTableHTML: function(stats) {
    const { all, recent, last10, custom, declaredCitations } = stats;
    
    const getVal = (periodStats, source, type) => {
      const val = periodStats.citations[source][type];
      return val !== undefined ? val : 0;
    };

    return `
      <div class="rodape-cv" style="margin-top: 10px; color: ${this.COLORS.footerText}; font-size: 1.1em;">
        <table style="width: 100%; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em;">
          <thead>
            <tr style="background-color: ${this.COLORS.backgroundHeader}; border-bottom: 1px solid ${this.COLORS.border};">
              <th colspan="3" style="padding: 8px; text-align: left;">Citações</th>
              <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center;">Web of Science</th>
              <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center;">Scopus</th>
            </tr>
            <tr style="background-color: ${this.COLORS.backgroundSubHeader}; border-bottom: 2px solid ${this.COLORS.border}; font-size: 0.85em;">
              <th style="padding: 4px; text-align: left;">Período</th>
              <th style="padding: 4px; text-align: center; border-left: 1px solid #eee;">Total Artigos</th>
              <th style="padding: 4px; text-align: center;">Com JCR</th>
              <th style="padding: 4px; border-left: 1px solid #ccc; text-align: center;">Σ</th>
              <th style="padding: 4px; text-align: center;">h-index</th>
              <th style="padding: 4px; border-left: 1px solid #ccc; text-align: center;">Σ</th>
              <th style="padding: 4px; text-align: center;">h-index</th>
            </tr>
          </thead>
          <tbody>
            <tr style="border-bottom: 1px solid #ddd;">
              <td style="padding: 8px; text-align: left;">Total (${stats.minYear} - ${stats.maxYear})</td>
              <td style="padding: 8px; text-align: center;">${all.total.count}</td>
              <td style="padding: 8px; text-align: center;">${all.total.countWithJcr}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(all, 'wos', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(all, 'wos', 'hIndex')}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(all, 'scopus', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(all, 'scopus', 'hIndex')}</td>
            </tr>
            <tr style="border-bottom: 1px solid #ddd;">
              <td style="padding: 8px; text-align: left;">Últimos 10 anos</td>
              <td style="padding: 8px; text-align: center;">${last10.total.count}</td>
              <td style="padding: 8px; text-align: center;">${last10.total.countWithJcr}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(last10, 'wos', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(last10, 'wos', 'hIndex')}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(last10, 'scopus', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(last10, 'scopus', 'hIndex')}</td>
            </tr>
            <tr style="border-bottom: 1px solid #ddd;">
              <td style="padding: 8px; text-align: left;">Últimos 5 anos</td>
              <td style="padding: 8px; text-align: center;">${recent.total.count}</td>
              <td style="padding: 8px; text-align: center;">${recent.total.countWithJcr}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(recent, 'wos', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(recent, 'wos', 'hIndex')}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(recent, 'scopus', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(recent, 'scopus', 'hIndex')}</td>
            </tr>
            <tr style="border-bottom: 1px solid #ddd;">
              <td style="padding: 8px; text-align: left;">${stats.customYears} ${stats.customYears == 1 || stats.customYears == 0 ? 'ano' : 'anos'}</td>
              <td style="padding: 8px; text-align: center;">${custom.total.count}</td>
              <td style="padding: 8px; text-align: center;">${custom.total.countWithJcr}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(custom, 'wos', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(custom, 'wos', 'hIndex')}</td>
              <td style="padding: 8px; border-left: 1px solid #eee; text-align: center;">${getVal(custom, 'scopus', 'sum')}</td>
              <td style="padding: 8px; text-align: center;">${getVal(custom, 'scopus', 'hIndex')}</td>
            </tr>
            ${declaredCitations ? `
            <tr style="background-color: ${this.COLORS.backgroundSubHeader}; font-weight: bold;">
              <td style="padding: 8px; text-align: left;">Declarado (Lattes)</td>
              <td style="padding: 8px; text-align: center;">-</td>
              <td style="padding: 8px; text-align: center;">-</td>
              <td style="padding: 8px; border-left: 1px solid #ccc; text-align: center;">${declaredCitations.wosCitations !== '' ? this._esc(declaredCitations.wosCitations) : '-'}</td>
              <td style="padding: 8px; text-align: center;">${declaredCitations.wosHIndex !== '' ? this._esc(declaredCitations.wosHIndex) : '-'}</td>
              <td style="padding: 8px; border-left: 1px solid #ccc; text-align: center;">${declaredCitations.scopusCitations !== '' ? this._esc(declaredCitations.scopusCitations) : '-'}</td>
              <td style="padding: 8px; text-align: center;">${declaredCitations.scopusHIndex !== '' ? this._esc(declaredCitations.scopusHIndex) : '-'}</td>
            </tr>` : ''}
          </tbody>
        </table>
      </div>
    `;
  },

  // Moldura da tabela de orientacoes: a mesma para os dois caminhos de
  // generateSupervisionTableHTML — o formato antigo, que so tem as contagens
  // agregadas, e a arvore por tipo e instituicao. O cabecalho estava escrito duas
  // vezes, e um ajuste de coluna feito num so deixaria as duas tabelas diferentes.
  _tabelaDeOrientacoes: function (linhas, customYears) {
    const plural = (customYears == 1 || customYears == 0) ? 'Ano' : 'Anos';
    return `
      <div class="rodape-cv" style="margin-top: 10px; color: ${this.COLORS.footerText}; font-size: 1.1em;">
        <table style="width: 100%; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em;">
          <thead>
            <tr style="background-color: ${this.COLORS.backgroundHeader}; border-bottom: 1px solid ${this.COLORS.border};">
              <th style="padding: 8px; text-align: left;">Orientações</th>
              <th style="padding: 8px; text-align: center; border-left: 1px solid #ccc;">Em Andamento</th>
              <th style="padding: 8px; text-align: center; border-left: 1px solid #ccc;">Concluídas</th>
              <th style="padding: 8px; text-align: center;">10 Anos</th>
              <th style="padding: 8px; text-align: center;">5 Anos</th>
              <th style="padding: 8px; text-align: center;">${customYears} ${plural}</th>
            </tr>
          </thead>
          <tbody>
            ${linhas}
          </tbody>
        </table>
      </div>
    `;
  },

  generateSupervisionTableHTML: function(stats, customYears) {
    const { supervisions } = stats;
    if (!supervisions || (!supervisions.inCourse && !supervisions.concluded && (!supervisions.raw || supervisions.raw.length === 0))) return '';

    if (!supervisions.raw || supervisions.raw.length === 0) {
        // Fallback for older databases
        const allCategories = new Set([
          ...Object.keys(supervisions.inCourse || {}),
          ...Object.keys(supervisions.concluded || {})
        ]);

        let rows = '';
        allCategories.forEach(cat => {
          const inCourse = supervisions.inCourse[cat] || 0;
          const concludedYears = supervisions.concluded[cat] || [];
          const totalConcluded = concludedYears.length;
          
          const currentYear = new Date().getFullYear();
          const countRecent = concludedYears.filter(y => y >= currentYear - 5).length;
          const countLast10 = concludedYears.filter(y => y >= currentYear - 10).length;
          const countCustom = concludedYears.filter(y => y >= currentYear - customYears).length;

          rows += `
            <tr style="border-bottom: 1px solid #ddd;">
              <td style="padding: 8px; text-align: left;">${this._esc(cat)}</td>
              <td style="padding: 8px; text-align: center; border-left: 1px solid #eee;">${inCourse}</td>
              <td style="padding: 8px; text-align: center; border-left: 1px solid #eee;">${totalConcluded}</td>
              <td style="padding: 8px; text-align: center;">${countLast10}</td>
              <td style="padding: 8px; text-align: center;">${countRecent}</td>
              <td style="padding: 8px; text-align: center;">${countCustom}</td>
            </tr>
          `;
        });

        return this._tabelaDeOrientacoes(rows, customYears);
    }

    const currentYear = new Date().getFullYear();
    const tree = {};

    supervisions.raw.forEach(item => {
        let type = item.category || 'Outros';
        let inst = item.institution || 'Não especificada';
        let area = item.area || 'Não especificada';
        
        // Retroactively extract area and institution for old DB entries
        if (item.reference && (!item.area && !item.institution)) {
            const cleanText = item.reference;
            let searchStr = cleanText;
            const yearMatches = cleanText.match(/\b(?:19|20)\d{2}\b/g);
            if (yearMatches && yearMatches.length > 0) {
                const lastYear = yearMatches[yearMatches.length - 1];
                const lastYearIndex = cleanText.lastIndexOf(lastYear);
                searchStr = cleanText.substring(lastYearIndex + 4);
            }

            const areaInstMatch = searchStr.match(/\(([^)]+)\)\s*-\s*([^,.]+)/);
            if (areaInstMatch) {
                area = areaInstMatch[1].trim();
                inst = areaInstMatch[2].trim();
            } else {
                const natureMatch = cleanText.match(/(?:natureza|natureza\.)\s*-\s*([^,.]+)/);
                if (natureMatch) {
                    inst = natureMatch[1].trim();
                } else {
                    let lastYearMatchStr = null;
                    const regex = /\b(?:19|20)\d{2}\.\s+([^,.]+)/g;
                    let match;
                    while ((match = regex.exec(cleanText)) !== null) {
                        lastYearMatchStr = match[1];
                    }
                    if (lastYearMatchStr) {
                        inst = lastYearMatchStr.trim();
                    }
                }
            }
        }

        const typeKey = type.toLowerCase();
        const instKey = inst.toLowerCase();
        const areaKey = area.toLowerCase();

        if (!tree[typeKey]) tree[typeKey] = { name: type, institutions: {} };
        if (!tree[typeKey].institutions[instKey]) tree[typeKey].institutions[instKey] = { name: inst, areas: {} };
        if (!tree[typeKey].institutions[instKey].areas[areaKey]) {
            tree[typeKey].institutions[instKey].areas[areaKey] = {
                name: area,
                inCourse: 0,
                concluded: 0,
                recent: 0,
                last10: 0,
                custom: 0
            };
        }

        const leaf = tree[typeKey].institutions[instKey].areas[areaKey];

        if (item.status === 'Em andamento') {
            leaf.inCourse++;
        } else {
            leaf.concluded++;
            if (!isNaN(item.year)) {
                if (item.year >= currentYear - 5) leaf.recent++;
                if (item.year >= currentYear - 10) leaf.last10++;
                if (item.year >= currentYear - customYears) leaf.custom++;
            }
        }
    });

    const genId = () => 'jcr_sup_' + Math.random().toString(36).substr(2, 9);
    let rows = '';
    const sortKeys = (obj) => Object.keys(obj).sort((a,b) => obj[a].name.localeCompare(obj[b].name));

    sortKeys(tree).forEach(tKey => {
        const typeNode = tree[tKey];
        const typeId = genId();
        
        let tInCourse = 0, tConcluded = 0, tRecent = 0, tLast10 = 0, tCustom = 0;
        let instRows = '';

        sortKeys(typeNode.institutions).forEach(iKey => {
            const instNode = typeNode.institutions[iKey];
            const instId = genId();
            
            let iInCourse = 0, iConcluded = 0, iRecent = 0, iLast10 = 0, iCustom = 0;
            let areaRows = '';

            const areaKeys = sortKeys(instNode.areas);
            // If there's only one area and it's "Não especificada", don't render the area level
            const showAreas = !(areaKeys.length === 1 && instNode.areas[areaKeys[0]].name === 'Não especificada');

            areaKeys.forEach(aKey => {
                const areaNode = instNode.areas[aKey];
                
                iInCourse += areaNode.inCourse;
                iConcluded += areaNode.concluded;
                iRecent += areaNode.recent;
                iLast10 += areaNode.last10;
                iCustom += areaNode.custom;

                if (showAreas) {
                    areaRows += `
                      <tr class="child-of-${instId} child-of-${typeId}-all" style="border-bottom: 1px solid #eee; display: none; background-color: #fafafa;">
                        <td style="padding: 6px 8px 6px 40px; text-align: left; font-size: 0.9em; color: #555;">└ ${this._esc(areaNode.name)}</td>
                        <td style="padding: 6px 8px; text-align: center; border-left: 1px solid #eee;">${areaNode.inCourse}</td>
                        <td style="padding: 6px 8px; text-align: center; border-left: 1px solid #eee;">${areaNode.concluded}</td>
                        <td style="padding: 6px 8px; text-align: center;">${areaNode.last10}</td>
                        <td style="padding: 6px 8px; text-align: center;">${areaNode.recent}</td>
                        <td style="padding: 6px 8px; text-align: center;">${areaNode.custom}</td>
                      </tr>
                    `;
                }
            });

            tInCourse += iInCourse;
            tConcluded += iConcluded;
            tRecent += iRecent;
            tLast10 += iLast10;
            tCustom += iCustom;

            // Handlers inline (onclick="...") foram substituídos por data-attributes:
            // a CSP de páginas de extensão (MV3) bloqueia atributos de evento inline,
            // o que quebrava a árvore de orientações quando o relatório é aberto em db.html.
            // Os listeners são anexados em db_tools.js (attachSupervisionTreeHandlers).
            const instToggleAttrs = showAreas ? ` data-sup-inst="${instId}"` : '';

            instRows += `
              <tr class="child-of-${typeId}" style="border-bottom: 1px solid #eee; display: none; background-color: #fdfdfd; ${showAreas ? 'cursor: pointer;' : ''}"${instToggleAttrs}>
                <td style="padding: 6px 8px 6px 25px; text-align: left; font-size: 0.95em;">
                  ${showAreas ? '<span class="inst-icon" style="display:inline-block; width: 15px; font-size:0.8em; color:#888;">▶</span>' : '<span style="display:inline-block; width: 15px;"></span>'}
                  ${this._esc(instNode.name)}
                </td>
                <td style="padding: 6px 8px; text-align: center; border-left: 1px solid #eee;">${iInCourse}</td>
                <td style="padding: 6px 8px; text-align: center; border-left: 1px solid #eee;">${iConcluded}</td>
                <td style="padding: 6px 8px; text-align: center;">${iLast10}</td>
                <td style="padding: 6px 8px; text-align: center;">${iRecent}</td>
                <td style="padding: 6px 8px; text-align: center;">${iCustom}</td>
              </tr>
            `;
            
            if (showAreas) {
                instRows += areaRows;
            }
        });

        const typeToggleAttrs = ` data-sup-type="${typeId}"`;

        rows += `
          <tr style="border-bottom: 1px solid #ddd; background-color: #fff; cursor: pointer;"${typeToggleAttrs}>
            <td style="padding: 8px; text-align: left; font-weight: bold;">
              <span class="type-icon" style="display:inline-block; width: 15px; font-size:0.8em; color:#555;">▶</span>
              ${this._esc(typeNode.name)}
            </td>
            <td style="padding: 8px; text-align: center; border-left: 1px solid #ccc; font-weight: bold;">${tInCourse}</td>
            <td style="padding: 8px; text-align: center; border-left: 1px solid #ccc; font-weight: bold;">${tConcluded}</td>
            <td style="padding: 8px; text-align: center; font-weight: bold;">${tLast10}</td>
            <td style="padding: 8px; text-align: center; font-weight: bold;">${tRecent}</td>
            <td style="padding: 8px; text-align: center; font-weight: bold;">${tCustom}</td>
          </tr>
        `;
        rows += instRows;
    });

    return this._tabelaDeOrientacoes(rows, customYears);
  },

  // Corpo das tabelas que contam itens por categoria nos quatro periodos: patentes
  // por situacao e trabalhos em eventos por tipo de participacao. As duas tem a
  // mesma forma — uma linha por chave, mais a linha de Total —, e estavam escritas
  // QUATRO vezes: a tabela do CV e a do relatorio, para cada uma das duas.
  //
  // Aqui vai so o corpo. A moldura fica em cada lado, porque e legitimamente
  // diferente: no CV o cabecalho tem o botao de recolher, colspan dinamico e um
  // tbody com id; no relatorio e um cabecalho simples.
  //
  // campo e 'patents' ou 'events'; mapa e o nome do mapa de contagens dentro dele
  // ('statusCounts' para patentes, 'typeCounts' para eventos).
  corpoTabelaContagens: function (stats, campo, mapa) {
    const bloco = stats && stats.all && stats.all[campo];
    if (!bloco || !bloco[mapa]) return '';

    const linha = (rotulo, valores, destaque) => `
        <tr style="border-bottom: 1px solid #ddd;${destaque ? ` background-color: ${this.COLORS.backgroundSubHeader}; font-weight: bold;` : ''}">
          <td style="padding: 8px; text-align: left;">${rotulo}</td>
          ${valores.map(v => `<td style="padding: 8px; text-align: center;">${v}</td>`).join('')}
        </tr>
      `;

    const periodos = [stats.all, stats.last10, stats.recent, stats.custom];
    let html = '';
    Object.keys(bloco[mapa]).sort().forEach(chave => {
      html += linha(this._esc(chave), periodos.map(p => (p[campo][mapa][chave] || 0)), false);
    });
    html += linha('Total', periodos.map(p => p[campo].total), true);
    return html;
  },

  generatePatentTableHTML: function(stats, customYears) {
    if (!stats.all.patents || stats.all.patents.total === 0) return '';
    
    const rowsHtml = this.corpoTabelaContagens(stats, 'patents', 'statusCounts');

    return `
      <div class="rodape-cv" style="margin-top: 10px; color: ${this.COLORS.footerText}; font-size: 1.1em;">
        <table style="width: 100%; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em;">
          <thead>
            <tr style="background-color: ${this.COLORS.backgroundHeader}; border-bottom: 1px solid ${this.COLORS.border};">
              <th style="padding: 8px; text-align: left;">Patentes</th>
              <th style="padding: 8px; text-align: center; border-left: 1px solid #ccc;">Total</th>
              <th style="padding: 8px; text-align: center;">10 Anos</th>
              <th style="padding: 8px; text-align: center;">5 Anos</th>
              <th style="padding: 8px; text-align: center;">${customYears} ${customYears == 1 || customYears == 0 ? 'Ano' : 'Anos'}</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  },

  generateEventTableHTML: function(stats, customYears) {
    if (!stats.all.events || stats.all.events.total === 0) return '';
    
    const rowsHtml = this.corpoTabelaContagens(stats, 'events', 'typeCounts');

    return `
      <div class="rodape-cv" style="margin-top: 10px; color: ${this.COLORS.footerText}; font-size: 1.1em;">
        <table style="width: 100%; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em;">
          <thead>
            <tr style="background-color: ${this.COLORS.backgroundHeader}; border-bottom: 1px solid ${this.COLORS.border};">
              <th style="padding: 8px; text-align: left;">Participação em Eventos</th>
              <th style="padding: 8px; text-align: center; border-left: 1px solid #ccc;">Total</th>
              <th style="padding: 8px; text-align: center;">10 Anos</th>
              <th style="padding: 8px; text-align: center;">5 Anos</th>
              <th style="padding: 8px; text-align: center;">${customYears} ${customYears == 1 || customYears == 0 ? 'Ano' : 'Anos'}</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
      </div>
    `;
  },

  // Converte HTML de terceiros em um documento autossuficiente e inerte:
  // remove scripts/handlers, injeta CSP, charset, <base>, estilos de fallback
  // e torna absolutas as URLs relativas de assets.
  // Compartilhado entre piccTools (efomento) e o salvamento de CVs (Lattes).
  // Embute os elementos gráficos do HTML como data: URIs e inlineia as folhas de estilo,
  // para que a cópia salva continue renderizando sem acesso à rede.
  // fetchBinary(url) -> Promise<{base64, mime}|null> ; fetchText(url) -> Promise<string|null>
  // (o chamador fornece essas funções, normalmente encaminhando ao service worker).
  embedAssets: async function (htmlText, baseUrl, fetchBinary, fetchText) {
    if (!htmlText) return '';

    const toAbs = (u) => { try { return new URL(u, baseUrl).href; } catch (e) { return null; } };
    const isFetchable = (u) => !!u && /^https?:/i.test(u);
    const cache = new Map();

    const asDataUri = async (rawUrl) => {
      if (!rawUrl || /^\s*(data:|about:|javascript:|#)/i.test(rawUrl)) return null;
      const url = toAbs(rawUrl.trim());
      if (!isFetchable(url)) return null;
      if (cache.has(url)) return cache.get(url);
      let out = null;
      try {
        const res = await fetchBinary(url);
        if (res && res.base64) {
          const mime = (res.mime || '').split(';')[0].trim() || 'image/png';
          out = `data:${mime};base64,${res.base64}`;
        }
      } catch (e) { /* asset indisponível: mantém a URL original */ }
      cache.set(url, out);
      return out;
    };

    // ---- 1. Folhas de estilo externas viram <style> inline ----
    if (typeof fetchText === 'function') {
      const linkRe = /<link\b[^>]*>/gi;
      const links = htmlText.match(linkRe) || [];
      for (const tag of links) {
        if (!/rel\s*=\s*["']?stylesheet/i.test(tag)) continue;
        const hrefM = tag.match(/href\s*=\s*["']([^"']+)["']/i);
        if (!hrefM) continue;
        const cssUrl = toAbs(hrefM[1]);
        if (!isFetchable(cssUrl)) continue;
        let css = null;
        try { css = await fetchText(cssUrl); } catch (e) {}
        if (!css) continue;
        // Endereco errado num site de pagina unica devolve a pagina inicial no lugar
        // do CSS: embutir isso poria um documento inteiro dentro de um <style>.
        if (this._pareceHtml(css)) continue;
        // url(...) relativas dentro do CSS passam a absolutas
        css = css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, q, u) => {
          if (/^(data:|https?:)/i.test(u)) return m;
          const abs = (() => { try { return new URL(u, cssUrl).href; } catch (e) { return null; } })();
          return abs ? `url("${abs}")` : m;
        });
        // media="print" com onload e o truque de carregar o CSS sem travar a pagina (o
        // script troca para "all"); sem scripts na copia, ficaria so para impressao.
        const mediaM = tag.match(/\bmedia\s*=\s*["']([^"']+)["']/i);
        const media = mediaM && !/\bonload\s*=/i.test(tag) && !/^\s*all\s*$/i.test(mediaM[1]) ? ` media="${mediaM[1].replace(/"/g, '&quot;')}"` : '';
        // split/join: troca todas as ocorrencias e nao interpreta "$&" que o CSS tenha
        htmlText = htmlText.split(tag).join(`<style${media} data-inlined-from="${cssUrl.replace(/"/g, '&quot;')}">\n${css}\n</style>`);
      }
    }

    // ---- 2. <img src> vira data: URI ----
    const srcRe = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']+)\2/gi;
    const urls = new Set();
    let m;
    while ((m = srcRe.exec(htmlText)) !== null) urls.add(m[3]);

    for (const u of urls) await asDataUri(u);

    htmlText = htmlText.replace(srcRe, (full, prefix, quote, url) => {
      const abs = toAbs(url.trim());
      const data = abs ? cache.get(abs) : null;
      return data ? `${prefix}${quote}${data}${quote}` : full;
    });

    return this.deduplicarImagensEmbutidas(htmlText);
  },

  _pareceHtml: function (texto) {
    return /^\s*(<!doctype\s+html|<html[\s>])/i.test(String(texto || '').slice(0, 300));
  },

  // Uma imagem embutida que se repete (o selo do JCR e os icones de citacao aparecem em
  // cada artigo) e gravada UMA vez, numa regra de estilo, e cada <img> passa a apontar
  // para ela. Num CV de 325 artigos isso tira uns 6 MB do arquivo. So mexe em data: URI
  // repetida e de tamanho que compense; o resto fica como esta.
  deduplicarImagensEmbutidas: function (htmlText) {
    const html = String(htmlText || '');
    const re = /(<img\b[^>]*?)\bsrc\s*=\s*(["'])(data:[^"']+)\2/gi;
    const vezes = new Map();
    let m;
    while ((m = re.exec(html)) !== null) vezes.set(m[3], (vezes.get(m[3]) || 0) + 1);
    const numero = new Map();
    vezes.forEach((n, uri) => { if (n > 1 && uri.length >= 200 && !/[\\()\s]/.test(uri)) numero.set(uri, numero.size + 1); });
    if (numero.size === 0) return html;
    // 1 x 1 transparente: o <img> continua valido e a regra "content" poe a imagem
    const VAZIA = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
    const saida = html.replace(re, (tudo, antes, aspas, uri) =>
      numero.has(uri) ? `${antes}data-jcr-img="${numero.get(uri)}" src=${aspas}${VAZIA}${aspas}` : tudo);
    let css = '';
    numero.forEach((n, uri) => { css += `img[data-jcr-img="${n}"]{content:url("${uri}")}\n`; });
    const estilo = `<style id="jcr-imagens-repetidas">\n${css}</style>`;
    return /<\/head>/i.test(saida) ? saida.replace(/<\/head>/i, () => estilo + '</head>') : estilo + saida;
  },

  // options.fallbackStyles = false preserva a aparência original do documento
  // (usado ao salvar o CV Lattes; os estilos de fallback são pensados para pareceres do CNPq).
  makeSelfContainedHtml: function(htmlText, baseUrl, options) {
    const useFallbackStyles = !(options && options.fallbackStyles === false);
    if (!htmlText) return '';
    try {
        let baseOrigin = 'https://chagas.cnpq.br';
        let baseHref = 'https://chagas.cnpq.br/chagas/';
        if (baseUrl) {
            try {
                const base = new URL(baseUrl);
                baseOrigin = base.origin;
                baseHref = `${base.origin}${base.pathname}`;
            } catch (e) {}
        }

        // 0. Sanitização: o HTML vem de terceiros (CNPq) e depois é aberto via blob URL
        // e salvo em disco. Remove scripts, handlers inline e conteúdo embutido ativo,
        // e trava a execução com uma CSP no próprio documento.
        htmlText = htmlText
            // <script>...</script> e <script src=...>
            .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
            .replace(/<script\b[^>]*\/?>/gi, '')
            // conteúdo ativo embutido
            .replace(/<(iframe|frame|object|embed|applet)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
            .replace(/<(iframe|frame|object|embed|applet)\b[^>]*\/?>/gi, '')
            // handlers de evento inline: onclick="...", onload='...', onerror=...
            .replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, '')
            .replace(/\son[a-z]+\s*=\s*'[^']*'/gi, '')
            .replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, '')
            // URLs javascript: em href/src
            .replace(/(href|src)\s*=\s*"\s*javascript:[^"]*"/gi, '$1="#"')
            .replace(/(href|src)\s*=\s*'\s*javascript:[^']*'/gi, "$1='#'");

        const cspMeta = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'">`;
        if (/<head[^>]*>/i.test(htmlText)) {
            htmlText = htmlText.replace(/(<head[^>]*>)/i, `$1
${cspMeta}`);
        } else {
            htmlText = `${cspMeta}
${htmlText}`;
        }

        // 1. Ensure <meta charset="utf-8"> is present so browsers render Latin characters (ç, ã, é) correctly
        if (/<meta[^>]+charset=/i.test(htmlText)) {
            htmlText = htmlText.replace(/<meta[^>]+charset=["']?[^\s"'/>]+["']?[^>]*>/gi, '<meta charset="utf-8">');
        } else if (/<head[^>]*>/i.test(htmlText)) {
            htmlText = htmlText.replace(/(<head[^>]*>)/i, '$1\n    <meta charset="utf-8">');
        } else {
            htmlText = `<meta charset="utf-8">\n${htmlText}`;
        }

        // 2. Insert <base href="..."> into <head> if missing so relative fonts/assets load
        if (!/<base\s+/i.test(htmlText)) {
            const baseTag = `<base href="${baseHref}">`;
            if (/<head[^>]*>/i.test(htmlText)) {
                htmlText = htmlText.replace(/(<head[^>]*>)/i, `$1\n    ${baseTag}`);
            } else {
                htmlText = `${baseTag}\n${htmlText}`;
            }
        }

        // 3. Inject fallback/default styling for CNPq Parecer Ad-Hoc tables, fieldsets, fonts and form fields
        const fallbackStyles = `
            <style id="picctools-fallback-styles">
                html {
                    background-color: #f4f4f9 !important;
                    margin: 0 !important;
                    padding: 0 !important;
                }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif !important;
                    background-color: #ffffff !important;
                    color: #2c3e50 !important;
                    max-width: 1200px !important;
                    margin: 20px auto !important;
                    padding: 25px 35px !important;
                    line-height: 1.6 !important;
                    border-radius: 8px !important;
                    box-shadow: 0 4px 12px rgba(0,0,0,0.1) !important;
                    box-sizing: border-box !important;
                }
                .container, #main-container, #conteudo, fieldset, form, table.parecer, div.parecer {
                    background: #ffffff !important;
                    border: 1px solid #dcdfe6 !important;
                    border-radius: 8px !important;
                    padding: 20px 25px !important;
                    margin-bottom: 25px !important;
                }
                fieldset {
                    border: 1px solid #4A90E2 !important;
                    border-radius: 8px !important;
                    margin-top: 15px !important;
                    margin-bottom: 20px !important;
                    padding: 15px 20px !important;
                }
                legend {
                    font-weight: bold !important;
                    color: #1565C0 !important;
                    padding: 4px 12px !important;
                    background: #E3F2FD !important;
                    border-radius: 4px !important;
                    border: 1px solid #BBDEFB !important;
                    font-size: 1.05em !important;
                }
                h1, h2, h3, h4, .titulo, .subtitulo {
                    color: #0D47A1 !important;
                    border-bottom: 2px solid #1976D2 !important;
                    padding-bottom: 6px !important;
                    margin-top: 15px !important;
                    font-family: inherit !important;
                }
                table {
                    width: 100% !important;
                    border-collapse: collapse !important;
                    margin: 15px 0 !important;
                    font-size: 0.95em !important;
                    background: #ffffff !important;
                }
                th, td {
                    padding: 10px 12px !important;
                    border: 1px solid #e0e0e0 !important;
                    text-align: left !important;
                    vertical-align: top !important;
                }
                th {
                    background-color: #E3F2FD !important;
                    color: #0D47A1 !important;
                    font-weight: bold !important;
                }
                tr:nth-child(even) td {
                    background-color: #f9fbfd !important;
                }
                .label, label, .campo-label, td.label {
                    font-weight: bold !important;
                    color: #1565C0 !important;
                }
                .valor, .campo-valor, td.valor {
                    color: #2c3e50 !important;
                }
                input[type="text"], textarea, select {
                    font-family: inherit !important;
                    border: 1px solid #ccc !important;
                    border-radius: 4px !important;
                    padding: 6px 10px !important;
                    background: #fdfdfd !important;
                }
            </style>
        `;

        if (/<head[^>]*>/i.test(htmlText)) {
            if (useFallbackStyles) htmlText = htmlText.replace(/(<\/head>)/i, `${fallbackStyles}\n$1`);
        } else if (useFallbackStyles) {
            htmlText = `${fallbackStyles}\n${htmlText}`;
        }

        // 4. Convert relative CSS stylesheets, icons, fonts, and image attributes (href, src) to absolute URLs
        htmlText = htmlText.replace(/(href|src)=["']([^"']+)["']/gi, (match, attr, val) => {
            if (val.startsWith('http://') || val.startsWith('https://') || val.startsWith('data:') || val.startsWith('javascript:')) {
                return match;
            }
            try {
                const absUrl = new URL(val, baseHref).href;
                return `${attr}="${absUrl}"`;
            } catch (e) {
                return match;
            }
        });
    } catch (e) {
        console.warn("[JCRLattes] Erro ao preparar HTML autosustentável:", e);
    }
    return htmlText;

  },

  _esc: function(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  },

  // Escapa e valida uma URL para uso em atributo href ('' se não for http/https)
  _safeUrl: function(url) {
    const s = String(url || '');
    return /^https?:\/\//i.test(s) ? this._esc(s) : '';
  },

  // Agrupa as publicacoes por periodico. So agrega — quem desenha e
  // generateJournalTableHTML. Devolve [{ name, issn, jif, count, wos, scopus }].
  //
  // O agrupamento e mais complicado do que parece porque o mesmo periodico chega
  // com grafias diferentes, as vezes com ISSN e as vezes sem, e o fator de impacto
  // nem sempre vem preenchido. Sao tres baldes (com ISSN, sem ISSN mas com JIF, sem
  // nenhum dos dois) e depois fusoes por union-find: dois grupos so viram um se
  // compartilham nome e tem JIF compativel (diferenca ate 0,001). Artigos sem JIF
  // entram no grupo mais populoso daquele nome; se houver varios grupos com JIF
  // diferente para o mesmo nome, sao periodicos distintos e ficam separados.
  agruparPorPeriodico: function (publications, yearsCutoff, currentYear) {
    const lista = Array.isArray(publications) ? publications : [];
    const startYear = this.inicioDoPeriodo(yearsCutoff, currentYear);   // null = carreira

    const stripName = (raw) => {
      let n = raw.trim();
      let prev;
      do { prev = n; n = n.replace(/\s*\([^)]*\)\s*$/, '').trim(); } while (n !== prev);
      return n;
    };

    const pickDisplayName = (nameCounts) =>
      Object.entries(nameCounts).reduce((best, [n, c]) => c > best[1] ? [n, c] : best, ['', 0])[0];

    // Phase 1: separate buckets for ISSN, no-ISSN-with-JIF, and no-ISSN-without-JIF.
    // nameCounts keys are original-case stripped names; use .toLowerCase() when comparing across groups.
    const issnGroups  = {}; // { [issn]: { nameCounts, jif, bestIssn, count, wos, scopus } }
    const noIssnByJif = {}; // { [lk]: { [jifStr]: { nameCounts, issn, count, wos, scopus } } }
    const noIssnZero  = {}; // { [lk]: { nameCounts, issn, count, wos, scopus } }

    for (const pub of lista) {
      if (!pub.journalName) continue;
      const y = parseInt(pub.year, 10);
      if (isNaN(y) || (startYear !== null && y < startYear)) continue;
      const stripped = stripName(pub.journalName);
      if (!stripped) continue;
      const lk = stripped.toLowerCase();
      const rawJif = this.valorJcr(pub);
      const pubJif = parseFloat(rawJif) || 0;
      const issn = (pub.issn && pub.issn.trim() !== '-') ? pub.issn.trim() : '';

      if (issn) {
        if (!issnGroups[issn]) issnGroups[issn] = { nameCounts: {}, jif: 0, bestIssn: issn, count: 0, wos: 0, scopus: 0 };
        const g = issnGroups[issn];
        g.nameCounts[stripped] = (g.nameCounts[stripped] || 0) + 1;
        g.count++;
        g.wos += pub.wosCitations || 0;
        g.scopus += pub.scopusCitations || 0;
        if (pubJif > 0 && !g.jif) g.jif = pubJif;
      } else if (pubJif > 0) {
        if (!noIssnByJif[lk]) noIssnByJif[lk] = {};
        const jifStr = pubJif.toFixed(3);
        if (!noIssnByJif[lk][jifStr]) noIssnByJif[lk][jifStr] = { nameCounts: {}, issn: '', count: 0, wos: 0, scopus: 0 };
        const b = noIssnByJif[lk][jifStr];
        b.nameCounts[stripped] = (b.nameCounts[stripped] || 0) + 1;
        b.count++; b.wos += pub.wosCitations || 0; b.scopus += pub.scopusCitations || 0;
      } else {
        if (!noIssnZero[lk]) noIssnZero[lk] = { nameCounts: {}, issn: '', count: 0, wos: 0, scopus: 0 };
        const b = noIssnZero[lk];
        b.nameCounts[stripped] = (b.nameCounts[stripped] || 0) + 1;
        b.count++; b.wos += pub.wosCitations || 0; b.scopus += pub.scopusCitations || 0;
      }
    }

    // Phase 1.5: flatten no-ISSN buckets into noIssnGroups (order-independent JIF splitting).
    // Zero-JIF papers are merged into the most-populous non-zero JIF group for their name.
    // If multiple non-zero JIF groups share a name they are different journals → stay separate.
    const noIssnGroups = {};
    for (const lk of new Set([...Object.keys(noIssnByJif), ...Object.keys(noIssnZero)])) {
      const byJif = noIssnByJif[lk] || {};
      const zero  = noIssnZero[lk];
      const nonZeroKeys = Object.keys(byJif);
      const mainJifStr  = nonZeroKeys.length > 0
        ? nonZeroKeys.reduce((best, k) => byJif[k].count > byJif[best].count ? k : best)
        : null;

      for (const jifStr of nonZeroKeys) {
        const b = byJif[jifStr];
        noIssnGroups[lk + '|' + jifStr] = { nameCounts: { ...b.nameCounts }, issn: b.issn, jif: parseFloat(jifStr), count: b.count, wos: b.wos, scopus: b.scopus };
      }
      if (zero) {
        if (mainJifStr) {
          const m = noIssnGroups[lk + '|' + mainJifStr];
          m.count += zero.count; m.wos += zero.wos; m.scopus += zero.scopus;
          if (zero.issn && !m.issn) m.issn = zero.issn;
          for (const [n, c] of Object.entries(zero.nameCounts)) m.nameCounts[n] = (m.nameCounts[n] || 0) + c;
        } else {
          noIssnGroups[lk] = { nameCounts: { ...zero.nameCounts }, issn: zero.issn, jif: 0, count: zero.count, wos: zero.wos, scopus: zero.scopus };
        }
      }
    }

    // Phase 2: merge ISSN groups that share a name and have compatible JIFs (union-find).
    const issnKeys = Object.keys(issnGroups);
    const parent = Object.fromEntries(issnKeys.map(k => [k, k]));
    const find = k => { while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k]; } return k; };
    const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[ra] = rb; };

    for (let i = 0; i < issnKeys.length; i++) {
      const gi = issnGroups[issnKeys[i]];
      const niLower = new Set(Object.keys(gi.nameCounts).map(n => n.toLowerCase()));
      for (let j = i + 1; j < issnKeys.length; j++) {
        const gj = issnGroups[issnKeys[j]];
        if (gi.jif > 0 && gj.jif > 0 && Math.abs(gi.jif - gj.jif) > 0.001) continue;
        if (Object.keys(gj.nameCounts).some(n => niLower.has(n.toLowerCase()))) union(issnKeys[i], issnKeys[j]);
      }
    }

    const mergedIssnGroups = {};
    for (const issn of issnKeys) {
      const root = find(issn);
      if (!mergedIssnGroups[root]) mergedIssnGroups[root] = { nameCounts: {}, jif: 0, bestIssn: '', count: 0, wos: 0, scopus: 0 };
      const m = mergedIssnGroups[root], g = issnGroups[issn];
      for (const [n, c] of Object.entries(g.nameCounts)) m.nameCounts[n] = (m.nameCounts[n] || 0) + c;
      m.count += g.count; m.wos += g.wos; m.scopus += g.scopus;
      if (g.jif > 0 && !m.jif) m.jif = g.jif;
      if (g.bestIssn && !m.bestIssn) m.bestIssn = g.bestIssn;
    }
    for (const m of Object.values(mergedIssnGroups)) m.displayName = pickDisplayName(m.nameCounts);

    // Phase 2b: merge noIssnGroups entries sharing the same ISSN and compatible JIF (union-find).
    const ngKeys = Object.keys(noIssnGroups);
    const ngPar = Object.fromEntries(ngKeys.map(k => [k, k]));
    const ngFind = k => { while (ngPar[k] !== k) { ngPar[k] = ngPar[ngPar[k]]; k = ngPar[k]; } return k; };
    const ngUnion = (a, b) => { const ra = ngFind(a), rb = ngFind(b); if (ra !== rb) ngPar[ra] = rb; };
    const issnToNgKeys = {};
    for (const key of ngKeys) {
      const iss = noIssnGroups[key].issn;
      if (!iss) continue;
      if (!issnToNgKeys[iss]) issnToNgKeys[iss] = [];
      issnToNgKeys[iss].push(key);
    }
    for (const keys of Object.values(issnToNgKeys)) {
      for (let i = 0; i < keys.length; i++) {
        for (let j = i + 1; j < keys.length; j++) {
          const gi = noIssnGroups[keys[i]], gj = noIssnGroups[keys[j]];
          if (gi.jif > 0 && gj.jif > 0 && Math.abs(gi.jif - gj.jif) > 0.001) continue;
          ngUnion(keys[i], keys[j]);
        }
      }
    }
    const mergedNoIssnGroups = {};
    for (const key of ngKeys) {
      const root = ngFind(key);
      if (!mergedNoIssnGroups[root]) mergedNoIssnGroups[root] = { nameCounts: {}, issn: '', jif: 0, count: 0, wos: 0, scopus: 0 };
      const m = mergedNoIssnGroups[root], g = noIssnGroups[key];
      m.count += g.count; m.wos += g.wos; m.scopus += g.scopus;
      if (g.jif > 0 && !m.jif) m.jif = g.jif;
      if (g.issn && !m.issn) m.issn = g.issn;
      for (const [n, c] of Object.entries(g.nameCounts)) m.nameCounts[n] = (m.nameCounts[n] || 0) + c;
    }
    for (const m of Object.values(mergedNoIssnGroups)) m.displayName = pickDisplayName(m.nameCounts);

    // Phase 3: absorb no-ISSN groups into matching ISSN groups (all name variants checked);
    // remainder become standalone rows.
    const noIssnRows = [];
    for (const ng of Object.values(mergedNoIssnGroups)) {
      const ngLower = new Set(Object.keys(ng.nameCounts).map(n => n.toLowerCase()));
      let absorbed = false;
      for (const m of Object.values(mergedIssnGroups)) {
        const mLower = new Set(Object.keys(m.nameCounts).map(n => n.toLowerCase()));
        if (![...ngLower].some(n => mLower.has(n))) continue;
        if (ng.jif > 0 && m.jif > 0 && Math.abs(ng.jif - m.jif) > 0.001) continue;
        m.count += ng.count; m.wos += ng.wos; m.scopus += ng.scopus;
        if (ng.jif > 0 && !m.jif) m.jif = ng.jif;
        for (const [n, c] of Object.entries(ng.nameCounts)) m.nameCounts[n] = (m.nameCounts[n] || 0) + c;
        m.displayName = pickDisplayName(m.nameCounts);
        absorbed = true; break;
      }
      if (!absorbed) noIssnRows.push({ name: ng.displayName, issn: ng.issn || '', jif: ng.jif, count: ng.count, wos: ng.wos, scopus: ng.scopus });
    }

    const allJournals = [
      ...Object.values(mergedIssnGroups).map(m => ({ name: m.displayName, issn: m.bestIssn, jif: m.jif, count: m.count, wos: m.wos, scopus: m.scopus })),
      ...noIssnRows
    ];

    return allJournals;
  },

  generateJournalTableHTML: function(publications, yearsCutoff, minPapers, currentYear, highJcr, lowJcr) {
    const COLORS = this.COLORS;

    const allJournals = this.agruparPorPeriodico(publications, yearsCutoff, currentYear);

    const rows = allJournals.filter(j => j.count >= minPapers).sort((a, b) => b.count - a.count || b.jif - a.jif);
    const totalOmitted = allJournals.length - rows.length;

    if (rows.length === 0) {
      const msg = allJournals.length === 0
        ? 'Nenhuma publicação com dados de periódico encontrada neste período.'
        : `Todos os ${allJournals.length} periódico(s) têm menos de ${minPapers} artigo(s). Reduza o mínimo de artigos.`;
      return `<div style="padding: 15px; color: #777; text-align: center;">${msg}</div>`;
    }

    let rowsHTML = '';
    rows.forEach((j, idx) => {
      let jifColor = '#555';
      if (j.jif > 0) {
        if (j.jif >= highJcr) jifColor = COLORS.highJcr;
        else if (j.jif >= lowJcr) jifColor = COLORS.midJcr;
        else jifColor = COLORS.lowJcr;
      }
      const bg = idx % 2 !== 0 ? `background: ${COLORS.backgroundSubHeader};` : '';
      rowsHTML += `
        <tr style="border-bottom: 1px solid ${COLORS.borderLight}; ${bg}">
          <td style="padding: 7px 8px; text-align: left; max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${this._esc(j.name)}">${this._esc(j.name)}</td>
          <td style="padding: 7px 8px; text-align: center;" data-val="${j.jif}"><strong style="color: ${jifColor};">${j.jif > 0 ? j.jif.toFixed(3) : '—'}</strong></td>
          <td style="padding: 7px 8px; text-align: center;">${this._esc(j.issn) || '—'}</td>
          <td style="padding: 7px 8px; text-align: center; font-weight: bold;" data-val="${j.count}">${j.count}</td>
          <td style="padding: 7px 8px; text-align: center;" data-val="${j.wos}">${j.wos > 0 ? j.wos : '—'}</td>
          <td style="padding: 7px 8px; text-align: center;" data-val="${j.scopus}">${j.scopus > 0 ? j.scopus : '—'}</td>
        </tr>`;
    });

    const footerNote = totalOmitted > 0
      ? `<div style="padding: 8px; color: #999; font-size: 0.85em; text-align: right;">${totalOmitted} periódico(s) omitido(s) por ter(em) menos de ${minPapers} artigo(s).</div>`
      : '';

    return `
      <div style="overflow-x: auto;">
        <table id="journal-table" style="width: 100%; border-collapse: collapse; font-size: 0.9em; font-family: inherit;">
          <thead>
            <tr style="background: ${COLORS.backgroundHeader}; border-bottom: 2px solid ${COLORS.border}; user-select: none;">
              <th data-sort-col="0" data-sort-type="str" style="padding: 8px; text-align: left; cursor: pointer; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis;">Periódico</th>
              <th data-sort-col="1" data-sort-type="num" style="padding: 8px; text-align: center; cursor: pointer; white-space: nowrap;">JCR</th>
              <th data-sort-col="2" data-sort-type="str" style="padding: 8px; text-align: center; cursor: pointer; white-space: nowrap;">ISSN</th>
              <th data-sort-col="3" data-sort-type="num" style="padding: 8px; text-align: center; cursor: pointer; white-space: nowrap;">Nº Artigos</th>
              <th data-sort-col="4" data-sort-type="num" style="padding: 8px; text-align: center; cursor: pointer; white-space: nowrap;">Cit. WoS</th>
              <th data-sort-col="5" data-sort-type="num" style="padding: 8px; text-align: center; cursor: pointer; white-space: nowrap;">Cit. Scopus</th>
            </tr>
          </thead>
          <tbody id="journal-table-body">
            ${rowsHTML}
          </tbody>
        </table>
        ${footerNote}
      </div>`;
  },

  // Planilha .xlsx de uma aba, montada a mao: um .xlsx e um zip de alguns XMLs, e
  // um zip sem compressao (metodo "store") cabe em poucas linhas. Evita vendorizar
  // uma biblioteca so para exportar tabelas, e o Excel abre sem o aviso de
  // "formato e extensao nao correspondem" que o truque do HTML-com-extensao-.xls da.
  //
  // linhas: array de arrays. Numero vira celula numerica; Date vira data (dd/mm/aaaa
  // no Excel em portugues); { texto, link } vira texto com hiperlink (so http/https);
  // outro texto vira texto; null, undefined e '' viram celula vazia. As primeiras
  // `cabecalho` linhas saem em negrito e ficam congeladas no topo. Devolve um Uint8Array.
  planilhaXlsx: function (linhas, opcoes = {}) {
    const nomeAba = String(opcoes.nomeAba || 'Planilha')
      .replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 31) || 'Planilha';
    const larguras = Array.isArray(opcoes.larguras) ? opcoes.larguras : [];
    const nCabecalho = Math.max(0, parseInt(opcoes.cabecalho, 10) || 0);
    const mesclas = Array.isArray(opcoes.mesclas) ? opcoes.mesclas : [];

    const xml = (s) => String(s)
      // caracteres de controle sao proibidos em XML 1.0 e corrompem o arquivo
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const coluna = (i) => {
      let s = '';
      for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s;
      return s;
    };

    // hiperlinks: a celula so aponta para um rId; o endereco fica no .rels da aba
    const links = [];
    const linhasXml = (Array.isArray(linhas) ? linhas : []).map((linha, r) => {
      const estilo = r < nCabecalho ? ' s="1"' : '';
      const celulas = (Array.isArray(linha) ? linha : []).map((v, c) => {
        const ref = coluna(c) + (r + 1);
        if (typeof v === 'number' && isFinite(v)) return `<c r="${ref}"${estilo}><v>${v}</v></c>`;
        if (v instanceof Date && !isNaN(v.getTime())) {
          // numero de serie do Excel: dias desde 1899-12-30, pela data local
          const serie = Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()) / 86400000 + 25569;
          return `<c r="${ref}" s="2"><v>${serie}</v></c>`;
        }
        if (v && typeof v === 'object' && 'texto' in v) {
          const texto = v.texto === null || v.texto === undefined ? '' : String(v.texto);
          if (!/^https?:\/\//i.test(String(v.link || ''))) {
            return texto ? `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(texto)}</t></is></c>` : '';
          }
          links.push({ ref, link: String(v.link) });
          return `<c r="${ref}" t="inlineStr" s="3"><is><t xml:space="preserve">${xml(texto || v.link)}</t></is></c>`;
        }
        if (v === null || v === undefined || v === '') return estilo ? `<c r="${ref}"${estilo}/>` : '';
        return `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join('');
      return `<row r="${r + 1}">${celulas}</row>`;
    }).join('');

    const congelar = nCabecalho > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${nCabecalho}" topLeftCell="A${nCabecalho + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : '';
    const cols = larguras.length > 0
      ? '<cols>' + larguras.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Number(w) || 10}" customWidth="1"/>`).join('') + '</cols>'
      : '';
    const merge = mesclas.length > 0
      ? `<mergeCells count="${mesclas.length}">` + mesclas.map(m => `<mergeCell ref="${xml(m)}"/>`).join('') + '</mergeCells>'
      : '';
    const hiperlinks = links.length > 0
      ? '<hyperlinks>' + links.map((h, i) => `<hyperlink ref="${h.ref}" r:id="rId${i + 1}"/>`).join('') + '</hyperlinks>'
      : '';

    const arquivos = [
      ['[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>'],
      ['_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>'],
      ['xl/workbook.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets><sheet name="${xml(nomeAba)}" sheetId="1" r:id="rId1"/></sheets>` +
        '</workbook>'],
      ['xl/_rels/workbook.xml.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>'],
      ['xl/styles.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
        '<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        '</styleSheet>'],
      ['xl/worksheets/sheet1.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        congelar + cols + `<sheetData>${linhasXml}</sheetData>` + merge + hiperlinks +
        '</worksheet>']
    ];
    if (links.length > 0) {
      arquivos.push(['xl/worksheets/_rels/sheet1.xml.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        links.map((h, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xml(h.link)}" TargetMode="External"/>`).join('') +
        '</Relationships>']);
    }
    return this._zipSemCompressao(arquivos);
  },

  // Zip minimo, sem compressao: [[nome, texto], ...] → Uint8Array.
  _zipSemCompressao: function (arquivos) {
    const enc = new TextEncoder();
    if (!this._tabelaCrc) {
      this._tabelaCrc = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        this._tabelaCrc[n] = c >>> 0;
      }
    }
    const crc32 = (bytes) => {
      let c = 0xFFFFFFFF;
      for (let i = 0; i < bytes.length; i++) c = this._tabelaCrc[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
      return (c ^ 0xFFFFFFFF) >>> 0;
    };
    const DATA_DOS = (0 << 9) | (1 << 5) | 1; // 1980-01-01: a data nao importa ao Excel

    const partes = [];
    const central = [];
    let deslocamento = 0;
    for (const [nome, texto] of arquivos) {
      const nomeB = enc.encode(nome);
      const dados = enc.encode(texto);
      const crc = crc32(dados);

      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034B50, true);
      local.setUint16(4, 20, true);          // versao necessaria
      local.setUint16(6, 0x0800, true);      // nomes em UTF-8
      local.setUint16(8, 0, true);           // metodo: store
      local.setUint16(10, 0, true);
      local.setUint16(12, DATA_DOS, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, dados.length, true);
      local.setUint32(22, dados.length, true);
      local.setUint16(26, nomeB.length, true);
      local.setUint16(28, 0, true);

      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014B50, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, 0, true);
      cd.setUint16(14, DATA_DOS, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, dados.length, true);
      cd.setUint32(24, dados.length, true);
      cd.setUint16(28, nomeB.length, true);
      cd.setUint32(42, deslocamento, true);

      partes.push(new Uint8Array(local.buffer), nomeB, dados);
      central.push(new Uint8Array(cd.buffer), nomeB);
      deslocamento += 30 + nomeB.length + dados.length;
    }

    const tamanhoCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054B50, true);
    fim.setUint16(8, arquivos.length, true);
    fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamanhoCentral, true);
    fim.setUint32(16, deslocamento, true);

    const todas = partes.concat(central, [new Uint8Array(fim.buffer)]);
    const saida = new Uint8Array(todas.reduce((s, p) => s + p.length, 0));
    let pos = 0;
    for (const p of todas) { saida.set(p, pos); pos += p.length; }
    return saida;
  }
};
