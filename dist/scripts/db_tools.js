/**
 * Available Keys for METRICS_CONFIG:
 * - name: Researcher's name
 * - lattesId: 16-digit CNPq Lattes ID
 * - totalPapers: Total count of complete papers
 * - papersWithJcr: Count of papers with an Impact Factor (JCR)
 * - gcCount: Count of papers where the author is in "et al." / Group Citations
 * - firstAuthorCount: Count of papers as first author
 * - lastAuthorCount: Count of papers as last author
 * - sumAuthors: Sum of all author counts (for average calculation)
 * - sumAuthorsNonGc: Sum of author counts excluding "et al." papers
 * - countNonGc: Count of papers excluding "et al." papers
 * - wosHIndex: H-Index from Web of Science (extracted from Lattes citations table)
 * - wosCitations: Total citations count from Web of Science (extracted from Lattes citations table)
 * - scopusHIndex: H-Index from Scopus (extracted from Lattes citations table)
 * - researcherIdLink: Full URL to the WoS ResearcherID profile
 * - orcid: ORCID do pesquisador, so o identificador ("0000-0002-1825-0097"); '' se o curriculo nao o informa
 * - ridHIndex: H-Index directly fetched from ResearcherID profile
 * - ridPublications: Total publication count from ResearcherID profile
 * - ridSumOfTimesCited: Total citations count from ResearcherID profile
 * - ridSumOfTimesCitedWithoutSelf: Citations without self-citations from ResearcherID profile
 * - ridBeamplotPercentile: Beamplot median percentile (decimal) from ResearcherID profile
 * - dateAdded: ISO timestamp of when the CV was saved to DB
 */

window.JCRDBTools = {
    isUnlocked: true,
    autoSave: false,
    // Opcoes globais da extensao (JCRReportUtils.OPCOES_CHAVE), como gravadas.
    opcoesGlobais: null,
    // Ids dos controles do dialogo de opcoes no relatorio. Os de limiar, filtro e
    // rank sao os do antigo bloco "Limiares e Filtros", que o recalculo ja le.
    IDS_OPCOES_RELATORIO: {
        dialogo: 'rep-opcoes-dialogo', abrir: 'btn-report-opcoes',
        high: 'inp-high-jcr', low: 'inp-low-jcr', custom: 'inp-custom-years',
        rank: 'inp-target-author-rank', rotuloRank: 'lbl-auth-first',
        jcr: { high: 'chk-jcr-high', mid: 'chk-jcr-mid', low: 'chk-jcr-low', none: 'chk-jcr-none' },
        cor: { high: 'inp-cor-high', mid: 'inp-cor-mid', low: 'inp-cor-low', none: 'inp-cor-none' },
        autor: { first: 'chk-auth-first', last: 'chk-auth-last', others: 'chk-auth-others', gc: 'chk-auth-gc' },
        periodo: 'rep-periodo', restaurar: 'rep-opcoes-restaurar', lembrar: 'rep-opcoes-lembrar'
    },
    // Estado (recolhido = true) de cada bloco do relatorio, por chave derivada do titulo.
    // E global: vale para todos os relatorios abertos depois, ate mudar de novo.
    reportCollapsed: {},
    // Marcado na ultima exportacao de propostas: incluir ou nao os documentos em HTML.
    exportIncludeHtml: true,
    dbPrintOrientation: 'landscape', // melhor padrão para a tabela larga do banco
    dbKey: 'jcr_cv_database', // chave legada (array único); migrada para chaves por CV
    procKeyPrefix: 'jcr_proc:',
    cvKeyPrefix: 'jcr_cv:',
    settingsKey: 'jcr_private_settings',
    currentCvData: null,
    sortConfig: { key: 'name', ascending: true },
    faixaFilter: '',                 // '' = todas as faixas; '-' = propostas sem faixa
    lastArgs: null,
    DB_SCHEMA_VERSION: 2,

    _esc: function(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    },

    // ---------------------------------------------------------------------------
    // Reimportar uma proposta nao pode apagar o que foi ajustado a mao. O editor da
    // equipe deixa marcas no registro e a extracao as respeita:
    //   manual: true   -> membro acrescentado a mao (a extracao nunca o traz)
    //   editado: true  -> membro corrigido a mao (a versao do usuario vence)
    //   removedMembers -> membros apagados a mao (a extracao nao os traz de volta);
    //                     guarda o nome e, se o membro tinha, o ID Lattes
    //
    // O ID Lattes e o identificador principal do membro: com ID dos dois lados, so ele
    // decide quem e quem. O nome so vale quando falta o ID de um dos lados.
    // ---------------------------------------------------------------------------
    _chaveMembro: function (nome) {
        return String(nome || '').trim().toLowerCase();
    },

    _idLattesValido: function (v) {
        const id = String(v || '').trim();
        return /^\d{16}$/.test(id) ? id : '';
    },

    // Junta a equipe recem-extraida com a que ja estava no banco.
    mesclarEquipe: function (extraidos, existentes, removidos) {
        const novos = Array.isArray(extraidos) ? extraidos.filter(m => m && m.name) : [];
        const antigos = Array.isArray(existentes) ? existentes.filter(m => m && m.name) : [];
        // removedMembers mistura nomes e IDs Lattes (16 digitos): um nunca e o outro
        const apagados = new Set((Array.isArray(removidos) ? removidos : []).map(n => this._chaveMembro(n)));
        const idDe = (m) => this._idLattesValido(m.lattesId);
        const apagado = (m) => apagados.has(this._chaveMembro(m.name)) || (idDe(m) !== '' && apagados.has(idDe(m)));

        // O membro ja conhecido que corresponde a um extraido: o do mesmo ID; senao o
        // do mesmo nome, desde que os IDs nao se contradigam. A versao corrigida a mao
        // vale mesmo com ID diferente: quem corrigiu o ID foi o usuario.
        const antigoDe = (m) => {
            const id = idDe(m);
            if (id) {
                const porId = antigos.find(a => idDe(a) === id);
                if (porId) return porId;
            }
            const k = this._chaveMembro(m.name);
            return antigos.find(a => this._chaveMembro(a.name) === k &&
                (!id || !idDe(a) || a.editado)) || null;
        };

        const resultado = [];
        const usados = new Set();   // antigos ja colocados
        const vistos = new Set();   // extraidos repetidos (mesmo ID, ou mesmo nome sem ID)

        novos.forEach(m => {
            if (apagado(m)) return;                   // o usuario apagou: nao volta
            const marca = idDe(m) ? 'id:' + idDe(m) : 'nm:' + this._chaveMembro(m.name);
            if (vistos.has(marca)) return;            // repetido na extracao entra uma vez
            vistos.add(marca);
            const antigo = antigoDe(m);
            if (antigo && usados.has(antigo)) return; // outro extraido ja ocupou esse membro
            if (antigo) usados.add(antigo);
            if (antigo && apagado(antigo)) return;
            // corrigido a mao vence a extracao; senao entra o dado novo
            resultado.push((antigo && antigo.editado) ? antigo : m);
        });

        // acrescentados ou corrigidos a mao que a extracao nao trouxe continuam na lista
        antigos.forEach(m => {
            if (usados.has(m) || apagado(m)) return;
            if (m.manual || m.editado) { usados.add(m); resultado.push(m); }
        });

        return resultado;
    },

    // Junta as copias de CV da mesma pessoa numa so. Vence a versao mais nova
    // (dateAdded), exceto que um CV completo sempre vence o esqueleto que a importacao
    // da proposta cria (so nome, bolsa e formacao): senao um esqueleto recente apagaria
    // as publicacoes. Do perdedor so entram os campos que o vencedor nao tem, e os IDs
    // de grupo (customId) se somam.
    _mesclarVersoesCv: function (registros) {
        const lista = (Array.isArray(registros) ? registros : []).filter(cv => cv && typeof cv === 'object');
        if (lista.length === 0) return null;
        const data = (cv) => { const t = Date.parse(cv.dateAdded || ''); return isNaN(t) ? 0 : t; };
        const completo = (cv) => this.isFullCv(cv) ? 1 : 0;
        const ordem = lista.slice().sort((a, b) => (completo(b) - completo(a)) || (data(b) - data(a)));
        const vazio = (v) => v === undefined || v === null || v === '' || v === '-' || (Array.isArray(v) && v.length === 0);

        const r = Object.assign({}, ordem[0]);
        ordem.slice(1).forEach(cv => {
            Object.keys(cv).forEach(k => { if (vazio(r[k]) && !vazio(cv[k])) r[k] = cv[k]; });
        });
        const grupos = [];
        ordem.forEach(cv => String(cv.customId || '').split(',').map(s => s.trim()).filter(Boolean)
            .forEach(g => { if (grupos.indexOf(g) === -1) grupos.push(g); }));
        r.customId = this._idsOrdenados(grupos.join(', '));
        // periodos por ID: os do vencedor prevalecem sobre os das outras copias
        const periodos = Object.assign({}, ...ordem.slice().reverse().map(cv => cv.idPeriodos || {}));
        r.idPeriodos = this._periodosSoDosIds(periodos, r.customId);
        if (Object.keys(r.idPeriodos).length === 0) delete r.idPeriodos;
        if (ordem.some(cv => cv.inGeneralDb === true)) r.inGeneralDb = true;
        return r;
    },

    // Periodos nao-"carreira toda" de um CV, embaixo do campo de ID da tabela do
    // banco: "LAB: 2015–2020". Clicar abre o dialogo para mudar.
    _periodosDoCvHTML: function (cv) {
        const ids = String((cv && cv.customId) || '').split(',').map(s => s.trim()).filter(Boolean);
        return ids.map(id => {
            const p = this._periodoNoGrupo(cv, id);
            if (!p) return '';
            return `<a href="javascript:void(0)" class="custom-id-periodo" data-id="${this._esc(id)}" title="Período de participação no grupo ${this._esc(id)} (clique para mudar)" style="display: inline-block; margin: 2px 4px 0 0; font-size: 0.8em; color: #0D47A1; background: #E3F2FD; border-radius: 8px; padding: 0 6px; text-decoration: none; white-space: nowrap;">${this._esc(id)}: ${this._esc(this._textoPeriodoNoGrupo(p))}</a>`;
        }).join('');
    },

    // Pergunta o periodo de participacao num grupo ao atribuir um ID a UM CV. Cada ponta
    // tem duas opcoes: o inicio e "desde o inicio da carreira" ou "a partir de <ano>";
    // o fim e "ate hoje" ou "ate <ano>". Abre com a carreira toda marcada (a menos que
    // ja haja um periodo) e o OK em foco: Enter aceita o caso comum. Digitar um ano
    // marca a opcao dele. Resolve com o periodo ({inicio, fim}, null na ponta aberta),
    // ou null para a carreira toda (Esc e clicar fora tambem).
    _perguntarPeriodoNoGrupo: function (janela, id, atual) {
        const doc = janela.document;
        const anoAtual = new Date().getFullYear();
        const temIni = !!(atual && atual.inicio !== null), temFim = !!(atual && atual.fim !== null);
        return new Promise((resolve) => {
            const fundo = doc.createElement('div');
            fundo.style.cssText = 'position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,0.35); display: flex; align-items: center; justify-content: center; font-family: inherit;';
            const linha = 'display: flex; align-items: center; gap: 6px; cursor: pointer; margin: 3px 0; white-space: nowrap;';
            const ano = 'width: 72px; padding: 3px;';
            fundo.innerHTML = `
                <form style="background: #fff; color: #333; border-radius: 8px; padding: 16px 18px; width: min(400px, 92vw); box-shadow: 0 8px 30px rgba(0,0,0,0.3); font-size: 14px;">
                    <h3 style="margin: 0 0 4px; font-size: 1.05em; color: #1565C0;">Período no grupo ${this._esc(id)}</h3>
                    <div style="color: #777; font-size: 0.85em; margin-bottom: 12px;">O relatório do grupo conta só a produção deste pesquisador dentro do período.</div>
                    <div style="display: grid; grid-template-columns: 1fr; gap: 8px;">
                        <fieldset style="border: 1px solid #E3F2FD; border-radius: 4px; padding: 6px 10px; margin: 0;">
                            <legend style="color: #1565C0; font-size: 0.85em; padding: 0 4px;">Início</legend>
                            <label style="${linha}"><input type="radio" name="jcr-periodo-ini" data-campo="iniCarreira"${temIni ? '' : ' checked'}> Desde o início da carreira</label>
                            <label style="${linha}"><input type="radio" name="jcr-periodo-ini" data-campo="iniAno"${temIni ? ' checked' : ''}> A partir de <input type="number" data-campo="inicio" min="1900" max="${anoAtual + 1}" placeholder="ano" value="${temIni ? atual.inicio : ''}" style="${ano}"></label>
                        </fieldset>
                        <fieldset style="border: 1px solid #E3F2FD; border-radius: 4px; padding: 6px 10px; margin: 0;">
                            <legend style="color: #1565C0; font-size: 0.85em; padding: 0 4px;">Fim</legend>
                            <label style="${linha}"><input type="radio" name="jcr-periodo-fim" data-campo="fimHoje"${temFim ? '' : ' checked'}> Até hoje</label>
                            <label style="${linha}"><input type="radio" name="jcr-periodo-fim" data-campo="fimAno"${temFim ? ' checked' : ''}> Até <input type="number" data-campo="fim" min="1900" max="${anoAtual + 1}" placeholder="ano" value="${temFim ? atual.fim : ''}" style="${ano}"></label>
                        </fieldset>
                    </div>
                    <div data-campo="resumo" style="color: #0D47A1; font-size: 0.9em; margin-top: 10px; font-weight: bold;"></div>
                    <div data-campo="erro" style="color: #C62828; font-size: 0.85em; margin-top: 4px; min-height: 1em;"></div>
                    <div style="display: flex; justify-content: flex-end; margin-top: 8px;">
                        <button type="submit" data-campo="ok" style="padding: 6px 22px; border: none; background: #1565C0; color: #fff; border-radius: 4px; cursor: pointer; font-weight: bold;">OK</button>
                    </div>
                </form>`;
            doc.body.appendChild(fundo);
            const campo = (n) => fundo.querySelector(`[data-campo="${n}"]`);
            const iniAno = campo('iniAno'), fimAno = campo('fimAno'), ini = campo('inicio'), fim = campo('fim');
            const erro = campo('erro'), resumo = campo('resumo');
            // o periodo que esta marcado agora (anos invalidos viram ponta aberta)
            const lido = () => {
                const a = iniAno.checked ? parseInt(ini.value, 10) : NaN;
                const b = fimAno.checked ? parseInt(fim.value, 10) : NaN;
                return { inicio: isNaN(a) ? null : a, fim: isNaN(b) ? null : b };
            };
            const ajustar = () => {
                erro.textContent = '';
                const p = lido();
                resumo.textContent = (p.inicio === null && p.fim === null) ? 'Toda a carreira' : this._textoPeriodoNoGrupo(p).replace(/^./, c => c.toUpperCase());
            };
            ajustar();
            // digitar (ou clicar) no ano marca a opcao dele; escolher a opcao leva ao ano
            [[ini, iniAno], [fim, fimAno]].forEach(([caixa, opcao]) => {
                caixa.addEventListener('focus', () => { opcao.checked = true; ajustar(); });
                caixa.addEventListener('input', () => { opcao.checked = true; ajustar(); });
                opcao.addEventListener('change', () => { if (opcao.checked) caixa.focus(); });
            });
            fundo.querySelectorAll('input[type="radio"]').forEach(r => r.addEventListener('change', ajustar));
            const terminar = (valor) => {
                doc.removeEventListener('keydown', aoTeclar, true);
                fundo.remove();
                resolve(valor);
            };
            const aoTeclar = (e) => { if (e.key === 'Escape') { e.preventDefault(); terminar(null); } };
            doc.addEventListener('keydown', aoTeclar, true);
            fundo.addEventListener('click', (e) => { if (e.target === fundo) terminar(null); });
            fundo.querySelector('form').addEventListener('submit', (e) => {
                e.preventDefault();
                const p = lido();
                if (iniAno.checked && p.inicio === null) { erro.textContent = 'Informe o ano de início, ou marque o início da carreira.'; ini.focus(); return; }
                if (fimAno.checked && p.fim === null) { erro.textContent = 'Informe o ano final, ou marque "Até hoje".'; fim.focus(); return; }
                if (p.inicio !== null && p.fim !== null && p.fim < p.inicio) { erro.textContent = 'O fim vem antes do início.'; fim.focus(); return; }
                terminar((p.inicio === null && p.fim === null) ? null : p);
            });
            campo('ok').focus();
        });
    },

    // ---- Periodo de um pesquisador num grupo (ID) ----
    // cv.idPeriodos = { 'GRUPO': { inicio: 2015, fim: 2020 } }. Sem entrada para o ID
    // e a carreira toda, que e quase sempre o caso; por isso o campo so existe para
    // quem participou do grupo por um tempo. fim null = ate hoje; inicio null = desde
    // sempre. O relatorio do grupo conta, desse pesquisador, so o que cai no periodo.
    _periodoNoGrupo: function (cv, id) {
        const p = cv && cv.idPeriodos && cv.idPeriodos[id];
        if (!p) return null;
        const ini = parseInt(p.inicio, 10), fim = parseInt(p.fim, 10);
        const r = { inicio: isNaN(ini) ? null : ini, fim: isNaN(fim) ? null : fim };
        if (r.inicio !== null && r.fim !== null && r.fim < r.inicio) [r.inicio, r.fim] = [r.fim, r.inicio];
        return (r.inicio === null && r.fim === null) ? null : r;
    },

    // "2015–2020", "desde 2015", "até 2020"; '' para a carreira toda.
    _textoPeriodoNoGrupo: function (p) {
        if (!p) return '';
        if (p.inicio !== null && p.fim !== null) return `${p.inicio}–${p.fim}`;
        return p.inicio !== null ? `desde ${p.inicio}` : `até ${p.fim}`;
    },

    // IDs de grupo de um CV sempre em ordem alfabetica e sem repeticao ("A, B, C"),
    // seja qual for a ordem em que foram atribuidos. Aplicado ao gravar (saveCVs) e
    // ao mostrar, para registros antigos.
    _idsOrdenados: function (customId) {
        const ids = String(customId || '').split(',').map(s => s.trim()).filter(Boolean);
        return [...new Set(ids)].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true })).join(', ');
    },

    // So os periodos de IDs que o CV ainda tem (um ID tirado leva o periodo junto).
    _periodosSoDosIds: function (periodos, customId) {
        const ids = String(customId || '').split(',').map(s => s.trim()).filter(Boolean);
        const r = {};
        Object.keys(periodos || {}).forEach(k => { if (ids.includes(k) && periodos[k]) r[k] = periodos[k]; });
        return r;
    },

    // IDs de grupo de um conjunto de CVs, para o dialogo de limpar IDs: cada ID com
    // quantos CVs do conjunto o tem; todos = todos os CVs o tem.
    _idsDoConjunto: function (cvs) {
        const lista = Array.isArray(cvs) ? cvs : [];
        const conta = new Map();
        lista.forEach(cv => {
            new Set(String(cv && cv.customId || '').split(',').map(s => s.trim()).filter(Boolean))
                .forEach(id => conta.set(id, (conta.get(id) || 0) + 1));
        });
        return [...conta.keys()]
            .sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true }))
            .map(id => ({ id, quantos: conta.get(id), todos: conta.get(id) === lista.length }));
    },

    // Tira do CV os IDs de `remover` (e os periodos deles). Devolve true se mudou algo.
    _removerIdsDoCv: function (cv, remover) {
        if (!cv) return false;
        const tirar = new Set((Array.isArray(remover) ? remover : []).map(s => String(s).trim()));
        const atuais = String(cv.customId || '').split(',').map(s => s.trim()).filter(Boolean);
        const ficam = atuais.filter(id => !tirar.has(id));
        if (ficam.length === atuais.length) return false;
        cv.customId = ficam.join(', ');
        const periodos = this._periodosSoDosIds(cv.idPeriodos, cv.customId);
        if (Object.keys(periodos).length) cv.idPeriodos = periodos; else delete cv.idPeriodos;
        return true;
    },

    // O CV como o grupo `id` o ve: sem periodo, o proprio CV; com periodo, uma copia
    // so com artigos, patentes, eventos e orientacoes concluidas dentro dele. Itens
    // sem ano ficam de fora (nao da para saber se caem no periodo), e as orientacoes
    // em andamento so contam se a participacao vai ate hoje. Indice H e citacoes
    // declaradas continuam os da carreira, como no resto do relatorio.
    _cvNoPeriodoDoGrupo: function (cv, id, anoAtual) {
        const p = this._periodoNoGrupo(cv, id);
        if (!p) return cv;
        const atual = Number(anoAtual) || new Date().getFullYear();
        const dentro = (ano) => {
            const y = parseInt(ano, 10);
            return !isNaN(y) && (p.inicio === null || y >= p.inicio) && (p.fim === null || y <= p.fim);
        };
        const ativoHoje = p.fim === null || p.fim >= atual;
        const filtra = (lista) => Array.isArray(lista) ? lista.filter(x => x && dentro(x.year)) : lista;
        const sup = cv.supervisions || {};
        const concluded = {};
        Object.keys(sup.concluded || {}).forEach(k => {
            const v = sup.concluded[k];
            concluded[k] = Array.isArray(v) ? v.filter(dentro) : v;
        });
        const raw = Array.isArray(sup.raw)
            ? sup.raw.filter(s => s && (/andamento/i.test(String(s.status || '')) ? ativoHoje : dentro(s.year)))
            : sup.raw;
        return Object.assign({}, cv, {
            publications: filtra(cv.publications || []),
            rawPatents: filtra(cv.rawPatents),
            rawEvents: filtra(cv.rawEvents),
            supervisions: Object.assign({}, sup, { raw, concluded, inCourse: ativoHoje ? (sup.inCourse || {}) : {} }),
            _periodoNoGrupo: p
        });
    },

    // Ajuste manual: um membro recebeu o ID Lattes `lattesId`. O ID passa a ser o
    // identificador dele, e as copias de CV da pessoa viram uma so:
    //   - o CV que ja existe com esse ID (banco geral ou base do piccTools);
    //   - os registros SEM ID com o nome do membro (identico, ignorando caixa e
    //     acentos), como o esqueleto que a importacao da proposta cria.
    // Registros com OUTRO ID nao entram: sao de outra pessoa. O resultado mora em
    // jcr_picc_cv:id:<ID>, a casa dos CVs de membros de propostas (o mesmo que
    // saveCurrentCV faz), e continua no banco geral se uma das copias estava la.
    unificarCvPorLattesId: async function (nomes, lattesId) {
        const id = this._idLattesValido(lattesId);
        if (!id || !chrome.runtime?.id) return null;
        const nomesNorm = (Array.isArray(nomes) ? nomes : [nomes]).map(n => this.normalizeName(n)).filter(Boolean);

        const items = await new Promise(res => chrome.storage.local.get(null, r => res(r || {})));
        const piccPrefix = this.piccCvPrefix || 'jcr_picc_cv:';
        const cvPrefix = this.cvKeyPrefix || 'jcr_cv:';
        const fontes = [];
        Object.keys(items).forEach(k => {
            if (!k.startsWith(piccPrefix) && !k.startsWith(cvPrefix)) return;
            const cv = items[k];
            if (!cv || typeof cv !== 'object' || cv.isProcesso || cv.processId) return;
            const idCv = String(cv.lattesId || '').trim();
            if (idCv === id || (!idCv && nomesNorm.indexOf(this.normalizeName(cv.name)) !== -1)) {
                fontes.push({ k, cv });
            }
        });
        if (fontes.length === 0) return null;

        const unico = this._mesclarVersoesCv(fontes.map(f => f.cv));
        unico.lattesId = id;
        // cvLink gravado fica no formato antigo: e identificador (ver JCRReportUtils.urlCurriculo)
        if (!unico.cvLink) unico.cvLink = 'http://lattes.cnpq.br/' + id;
        if (fontes.some(f => f.k.startsWith(cvPrefix))) unico.inGeneralDb = true;
        const destino = this._piccCvStorageKey(unico);
        const remover = fontes.map(f => f.k).filter(k => k !== destino);

        await new Promise((resolve, reject) => chrome.storage.local.set({ [destino]: unico }, () =>
            chrome.runtime.lastError ? reject(new Error(chrome.runtime.lastError.message)) : resolve()));
        if (remover.length > 0) {
            await new Promise(resolve => chrome.storage.local.remove(remover, () => resolve()));
        }
        return { destino, copias: fontes.length };
    },

    // O mesmo ajuste dentro da proposta: o HTML do CV do membro guardado pelo nome
    // passa para a chave do ID (sem sobrescrever um que ja esteja la), e a marca de
    // "desconsiderado no consolidado" feita pelo nome ou pelo ID antigo passa ao ID novo.
    _migrarMembroParaLattesId: async function (proc, nomes, idAntigo, lattesId) {
        const id = this._idLattesValido(lattesId);
        if (!proc || !id) return;
        const listaNomes = (Array.isArray(nomes) ? nomes : [nomes]).filter(Boolean);

        if (Array.isArray(proc.excludedCvKeys)) {
            const antigas = listaNomes.concat(idAntigo ? [String(idAntigo)] : []);
            if (proc.excludedCvKeys.some(k => antigas.indexOf(k) !== -1)) {
                proc.excludedCvKeys = proc.excludedCvKeys.filter(k => antigas.indexOf(k) === -1);
                if (proc.excludedCvKeys.indexOf(id) === -1) proc.excludedCvKeys.push(id);
            }
        }

        if (!proc.processId || !chrome.runtime?.id) return;
        const blobs = await this.getProcBlobs(proc.processId);
        const chaveId = this._memberCvBlobKey(id, '');
        const chavesNome = listaNomes.map(n => this._memberCvBlobKey('', n)).filter(k => blobs[k] !== undefined);
        if (chavesNome.length === 0) return;
        if (blobs[chaveId] === undefined) blobs[chaveId] = blobs[chavesNome[0]];
        chavesNome.forEach(k => { delete blobs[k]; });
        await new Promise(resolve => chrome.storage.local.set({ [this._procBlobKey(proc.processId)]: blobs }, () => resolve()));
    },

    // O proponente corrigido a mao tambem nao e sobrescrito pela extracao.
    mesclarProponente: function (novo, existente) {
        if (existente && existente.editado) return existente;
        return novo || existente || {};
    },

    // Nº de participantes da proposta: proponente + equipe, sem repetir nomes — a mesma
    // contagem que o relatorio da proposta mostra na tabela de equipe.
    _contarParticipantes: function (proc) {
        if (!proc) return 0;
        const nomes = new Set();
        const chave = (n) => String(n || '').trim().toLowerCase();
        const propNome = chave((proc.proponente && proc.proponente.name) || proc.name);
        if (propNome) nomes.add(propNome);
        (Array.isArray(proc.teamMembers) ? proc.teamMembers : []).forEach(tm => {
            const n = chave(tm && tm.name);
            if (n) nomes.add(n);
        });
        return nomes.size;
    },

    // Nº de pareceres ad hoc da proposta.
    _contarPareceres: function (proc) {
        return (proc && Array.isArray(proc.reviews)) ? proc.reviews.length : 0;
    },

    // Valor de uma coluna. As colunas Equipe e Pareceres sao calculadas na hora, e nao
    // campos do registro: assim nao vao parar no armazenamento nem ficam desatualizadas.
    _valorColuna: function (cv, key) {
        if (!cv) return '';
        if (key === 'teamCount') return this._contarParticipantes(cv);
        if (key === 'reviewCount') return this._contarPareceres(cv);
        // "Ultimo autor" so sai de um CV cuja lista de autores venha inteira (formato
        // antigo do Lattes): nos demais a coluna fica com traco, que nao se confunde
        // com um zero. Ver autoriaConfiavel em report_utils.js.
        if (key === 'lastAuthorCount' &&
            !(window.JCRReportUtils.ULTIMO_AUTOR_ATIVO && window.JCRReportUtils.autoriaConfiavel(cv))) return '—';
        if (key === 'gcCount' &&
            !(window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS && window.JCRReportUtils.autoriaConfiavel(cv))) return '—';
        return cv[key];
    },

    // Faixa da proposta como aparece na tabela: maiuscula, ou '-' quando nao ha
    _faixaDe: function (cv) {
        const f = cv && cv.faixa;
        return (f !== undefined && f !== null && String(f).trim() !== '') ? String(f).trim().toUpperCase() : '-';
    },

    // Identidade de um artigo, para reconhecer o mesmo trabalho em CVs diferentes.
    // Mesma ideia do tools/parse_jcr_backup.py: o DOI manda; sem ele, o titulo
    // normalizado mais o ano. Nao depende de producoes_parser.js porque o relatorio
    // tambem roda na pagina do Lattes, onde aquele script nao e carregado.
    _chaveArtigo: function (pub) {
        if (!pub) return '';
        const doi = this._doiDoArtigo(pub);
        if (doi) return 'doi:' + doi;
        return this._chaveDoTitulo(pub);
    },

    // O DOI de um artigo, em minusculas e sem o endereco na frente ("https://doi.org/",
    // "doi:"): o mesmo DOI aparece escrito das duas formas em curriculos diferentes.
    _doiDoArtigo: function (pub) {
        return String((pub && pub.doi) || '').trim().toLowerCase()
            .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//, '')
            .replace(/^doi:\s*/, '');
    },

    // Titulo normalizado + ano ("tt:..."), a identidade de quem nao tem DOI; '' sem titulo.
    _chaveDoTitulo: function (pub) {
        const titulo = String((pub && (pub.paperTitle || pub.title)) || '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&[a-z#0-9]+;/gi, ' ')
            .replace(/\$\$[\s\S]*?\$\$/g, ' ')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim();
        if (!titulo) return '';
        return 'tt:' + titulo + '|' + (pub.year || '');
    },

    // Identidade dos artigos DENTRO de um conjunto de curriculos, para contar coautoria.
    // A chave isolada (_chaveArtigo) falha quando o mesmo artigo esta com DOI num
    // curriculo e sem DOI no outro (artigo antigo que um dos autores nunca completou):
    // um vira "doi:..." e o outro "tt:...", e a coautoria some. Aqui o conjunto todo e
    // olhado antes: se um titulo+ano aparece com UM unico DOI entre os curriculos, o
    // artigo sem DOI com esse mesmo titulo+ano e aquele artigo e recebe a chave do DOI.
    // Com dois ou mais DOIs para o mesmo titulo+ano (errata, serie com titulo repetido)
    // nao da para saber qual e, e o sem-DOI fica com a chave do titulo. Titulo muito
    // curto ("Preface", "Editorial") nao adota DOI de ninguem.
    // Devolve uma funcao pub -> chave ('' se o artigo nao tem DOI nem titulo).
    _identidadeNoConjunto: function (cvs) {
        const TITULO_MINIMO = 15;   // letras e digitos do titulo normalizado
        const doisDoTitulo = new Map();
        (Array.isArray(cvs) ? cvs : []).forEach(cv => {
            ((cv && Array.isArray(cv.publications)) ? cv.publications : []).forEach(p => {
                const doi = this._doiDoArtigo(p);
                if (!doi) return;
                const t = this._chaveDoTitulo(p);
                if (!t) return;
                if (!doisDoTitulo.has(t)) doisDoTitulo.set(t, new Set());
                doisDoTitulo.get(t).add(doi);
            });
        });
        return (pub) => {
            const doi = this._doiDoArtigo(pub);
            if (doi) return 'doi:' + doi;
            const t = this._chaveDoTitulo(pub);
            if (!t) return '';
            const dois = doisDoTitulo.get(t);
            const tamanho = t.slice(3, t.lastIndexOf('|')).replace(/ /g, '').length;
            if (dois && dois.size === 1 && tamanho >= TITULO_MINIMO) return 'doi:' + dois.values().next().value;
            return t;
        };
    },

    // Conjunto de artigos de um CV, para as intersecoes da matriz de coautoria.
    _artigosDoCv: function (cv) {
        const chaves = new Set();
        const pubs = (cv && Array.isArray(cv.publications)) ? cv.publications : [];
        pubs.forEach(p => {
            const k = this._chaveArtigo(p);
            if (k) chaves.add(k);
        });
        return chaves;
    },

    // Matriz de coautoria de um conjunto de curriculos.
    //   cvs      curriculos a considerar (os incluidos no consolidado)
    //   fichas   {name, lattesId, role, formacao} da equipe da proposta, para o filtro;
    //            lista vazia (relatorio de grupo) = ninguem e filtrado
    //   anos     0 = toda a carreira; N = ultimos N anos
    // Devolve { gente: [{nome, artigos}], m: matriz NxN, maior, pares }.
    // Quem conta como doutor da equipe. Tecnicos e alunos ficam de fora. Titulacao em
    // branco NAO exclui: ela vem do PDF e nem sempre esta preenchida, e perder um
    // pesquisador em silencio e pior do que listar um a mais — e por isso que o
    // pesquisador visitante com ficha incompleta continua entrando.
    //
    // Usada pela matriz de coautoria e pela acao que abre os CVs que faltam no banco:
    // as duas precisam do mesmo recorte de "doutor", e ele nao pode divergir entre elas.
    _ehDoutorDaEquipe: function (ficha) {
        if (!ficha) return true;
        if (/^(t[ée]cnic|aluno|estudante)/i.test(String(ficha.role || '').trim())) return false;
        const formacao = String(ficha.formacao || '').trim();
        if (formacao && !/doutor/i.test(formacao)) return false;
        return true;
    },

    // Aplica os filtros do relatorio (dialogo de opcoes) a uma lista de
    // publicacoes. So decide quem entra — nao desenha nada. Estava dentro de
    // renderCVReport e e o que define TODOS os numeros que aparecem depois: um erro
    // aqui nao da erro, da um relatorio com o total errado.
    //
    // estado espera: highJcr, lowJcr, showHighJcr, showMidJcr, showLowJcr, showNoJcr,
    // showAuthorFirst, showAuthorLast, showAuthorOthers, showAuthorGc e
    // targetAuthorRank.
    _filtrarPublicacoes: function (publications, estado) {
        const lista = Array.isArray(publications) ? publications : [];
        const st = estado || {};
        const rankAlvo = window.JCRReportUtils.rankAlvoEfetivo(st.targetAuthorRank);

        return lista.filter(pub => {
            if (!pub) return false;

            // jif PRIMEIRO, ao contrario de JCRReportUtils.valorJcr: aqui as publicacoes
            // vem do banco, onde extractData grava o fator como jif. impactFactor so
            // aparece em registro salvo por versao antiga, e serve de reserva.
            const bruto = pub.jif !== undefined ? pub.jif : (pub.impactFactor !== undefined ? pub.impactFactor : 0);
            const ifVal = parseFloat(bruto) || 0;

            const faixa = window.JCRReportUtils.faixaDeJcr(ifVal, st.highJcr, st.lowJcr);
            if (faixa === 'high' && !st.showHighJcr) return false;
            if (faixa === 'mid' && !st.showMidJcr) return false;
            if (faixa === 'low' && !st.showLowJcr) return false;
            if (faixa === 'noJcr' && !st.showNoJcr) return false;

            // Com rank alvo 1 vale a marca isFirstAuthor que o leitor ja calculou;
            // para os demais a posicao e comparada direto.
            const ehPrimeiro = rankAlvo === 1
                ? (pub.isFirstAuthor !== undefined ? pub.isFirstAuthor : pub.authorRank === 1)
                : pub.authorRank === rankAlvo;
            // Ultimo autor exige mais de um autor e NAO vale em grande colaboracao,
            // onde o "et al" esconde quem fecha a lista.
            // Duas chaves apagam a categoria inteira, e nos dois casos os artigos
            // contam como "outras posicoes": o interruptor geral
            // (JCRReportUtils.ULTIMO_AUTOR_ATIVO) e, por relatorio,
            // estado.autoriaConfiavel -- num CV lido no Lattes novo a lista de autores
            // vem cortada e nao da para saber quem a fecha.
            const ehUltimo = !(window.JCRReportUtils.ULTIMO_AUTOR_ATIVO && st.autoriaConfiavel) ? false : pub.isLastAuthor !== undefined
                ? pub.isLastAuthor
                : (pub.authorRank === pub.authorCount && !pub.hasEtAl && pub.authorCount > 1);
            const ehGc = window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS && st.autoriaConfiavel && !!pub.hasEtAl;
            // "Outros" e o complemento: quem nao e primeiro, nem ultimo, nem GC.
            const ehOutro = !ehPrimeiro && !ehUltimo && !ehGc;

            if (ehPrimeiro && !st.showAuthorFirst) return false;
            if (ehUltimo && !st.showAuthorLast) return false;
            if (ehOutro && !st.showAuthorOthers) return false;
            if (ehGc && !st.showAuthorGc) return false;

            return true;
        });
    },

    // Quadro Geral da equipe: colunas por categoria e distribuicao por instituicao.
    // So calcula — quem desenha e renderCVReport. Estava dentro dele, misturado ao
    // HTML, e e a conta que ja produziu dois erros silenciosos: o coordenador de fora
    // do total, e "Pesquisador Estrangeiro" somando junto com "Pesquisador".
    //
    // Devolve:
    //   colunas      [{ categoria, quantidade }] na ordem de exibicao
    //   origem       de onde vieram as colunas
    //   total        soma das colunas
    //   totalEquipe  participantes na tabela de equipe
    //   divergente   true quando as duas contas nao batem (aviso ao revisor)
    //   executora    instituicao do coordenador, que e a sede
    //   instituicoes [{ nome, total, cols, ehExecutora }] ja ordenadas
    _quadroDaEquipe: function (quadroGeral, teamMembers, proponenteName) {
        const equipe = Array.isArray(teamMembers) ? teamMembers : [];
        const totalEquipe = equipe.length;
        let colunas = Array.isArray(quadroGeral) ? quadroGeral.filter(q => q && q.categoria) : [];
        let origem = 'PDF da proposta';

        // Sem o quadro do PDF, conta pelas categorias dos membros extraidos.
        if (colunas.length === 0 && totalEquipe > 0) {
            const contagem = {};
            equipe.forEach(m => {
                // aqui a categoria vem em "role" (o proponente entra como
                // "Proponente / Coordenador"); "categoria" fica como alternativa
                const bruto = m && (m.role || m.categoria);
                const cat = bruto ? String(bruto).trim() : 'Sem categoria';
                contagem[cat] = (contagem[cat] || 0) + 1;
            });
            colunas = Object.keys(contagem).sort().map(c => ({ categoria: c, quantidade: contagem[c] }));
            origem = 'calculado a partir da equipe extraída';
        }

        // O Quadro Geral do PDF conta so a equipe: o coordenador nao aparece como
        // categoria e a soma ficava uma pessoa abaixo do total de participantes.
        // Acrescentamos a coluna dele, a menos que o quadro ja o inclua (categoria
        // propria, ou soma que ja bate com o total da equipe).
        if (colunas.length > 0 && proponenteName) {
            const temCoordenador = colunas.some(q => this._ordemCategoria(q.categoria) === 0);
            const soma = colunas.reduce((s, q) => s + (Number(q.quantidade) || 0), 0);
            if (!temCoordenador && soma !== totalEquipe) {
                colunas = colunas.concat([{ categoria: 'Coordenador', quantidade: 1 }]);
            }
        }

        colunas = colunas.slice().sort((a, b) => {
            const d = this._ordemCategoria(a.categoria) - this._ordemCategoria(b.categoria);
            return d !== 0 ? d : String(a.categoria).localeCompare(String(b.categoria), 'pt-BR');
        });

        const total = colunas.reduce((s, q) => s + (Number(q.quantidade) || 0), 0);

        // Casa a categoria do membro com uma coluna: primeiro pelo nome, depois pela
        // familia (Pesquisador/Pesquisadores caem na mesma), e so quando ela identifica
        // uma coluna sozinha — senao o membro fica fora das colunas, mas conta no total.
        const info = colunas.map((q, i) => ({ i, chave: this._chaveCategoria(q.categoria), familia: this._ordemCategoria(q.categoria) }));
        const colunaDoMembro = (m) => {
            const bruto = (m && (m.role || m.categoria)) || '';
            const exata = info.find(x => x.chave === this._chaveCategoria(bruto));
            if (exata) return exata.i;
            const mesmos = info.filter(x => x.familia === this._ordemCategoria(bruto));
            return mesmos.length === 1 ? mesmos[0].i : -1;
        };

        // A sede e a instituicao do COORDENADOR, e nao o campo instituicaoExecutora da
        // proposta. Os dois saem de blocos diferentes do PDF, com formatos diferentes
        // ("Nome - SIGLA, UF, Brasil" no bloco INSTITUICOES ENVOLVIDAS contra
        // "Nome / Departamento-SIGLA-UF-Brasil-" na tabela de equipe): em 11 propostas
        // de amostra, nenhuma casava por cadeia exata. Pelo coordenador a marcacao e
        // exata por construcao, porque e a mesma cadeia que agrupou a linha dele.
        const coord = equipe.find(m => m && m.srcIdx === -1);
        const executora = coord ? (String(coord.instituicao || '').trim() || '-') : '';

        // Agrupa por cadeia EXATA: os nomes chegam do PDF em grafias diversas (com e
        // sem departamento, sigla, acentuacao irregular) e casa-las automaticamente
        // erra mais do que acerta. Para unir duas grafias, o revisor corrige o nome
        // pelo lapis da tabela de equipe.
        const porInstituicao = new Map();
        equipe.forEach(m => {
            const nome = String((m && m.instituicao) || '').trim() || '-';
            if (!porInstituicao.has(nome)) {
                porInstituicao.set(nome, { total: 0, cols: new Array(colunas.length).fill(0) });
            }
            const reg = porInstituicao.get(nome);
            reg.total++;
            const ci = colunaDoMembro(m);
            if (ci >= 0) reg.cols[ci]++;
        });

        const instituicoes = [...porInstituicao.entries()]
            .sort((a, b) => {
                const ea = !!executora && a[0] === executora;
                const eb = !!executora && b[0] === executora;
                if (ea !== eb) return ea ? -1 : 1;              // a do coordenador no topo
                if (b[1].total !== a[1].total) return b[1].total - a[1].total;
                return String(a[0]).localeCompare(String(b[0]), 'pt-BR');
            })
            .map(([nome, reg]) => ({ nome, total: reg.total, cols: reg.cols, ehExecutora: !!executora && nome === executora }));

        return {
            colunas, origem, total, totalEquipe,
            divergente: totalEquipe > 0 && total !== totalEquipe,
            executora, instituicoes
        };
    },

    // Chave de comparacao de categoria: sem acento, minuscula, sem espacos nas pontas.
    _chaveCategoria: function (c) {
        return String(c || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    },

    // Ordem fixa das colunas do Quadro Geral: proponente, pesquisador, colaborador,
    // pesquisador estrangeiro, tecnico, [nao previstas] e Aluno sempre por ultimo.
    // "estrangeir" e testado antes de "pesquisador" porque "Pesquisador Estrangeiro"
    // casa com os dois, e ele tem coluna propria.
    _ordemCategoria: function (cat) {
        const c = this._chaveCategoria(cat);
        if (c.startsWith('proponente') || c.startsWith('coordenador')) return 0;
        if (c.includes('estrangeir')) return 3;
        if (c.startsWith('tecnic')) return 4;
        if (c.startsWith('aluno')) return 6;
        if (c.startsWith('colaborador')) return 2;
        if (c.startsWith('pesquisador')) return 1;
        return 5;
    },

    // Indicadores de um membro para a tabela "Membros do Grupo". Tudo que depende do
    // periodo e contado a partir dos itens com ano (artigos, orientacoes concluidas,
    // patentes); indice H e citacoes WoS sao SEMPRE da carreira inteira, como estao
    // no CV — um indice H "do periodo" nao seria o numero que o revisor conhece.
    //
    // O periodo segue JCRReportUtils.inicioDoPeriodo, como todas as listas: entram os
    // anos >= anoAtual - anos (0 = so o ano corrente) e null e a carreira toda. Item
    // sem ano so entra quando o periodo e a carreira toda.
    _indicadoresMembro: function (cv, anos, anoAtual, alto, baixo) {
        const c = cv || {};
        const corte = window.JCRReportUtils.inicioDoPeriodo(anos, anoAtual);
        const noPeriodo = (ano) => {
            if (corte === null) return true;
            const y = parseInt(ano, 10);
            return !isNaN(y) && y >= corte;
        };
        const RU = window.JCRReportUtils;

        const r = { artigos: 0, high: 0, mid: 0, low: 0, noJcr: 0, somaJcr: 0, mediaJcr: 0,
                    doutorados: 0, mestrados: 0, patentes: 0, hWos: 0, citacoesWos: 0 };

        const pubs = Array.isArray(c.publications) ? c.publications : [];
        let comJcr = 0;
        pubs.forEach(p => {
            if (!p || !noPeriodo(p.year)) return;
            r.artigos++;
            const valor = RU.valorJcr(p);
            const faixa = RU.faixaDeJcr(valor, alto, baixo);
            r[faixa]++;
            if (faixa !== 'noJcr') { r.somaJcr += parseFloat(valor); comJcr++; }
        });
        r.mediaJcr = comJcr > 0 ? r.somaJcr / comJcr : 0;

        // concluded guarda, por categoria, a lista dos anos de conclusao
        const concluidas = (c.supervisions && c.supervisions.concluded) || null;
        const contarOrientacoes = (categoria, totalGuardado) => {
            const anosLista = concluidas && concluidas[categoria];
            if (Array.isArray(anosLista)) return anosLista.filter(noPeriodo).length;
            return corte === null ? (Number(totalGuardado) || 0) : 0;
        };
        r.doutorados = contarOrientacoes('Tese de doutorado', c.totalPhdOrientations);
        r.mestrados = contarOrientacoes('Dissertação de mestrado', c.totalMscOrientations);

        if (Array.isArray(c.rawPatents)) {
            r.patentes = c.rawPatents.filter(p => p && noPeriodo(p.year)).length;
        } else if (corte === null) {
            r.patentes = Number(c.totalPatents) || 0;
        }

        // Os valores guardados vem do mesmo calculo (citacoes por artigo no Lattes);
        // so registros antigos sem o campo precisam do recalculo.
        const citacoes = pubs.map(p => Number(p && p.wosCitations) || 0).filter(n => n > 0);
        if (c.wosHIndex !== undefined && c.wosHIndex !== '' && !isNaN(Number(c.wosHIndex))) {
            r.hWos = Number(c.wosHIndex);
        } else {
            citacoes.slice().sort((a, b) => b - a).forEach((n, i) => { if (n >= i + 1) r.hWos = i + 1; });
        }
        if (c.wosCitations !== undefined && c.wosCitations !== '' && !isNaN(Number(c.wosCitations))) {
            r.citacoesWos = Number(c.wosCitations);
        } else {
            r.citacoesWos = citacoes.reduce((s, n) => s + n, 0);
        }
        return r;
    },

    // Colunas da tabela "Membros do Grupo", na ordem em que aparecem. Compartilhado
    // pela tela, pela planilha e pela ordenacao. `grupo` separa o que muda com o
    // filtro de anos ('periodo') do que e sempre da carreira inteira ('carreira') e
    // do dado do registro ('registro'); `tipo` decide como a coluna e ordenada.
    _colunasMembros: function (alto, baixo) {
        return [
            { chave: 'nome', rotulo: 'Nome', titulo: 'Nome do Pesquisador (link para o Lattes)', grupo: '', tipo: 'texto' },
            { chave: 'bolsa', rotulo: 'Bolsa', titulo: 'Bolsa e Nível', grupo: '', tipo: 'texto' },
            { chave: 'titulacao', rotulo: 'Doutorado', titulo: 'Ano de obtenção do doutorado. Sem doutorado, o ano da maior titulação seguido do nível: (M) mestrado, (E) especialização, (G) graduação. Lido de "Formação acadêmica/titulação" ao salvar o CV.', grupo: '', tipo: 'texto' },
            { chave: 'artigos', rotulo: 'Artigos', titulo: 'Artigos completos publicados no período', grupo: 'periodo', tipo: 'num' },
            { chave: 'high', rotulo: `Alto (≥${alto})`, titulo: `Artigos com JCR ≥ ${alto}`, grupo: 'periodo', tipo: 'num', faixa: 'high' },
            { chave: 'mid', rotulo: `Médio (${baixo}–${alto})`, titulo: `Artigos com ${baixo} ≤ JCR < ${alto}`, grupo: 'periodo', tipo: 'num', faixa: 'mid' },
            { chave: 'low', rotulo: `Baixo (<${baixo})`, titulo: `Artigos com JCR < ${baixo}`, grupo: 'periodo', tipo: 'num', faixa: 'low' },
            { chave: 'noJcr', rotulo: 'Sem JCR', titulo: 'Artigos sem fator de impacto conhecido', grupo: 'periodo', tipo: 'num', faixa: 'noJcr' },
            { chave: 'somaJcr', rotulo: 'Soma JCR', titulo: 'Soma dos fatores de impacto dos artigos do período', grupo: 'periodo', tipo: 'num', decimais: true },
            { chave: 'mediaJcr', rotulo: 'Média JCR', titulo: 'Média dos fatores de impacto (só artigos com JCR)', grupo: 'periodo', tipo: 'num', decimais: true },
            { chave: 'doutorados', rotulo: 'Doutorado', titulo: 'Orientações de doutorado concluídas no período', grupo: 'periodo', tipo: 'num' },
            { chave: 'mestrados', rotulo: 'Mestrado', titulo: 'Orientações de mestrado concluídas no período', grupo: 'periodo', tipo: 'num' },
            { chave: 'patentes', rotulo: 'Patentes', titulo: 'Patentes e registros no período', grupo: 'periodo', tipo: 'num' },
            { chave: 'hWos', rotulo: 'Índice H WoS', titulo: 'Índice H calculado das citações WoS declaradas no CV Lattes (carreira toda)', grupo: 'carreira', tipo: 'num' },
            { chave: 'citacoesWos', rotulo: 'Citações WoS', titulo: 'Total de citações WoS declaradas no CV Lattes (carreira toda)', grupo: 'carreira', tipo: 'num' },
            { chave: 'atualizado', rotulo: 'Atualizado', titulo: 'Data da última atualização do CV no banco de dados', grupo: 'registro', tipo: 'data' }
        ];
    },

    _rotuloPeriodoMembros: function (anos, anoAtual) {
        const inicio = window.JCRReportUtils.inicioDoPeriodo(anos, anoAtual);
        if (inicio === null) return 'Toda a carreira';
        const atual = Number(anoAtual) || new Date().getFullYear();
        const janela = atual - inicio;
        if (janela === 0) return `Ano atual (${atual})`;
        return `Últimos ${janela} ${janela === 1 ? 'ano' : 'anos'} (${inicio}–${atual})`;
    },

    // Texto do tooltip que explica a conta do periodo: N anos completos mais o ano
    // em curso, que e a mesma janela das outras listas do relatorio.
    _explicacaoPeriodoMembros: function (anos, anoAtual) {
        const fixo = 'Índice H e citações WoS não dependem do período: são sempre da carreira toda.';
        const inicio = window.JCRReportUtils.inicioDoPeriodo(anos, anoAtual);
        if (inicio === null) return `Toda a carreira: entram todos os artigos, orientações e patentes, inclusive os sem ano. ${fixo}`;
        const atual = Number(anoAtual) || new Date().getFullYear();
        const janela = atual - inicio;
        if (janela === 0) return `Só o ano em curso (${atual}): entram os itens com ano ≥ ${inicio}. Itens sem ano ficam de fora. ${fixo}`;
        const completos = janela === 1 ? `1 ano completo (${inicio})` : `${janela} anos completos (${inicio}–${atual - 1})`;
        return `${completos} mais o ano em curso (${atual}): entram os itens com ano ≥ ${inicio}. Itens sem ano ficam de fora. ${fixo}`;
    },

    // Faixas do cabecalho de cima: colunas consecutivas do mesmo grupo viram uma celula.
    _gruposColunasMembros: function (cols, anos, anoAtual) {
        const rotulos = { periodo: this._rotuloPeriodoMembros(anos, anoAtual), carreira: 'Carreira toda', registro: '', '': '' };
        const faixas = [];
        cols.forEach((c, i) => {
            const ult = faixas[faixas.length - 1];
            if (ult && ult.grupo === c.grupo) ult.span++;
            else faixas.push({ grupo: c.grupo, rotulo: rotulos[c.grupo] || '', inicio: i, span: 1 });
        });
        return faixas;
    },

    // Ordem padrao ao clicar numa coluna nova: texto em ordem alfabetica, numeros e
    // datas do maior para o menor (quem mais publicou / o mais recente primeiro).
    _direcaoPadraoMembros: function (tipo) {
        return tipo === 'texto' ? 1 : -1;
    },

    // Linhas da tabela: cada uma leva o CV (para o link e o botao de relatorio) e os
    // valores de todas as colunas. `ordem` = { chave, dir } com dir 1 (crescente) ou
    // -1 (decrescente); sem ordem, ou com chave desconhecida, sai por nome. Valores
    // vazios (bolsa ou data ausente) vao sempre para o fim, e o empate e por nome.
    _linhasMembros: function (membros, anos, anoAtual, alto, baixo, ordem) {
        const cols = this._colunasMembros(alto, baixo);
        const col = cols.find(c => ordem && c.chave === ordem.chave) || cols[0];
        const dir = ordem && col.chave === ordem.chave && Number(ordem.dir) === -1 ? -1 : 1;
        const porNome = (a, b) => a.ind.nome.localeCompare(b.ind.nome, 'pt', { sensitivity: 'base' });
        const vazio = (v) => v === '' || v === null || v === undefined;

        const linhas = (Array.isArray(membros) ? membros : []).map(cv => {
            const c = cv || {};
            const ind = this._indicadoresMembro(c, anos, anoAtual, alto, baixo);
            ind.nome = String(c.name || '');
            ind.bolsa = c.fellowshipString && c.fellowshipString !== '-' ? String(c.fellowshipString) : '';
            ind.titulacao = this._textoTitulacao(c.titulacao);
            const d = c.dateAdded ? new Date(c.dateAdded) : null;
            ind.atualizado = d && !isNaN(d.getTime()) ? d : '';
            return { cv: c, ind };
        });

        return linhas.sort((a, b) => {
            const va = a.ind[col.chave], vb = b.ind[col.chave];
            if (vazio(va) || vazio(vb)) {
                if (vazio(va) && vazio(vb)) return porNome(a, b);
                return vazio(va) ? 1 : -1;
            }
            let cmp;
            if (col.tipo === 'texto') cmp = String(va).localeCompare(String(vb), 'pt', { sensitivity: 'base', numeric: true });
            else if (col.tipo === 'data') cmp = va.getTime() - vb.getTime();
            else cmp = va - vb;
            return (cmp * dir) || porNome(a, b);
        });
    },

    // Mesma tabela como linhas de planilha, na mesma ordem da tela: duas linhas de
    // cabecalho (o grupo e o nome da coluna), depois um membro por linha. A data vai
    // como Date para a planilha grava-la como data de verdade. Alem das colunas da
    // tela, a planilha leva o endereco do CV Lattes numa coluna propria no fim, e o
    // nome tambem vira link para ele.
    _planilhaMembros: function (membros, anos, anoAtual, alto, baixo, ordem) {
        const cols = this._colunasMembros(alto, baixo);
        const grupo = cols.map(() => '');
        this._gruposColunasMembros(cols, anos, anoAtual).forEach(f => { grupo[f.inicio] = f.rotulo; });
        grupo.push('');
        const cabecalho = cols.map(c => c.rotulo).concat(['CV Lattes']);
        const corpo = this._linhasMembros(membros, anos, anoAtual, alto, baixo, ordem).map(({ cv, ind }) => {
            const link = this._linkLattes(cv);
            return cols.map(c => {
                if (c.chave === 'nome' && link) return { texto: ind.nome, link };
                return c.decimais ? Math.round(ind[c.chave] * 100) / 100 : ind[c.chave];
            }).concat([link ? { texto: link, link } : '']);
        });
        return [grupo, cabecalho].concat(corpo);
    },

    // Maior titulacao como sai na tabela de membros: o doutorado so com o ano, os
    // demais niveis com a letra depois ("2014 (M)"). Sem registro, ''.
    _textoTitulacao: function (t) {
        if (!t || !t.ano) return '';
        return t.nivel === 'D' ? String(t.ano) : `${t.ano} (${t.nivel})`;
    },

    // Endereco do CV no Lattes, ou '' sem lattesId valido (16 digitos; qualquer outra
    // coisa no campo nao vira link). O endereco vem de JCRReportUtils.urlCurriculo.
    _linkLattes: function (cv) {
        const id = String((cv && cv.lattesId) || '').trim();
        return /^\d{16}$/.test(id) ? window.JCRReportUtils.urlCurriculo(id) : '';
    },

    // Tabela "Membros do Grupo" em HTML (so o <table>; o cabecalho da secao, com o
    // periodo e o botao de exportar, fica em renderCVReport). Os <th> da segunda
    // linha levam data-membros-ordem: o clique e tratado no listener do relatorio.
    _tabelaMembrosHTML: function (membros, anos, anoAtual, alto, baixo, ordem) {
        const RU = window.JCRReportUtils;
        const COLORS = RU.COLORS;
        const cols = this._colunasMembros(alto, baixo);
        const faixas = this._gruposColunasMembros(cols, anos, anoAtual);
        const fundoFaixa = {
            high: RU.getSoftColor(COLORS.highJcr, 0.85),
            mid: RU.getSoftColor(COLORS.midJcr, 0.85),
            low: RU.getSoftColor(COLORS.lowJcr, 0.85),
            noJcr: '#f5f5f5'
        };
        const FUNDO_CARREIRA = '#FFF8E1';
        const fundoGrupo = (g) => g === 'carreira' ? FUNDO_CARREIRA : COLORS.backgroundHeader;
        const corGrupo = { periodo: '#1565C0', carreira: '#E65100' };
        // linha vertical onde comeca cada grupo, menos no primeiro
        const inicioDeGrupo = new Set(faixas.slice(1).map(f => f.inicio));
        const divisao = (i) => inicioDeGrupo.has(i) ? ' border-left: 1px solid #bbb;' : '';
        const th = 'padding: 6px 8px; font-weight: bold; text-align: center;';
        const ativa = ordem && cols.some(c => c.chave === ordem.chave) ? ordem.chave : 'nome';
        const seta = ativa === (ordem && ordem.chave) && Number(ordem.dir) === -1 ? '▼' : '▲';

        let html = `<table style="width: 100%; border-collapse: collapse; text-align: left; font-family: inherit; font-size: 0.9em;">
            <thead style="position: sticky; top: 0; z-index: 1;">
                <tr>
                    ${faixas.map(f => `<th colspan="${f.span}" style="${th}${divisao(f.inicio)} background-color: ${fundoGrupo(f.grupo)}; color: ${corGrupo[f.grupo] || 'inherit'};"${f.grupo === 'carreira' ? ' title="Não muda com o período"' : (f.grupo === 'periodo' ? ` title="${this._esc(this._explicacaoPeriodoMembros(anos, anoAtual))}"` : '')}>${this._esc(f.rotulo)}</th>`).join('')}
                    <th style="${th} background-color: ${COLORS.backgroundHeader};"></th>
                </tr>
                <tr style="border-bottom: 2px solid ${COLORS.border};">
                    ${cols.map((c, i) => {
                        const fundo = c.faixa ? fundoFaixa[c.faixa] : fundoGrupo(c.grupo);
                        const alinhar = c.chave === 'nome' ? ' text-align: left;' : '';
                        const marca = c.chave === ativa ? ` <span style="font-size: 0.8em;">${seta}</span>` : '';
                        return `<th data-membros-ordem="${c.chave}" title="${this._esc(c.titulo)} — clique para ordenar" style="${th}${alinhar} cursor: pointer; user-select: none; border-bottom: 2px solid #ccc;${divisao(i)} background-color: ${fundo};${c.chave === ativa ? ' text-decoration: underline;' : ''}">${this._esc(c.rotulo)}${marca}</th>`;
                    }).join('')}
                    <th style="${th} border-bottom: 2px solid #ccc; background-color: ${COLORS.backgroundHeader};">Ações</th>
                </tr>
            </thead>
            <tbody>`;

        this._linhasMembros(membros, anos, anoAtual, alto, baixo, ordem).forEach(({ cv, ind }) => {
            const td = 'padding: 6px 8px; border-bottom: 1px solid #eee;';
            const celulas = cols.map((c, i) => {
                const v = ind[c.chave];
                if (c.chave === 'nome') {
                    const lattesLink = this._esc(this._linkLattes(cv)) || '#';
                    // quem participou do grupo so por um tempo mostra o periodo
                    const periodo = cv._periodoNoGrupo ? ` <span style="font-weight: normal; font-size: 0.8em; color: #666; white-space: nowrap;" title="Período no grupo: só a produção deste intervalo entra no relatório">(${this._esc(this._textoPeriodoNoGrupo(cv._periodoNoGrupo))})</span>` : '';
                    return `<td style="${td}"><strong><a href="${lattesLink}" target="_blank" style="color: #1565C0; text-decoration: none;">${this._esc(v)}</a></strong>${periodo}</td>`;
                }
                if (c.tipo === 'texto' || c.tipo === 'data') {
                    const texto = c.tipo === 'data' && v ? v.toLocaleDateString('pt-BR') : v;
                    return `<td style="${td} text-align: center; white-space: nowrap;${divisao(i)}">${texto ? this._esc(texto) : '<span style="color: #bbb;">-</span>'}</td>`;
                }
                const texto = c.decimais ? RU.formatNum(v) : String(v);
                return `<td style="${td} text-align: center;${divisao(i)}${!v ? ' color: #bbb;' : ''}">${texto}</td>`;
            }).join('');
            html += `<tr>${celulas}
                <td style="${td} text-align: center;">
                    <button class="btn btn-view-member-report" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" title="Relatório Individual" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;">📊</button>
                </td>
            </tr>`;
        });
        return html + '</tbody></table>';
    },

    _matrizCoautoria: function (cvs, fichas, anos, anoAtual) {
        const lista = Array.isArray(cvs) ? cvs : [];
        const fichasArr = Array.isArray(fichas) ? fichas : [];

        // Entram os doutores com curriculo no banco; tecnicos e alunos ficam de fora.
        const elegivel = (cv) => {
            if (fichasArr.length === 0) return true;
            const f = fichasArr.find(x => this.cvMatches(cv, x.name, x.lattesId));
            if (!f) return true;
            return this._ehDoutorDaEquipe(f);
        };

        // Mesma regra de periodo das listas (JCRReportUtils.inicioDoPeriodo): null e a
        // carreira toda, que e o padrao do relatorio para a matriz.
        const corte = window.JCRReportUtils.inicioDoPeriodo(anos, anoAtual);

        // a identidade e decidida olhando todos os curriculos do conjunto e a carreira
        // toda (nao so o periodo): quanto mais registros, melhor se resolve o sem-DOI
        const chaveDe = this._identidadeNoConjunto(lista);
        const artigosDe = (cv) => {
            const chaves = new Set();
            const pubs = (cv && Array.isArray(cv.publications)) ? cv.publications : [];
            pubs.forEach(p => {
                if (corte !== null) {
                    const ano = parseInt(p && p.year, 10);
                    if (isNaN(ano) || ano < corte) return;
                }
                const k = chaveDe(p);
                if (k) chaves.add(k);
            });
            return chaves;
        };

        // O coordenador abre a lista: e a partir dele que se le a rede da equipe.
        // Os demais em ordem alfabetica.
        const gente = lista.filter(elegivel)
            .map(cv => {
                const f = fichasArr.find(x => this.cvMatches(cv, x.name, x.lattesId));
                const coordenador = !!(f && /^(proponente|coordenador)/i.test(String(f.role || '').trim()));
                // a instituicao vem da ficha da equipe; o CV do Lattes nao a traz
                const instituicao = String((f && f.instituicao) || '').trim();
                return {
                    nome: cv.name || '(sem nome)',
                    // identifica a linha na reordenacao manual da matriz
                    chave: String(cv.lattesId || '').trim() || (cv.name || ''),
                    artigos: artigosDe(cv),
                    coordenador: coordenador,
                    instituicao: instituicao
                };
            })
            .sort((a, b) => {
                if (a.coordenador !== b.coordenador) return a.coordenador ? -1 : 1;
                return a.nome.localeCompare(b.nome, 'pt-BR');
            });

        const n = gente.length;
        const m = Array.from({ length: n }, () => new Array(n).fill(0));
        let maior = 0, pares = 0;
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                // percorre o menor conjunto: a intersecao custa o tamanho dele
                const a = gente[i].artigos, b = gente[j].artigos;
                const [curto, longo] = a.size <= b.size ? [a, b] : [b, a];
                let comuns = 0;
                curto.forEach(k => { if (longo.has(k)) comuns++; });
                m[i][j] = m[j][i] = comuns;
                if (comuns > 0) { pares++; if (comuns > maior) maior = comuns; }
            }
        }

        // ---- Agrupamento: quem colabora junto fica junto ----
        // Tres passos, todos deterministicos.
        // 1) GRUPOS = comunidades de colaboracao (_comunidades), e nao componentes
        //    conectados: num departamento quase todos se ligam por algum artigo e o
        //    "componente" vira um bloco unico, que nao diz nada. A comunidade junta quem
        //    publica muito mais entre si do que com o resto.
        // 2) Ordem dos grupos: o do coordenador abre (na falta dele, o de maior
        //    colaboracao); cada grupo seguinte e o mais ligado aos ja colocados, e a
        //    sequencia e refinada para aproximar os grupos que mais publicam juntos.
        // 3) Ordem dentro de cada grupo: gulosa a partir do mais central e depois
        //    refinada (_refinarSegmentos) para a soma de (artigos em comum x distancia
        //    na matriz) ser a menor possivel, contando tambem os vinculos com os grupos
        //    vizinhos. Os numeros grandes ficam junto da diagonal e quem faz a ponte
        //    entre dois grupos fica na borda.
        // Quem nao tem coautoria com ninguem vai para um ultimo grupo, em ordem alfabetica.
        // O coordenador fica sempre na primeira linha.
        const somaDe = (i) => m[i].reduce((s, v) => s + v, 0);
        const porNome = (a, b) => gente[a].nome.localeCompare(gente[b].nome, 'pt-BR');
        const com = this._comunidades(m);
        const membros = new Map();
        com.forEach((c, i) => { if (c >= 0) { if (!membros.has(c)) membros.set(c, []); membros.get(c).push(i); } });
        const temCoord = (c) => membros.get(c).some(i => gente[i].coordenador);
        const pesoTotal = (c) => membros.get(c).reduce((s, i) => s + somaDe(i), 0);
        const primeiroNome = (c) => membros.get(c).slice().sort(porNome)[0];
        const entre = (a, b) => { let s = 0; membros.get(a).forEach(i => membros.get(b).forEach(j => { s += m[i][j]; })); return s; };
        // maior valor; no empate, a comunidade de maior colaboracao; depois, o nome
        const escolher = (conjunto, valor) => {
            let melhor = null, mv = -1;
            conjunto.forEach(c => {
                const v = valor(c);
                const ganha = melhor === null || v > mv || (v === mv && (pesoTotal(c) > pesoTotal(melhor)
                    || (pesoTotal(c) === pesoTotal(melhor) && porNome(primeiroNome(c), primeiroNome(melhor)) < 0)));
                if (ganha) { melhor = c; mv = v; }
            });
            return melhor;
        };

        // passo 2: ordem das comunidades
        let ordemC = [];
        const restC = new Set(membros.keys());
        while (restC.size > 0) {
            const c = ordemC.length === 0
                ? escolher(restC, x => (temCoord(x) ? 1 : 0))
                : escolher(restC, x => ordemC.reduce((s2, y) => s2 + entre(x, y), 0));
            restC.delete(c);
            ordemC.push(c);
        }
        if (ordemC.length > 2) {
            const E = ordemC.map(a => ordemC.map(b => (a === b ? 0 : entre(a, b))));
            ordemC = this._refinarOrdem(ordemC.map((_, i) => i), E, temCoord(ordemC[0])).map(i => ordemC[i]);
        }

        // passo 3 (inicio): ordem gulosa dentro de cada comunidade
        const ordemInterna = (lista) => {
            const resto = new Set(lista), feita = [];
            const melhorDe = (valor) => {
                let melhor = -1, mv = -1;
                resto.forEach(i => {
                    const v = valor(i);
                    const ganha = melhor === -1 || v > mv || (v === mv && (somaDe(i) > somaDe(melhor)
                        || (somaDe(i) === somaDe(melhor) && porNome(i, melhor) < 0)));
                    if (ganha) { melhor = i; mv = v; }
                });
                return melhor;
            };
            while (resto.size > 0) {
                const i = feita.length === 0
                    ? melhorDe(x => (gente[x].coordenador ? 1 : 0))
                    : melhorDe(x => feita.reduce((s2, j) => s2 + m[x][j], 0));
                resto.delete(i);
                feita.push(i);
            }
            return feita;
        };

        let ordem = [];
        const grupo = new Array(n).fill(0);
        const segmentos = [];
        let g = 0;
        const abrirGrupo = (lista) => {
            if (lista.length === 0) return;
            g++;
            segmentos.push([ordem.length, ordem.length + lista.length]);
            lista.forEach(i => { grupo[i] = g; ordem.push(i); });
        };
        const isolados = gente.map((_, i) => i).filter(i => com[i] < 0);
        // coordenador sem coautoria com a equipe: ainda assim abre a matriz
        abrirGrupo(isolados.filter(i => gente[i].coordenador));
        ordemC.forEach(c => abrirGrupo(ordemInterna(membros.get(c))));
        const fimDasComunidades = segmentos.length;
        abrirGrupo(isolados.filter(i => !gente[i].coordenador).sort(porNome));

        // passo 3 (fim): refino dentro de cada comunidade (os isolados ficam no alfabeto)
        ordem = this._refinarSegmentos(ordem, segmentos.slice(0, fimDasComunidades), m, n > 0 && gente[ordem[0]].coordenador);

        // aplica a ordem a lista e a matriz
        const genteOrd = ordem.map((idx, pos) => Object.assign({}, gente[idx], { grupo: grupo[idx], primeiroDoGrupo: pos > 0 && grupo[idx] !== grupo[ordem[pos - 1]] }));
        const mOrd = ordem.map(i => ordem.map(j => m[i][j]));

        return { gente: genteOrd, m: mOrd, maior: maior, pares: pares, grupos: g };
    },

    // Comunidades de colaboracao de uma matriz de coautoria (m simetrica, diagonal zero).
    // Aglomeracao gulosa por modularidade (Clauset-Newman-Moore): cada pessoa comeca
    // sozinha e, a cada passo, juntam-se as duas comunidades cuja uniao mais aumenta a
    // modularidade (artigos em comum dentro das comunidades, alem do que se esperaria ao
    // acaso dado o quanto cada um colabora); para quando nenhuma uniao aumenta. E exata
    // o bastante para dezenas ou poucas centenas de pessoas e sempre da o mesmo resultado
    // (empates resolvidos pelo menor indice). Devolve, por pessoa, o id da comunidade;
    // -1 para quem nao tem coautoria com ninguem.
    _comunidades: function (m) {
        const n = m.length;
        const k = m.map(l => l.reduce((s, v) => s + v, 0));
        const W2 = k.reduce((s, v) => s + v, 0);            // 2 x soma dos pesos
        const com = k.map((v, i) => (v > 0 ? i : -1));
        if (W2 === 0) return com;
        const e = new Map(), a = new Map();
        for (let i = 0; i < n; i++) { if (k[i] > 0) { e.set(i, new Map()); a.set(i, k[i]); } }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
            if (m[i][j]) { e.get(i).set(j, m[i][j]); e.get(j).set(i, m[i][j]); }
        }
        for (;;) {
            let melhor = 1e-12, bc = -1, bd = -1;
            e.forEach((vizinhos, c) => {
                vizinhos.forEach((w, d) => {
                    if (d <= c) return;
                    const dq = w / W2 - (a.get(c) * a.get(d)) / (W2 * W2);
                    if (dq > melhor + 1e-12 || (Math.abs(dq - melhor) <= 1e-12 && bc >= 0 && (c < bc || (c === bc && d < bd)))) {
                        melhor = dq; bc = c; bd = d;
                    }
                });
            });
            if (bc < 0) break;
            // une bd em bc
            e.get(bd).forEach((w, x) => {
                if (x === bc) return;
                e.get(bc).set(x, (e.get(bc).get(x) || 0) + w);
                e.get(x).delete(bd);
                e.get(x).set(bc, e.get(bc).get(x));
            });
            e.get(bc).delete(bd);
            e.delete(bd);
            a.set(bc, a.get(bc) + a.get(bd));
            a.delete(bd);
            for (let i = 0; i < n; i++) if (com[i] === bd) com[i] = bc;
        }
        return com;
    },

    // Como _refinarOrdem, mas com a matriz inteira e os grupos presos no lugar: cada
    // pessoa so se move dentro do segmento [inicio, fim) do seu grupo, e o custo conta
    // todos os pares, inclusive os de grupos diferentes. E isso que leva para a borda do
    // grupo quem publica com o grupo vizinho. primeiroFixo: a linha 0 nao se move.
    _refinarSegmentos: function (ordemInicial, segmentos, m, primeiroFixo) {
        const n = ordemInicial.length;
        const LIMITE = 100, VOLTAS = 30;
        let ordem = ordemInicial.slice();
        if (n < 3 || n > LIMITE) return ordem;
        const custo = (o) => {
            let s = 0;
            for (let x = 0; x < n; x++) {
                const linha = m[o[x]];
                for (let y = x + 1; y < n; y++) { const v = linha[o[y]]; if (v) s += v * (y - x); }
            }
            return s;
        };
        let atual = custo(ordem);
        for (let volta = 0; volta < VOLTAS; volta++) {
            let melhorou = false;
            segmentos.forEach(([inicio, fim]) => {
                const piso = (primeiroFixo && inicio === 0) ? 1 : inicio;
                for (let de = piso; de < fim; de++) {
                    let melhorCusto = atual, melhorOrdem = null;
                    for (let para = piso; para < fim; para++) {
                        if (para === de) continue;
                        const tentativa = ordem.slice();
                        const [quem] = tentativa.splice(de, 1);
                        tentativa.splice(para, 0, quem);
                        const c = custo(tentativa);
                        if (c < melhorCusto) { melhorCusto = c; melhorOrdem = tentativa; }
                    }
                    if (melhorOrdem) { ordem = melhorOrdem; atual = melhorCusto; melhorou = true; }
                }
            });
            if (!melhorou) break;
        }
        return ordem;
    },

    // Refina a ordem de um grupo da matriz de coautoria. idx: indices (na matriz m) na
    // ordem atual. Custo de uma ordem = soma, sobre os pares, de m[i][j] x distancia entre
    // as posicoes: quanto menor, mais perto da diagonal ficam os pares que publicam
    // juntos. Busca local por insercao: tira uma pessoa e a recoloca na posicao de menor
    // custo; repete enquanto houver ganho (ou ate o limite de voltas). So aceita ganho
    // estrito e percorre sempre na mesma sequencia, entao o resultado e deterministico.
    // primeiroFixo: a primeira posicao nao se move (o coordenador abre a matriz).
    // Grupos muito grandes ficam com a ordem recebida: o custo do refino cresce com n^4.
    _refinarOrdem: function (idx, m, primeiroFixo) {
        const n = idx.length;
        const LIMITE = 80, VOLTAS = 30;
        if (n < 3 || n > LIMITE) return idx.slice();
        let ordem = idx.slice();
        const custo = (o) => {
            let s = 0;
            for (let a = 0; a < n; a++) {
                const linha = m[o[a]];
                for (let b = a + 1; b < n; b++) { const v = linha[o[b]]; if (v) s += v * (b - a); }
            }
            return s;
        };
        const piso = primeiroFixo ? 1 : 0;
        let atual = custo(ordem);
        for (let volta = 0; volta < VOLTAS; volta++) {
            let melhorou = false;
            for (let de = piso; de < n; de++) {
                let melhorCusto = atual, melhorOrdem = null;
                const semEle = ordem.slice(0, de).concat(ordem.slice(de + 1));
                for (let para = piso; para < n; para++) {
                    if (para === de) continue;
                    const tentativa = semEle.slice(0, para).concat([ordem[de]], semEle.slice(para));
                    const c = custo(tentativa);
                    if (c < melhorCusto) { melhorCusto = c; melhorOrdem = tentativa; }
                }
                if (melhorOrdem) { ordem = melhorOrdem; atual = melhorCusto; melhorou = true; }
            }
            if (!melhorou) break;
        }
        return ordem;
    },

    // Le "Resultado da avaliação" e a justificativa do HTML de uma pagina de parecer.
    //
    // So aceita parecer AD HOC: a pagina de pre-selecao usa exatamente os mesmos ids
    // (listaResultadoContent / listaJustificativaContent), mas com resultado de outra
    // natureza; o titulo da pagina e o que separa as duas. Paginas que nao sao parecer
    // nao tem os blocos e voltam vazias.
    //
    // Usada pela importacao das propostas (picc_content.js). O relatorio nao le mais
    // parecer salvo: o resultado vem da importacao, e parecer sem resultado pede
    // reprocessamento da proposta.
    _lerAvaliacaoParecer: function (htmlText) {
        const vazio = { resultado: '', justificativa: '' };
        if (!htmlText || typeof DOMParser === 'undefined') return vazio;

        let doc = null;
        try { doc = new DOMParser().parseFromString(String(htmlText), 'text/html'); } catch (e) { return vazio; }
        if (!doc) return vazio;

        const elTitulo = doc.querySelector('title');
        if (!/parecer\s*ad[\s-]?hoc/i.test(elTitulo ? String(elTitulo.textContent || '') : '')) return vazio;

        const texto = (el) => el
            ? String(el.textContent || '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
            : '';

        return {
            // o resultado e uma linha so; a justificativa preserva os paragrafos
            resultado: texto(doc.getElementById('listaResultadoContent')).replace(/\s+/g, ' '),
            justificativa: texto(doc.getElementById('listaJustificativaContent'))
        };
    },

    // Traduz o "Resultado da avaliação" de um parecer ad hoc para o que a interface
    // precisa: o texto como veio, a sigla e as cores. Parecer sem resultado — porque a
    // pagina nao era ad hoc, ou nao trazia o bloco, ou foi importado antes desta leitura
    // existir — fica neutro, com o mesmo laranja de sempre.
    _avaliacaoParecer: function (rev) {
        const neutro = { resultado: '', sigla: '', cor: '#F57C00', corClara: '#FFF3E0', corBorda: '#FFE082', corTexto: '#E65100' };
        const resultado = (rev && typeof rev === 'object' && rev.resultado) ? String(rev.resultado).trim() : '';
        if (!resultado) return neutro;
        if (/^n[ãa]o/i.test(resultado)) {
            return { resultado: resultado, sigla: 'NR', cor: '#C62828', corClara: '#FFEBEE', corBorda: '#FFCDD2', corTexto: '#B71C1C' };
        }
        if (/^recomendad/i.test(resultado)) {
            return { resultado: resultado, sigla: 'R', cor: '#2E7D32', corClara: '#E8F5E9', corBorda: '#C8E6C9', corTexto: '#1B5E20' };
        }
        return Object.assign({}, neutro, { resultado: resultado });
    },

    // Chave estavel de um bloco recolhivel do relatorio, derivada do proprio titulo
    // ("Lista de Publicacoes" -> "lista-de-publicacoes"). Assim o estado independe da
    // proposta ou do CV aberto.
    _chaveColapso: function (texto) {
        return String(texto || '')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    },

    // Chave estavel de uma proposta: o numero do processo. Vazia quando nao ha
    // processId, e quem chama trata isso como "sem correspondencia" em vez de
    // arriscar casar registros diferentes.
    _chaveProposta: function (p) {
        return String((p && p.processId) || '');
    },

    // Lista percorrida pelos botoes Anterior/Proxima do relatorio de proposta.
    // Mantem a ordem da tabela e, havendo selecao por checkbox com mais de um item,
    // restringe a navegacao a ela (so se a proposta aberta estiver na selecao).
    _listaNavegacao: function (db, alvo, selecionados) {
        const lista = Array.isArray(db) ? db : [];
        if (!Array.isArray(selecionados) || selecionados.length < 2) return lista;

        const chaveAlvo = this._chaveProposta(alvo);
        if (!chaveAlvo) return lista;

        const chaves = new Set(selecionados.map(sel => this._chaveProposta(sel)).filter(Boolean));
        if (chaves.size < 2) return lista;

        const subconjunto = lista.filter(p => {
            const k = this._chaveProposta(p);
            return k && chaves.has(k);
        });
        if (subconjunto.length < 2) return lista;
        if (!subconjunto.some(p => this._chaveProposta(p) === chaveAlvo)) return lista;

        subconjunto.jcrSelecao = true;   // sinaliza o rotulo "(seleção)" no relatório
        return subconjunto;
    },

    // Escape a value for use inside a CSS [attr="value"] selector
    _cssAttr: function(str) {
        return String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    },

    normalizeName: function (str) {
        if (!str) return '';
        return String(str)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    },

    // Palavras de um nome que servem para comparar pessoas: sem acentos, caixa e
    // pontuacao, sem as particulas (da, de, dos...) e sem o sufixo de geracao no fim
    // (Junior, Filho, Neto...). Iniciais abreviadas ("J.") ficam como uma letra.
    _tokensNome: function (nome) {
        const PARTICULAS = ['da', 'de', 'do', 'das', 'dos', 'e', 'd', 'del', 'della', 'di', 'du', 'van', 'von'];
        const SUFIXOS = ['junior', 'jr', 'filho', 'filha', 'neto', 'neta', 'sobrinho', 'sobrinha'];
        const t = this.normalizeName(nome).split(' ').filter(p => p && PARTICULAS.indexOf(p) === -1);
        while (t.length > 2 && SUFIXOS.indexOf(t[t.length - 1]) !== -1) t.pop();
        return t;
    },

    // Dois nomes podem ser da mesma pessoa? Usado SO quando falta o ID Lattes de um dos
    // lados (equipe lida do PDF, proponente de uma proposta). Aceita o nome identico e
    // o nome com os do meio omitidos ou abreviados: mesmo primeiro e mesmo ultimo nome,
    // com ao menos dois nomes de cada lado ("Maria Silva" ~ "Maria José da Silva").
    //
    // Antes a regra incluia "um nome contem o outro" comparando LETRAS: "ana silva"
    // esta dentro de "luciana silva", e "silva" dentro de qualquer Silva.
    _nomesCompativeis: function (nomeA, nomeB) {
        const n1 = this.normalizeName(nomeA);
        const n2 = this.normalizeName(nomeB);
        if (!n1 || !n2) return false;
        if (n1 === n2) return true;
        const t1 = this._tokensNome(nomeA);
        const t2 = this._tokensNome(nomeB);
        if (t1.length < 2 || t2.length < 2) return false;
        if (t1.join(' ') === t2.join(' ')) return true;
        return t1[0] === t2[0] && t1[t1.length - 1] === t2[t2.length - 1];
    },

    // True se o registro corresponde ao pesquisador (name, lattesId).
    // Quando os dois lados tem ID Lattes, SO o ID decide, nos dois sentidos: IDs
    // diferentes sao pessoas diferentes, por mais parecidos que sejam os nomes. O nome
    // so e usado quando um dos lados nao tem ID, e com a regra de _nomesCompativeis.
    //
    // Para achar UM registro numa lista, use _acharPesquisador, que tambem recusa
    // resultado ambiguo. Para a linha da tabela do banco, use _mesmoRegistro.
    cvMatches: function (cv, name, lattesId, processId = '') {
        if (!cv) return false;
        if (processId && cv.processId && cv.processId === processId) return true;
        const idCv = String(cv.lattesId || '').trim();
        const id = String(lattesId || '').trim();
        if (idCv && id) return idCv === id;
        if (name && cv.name && this._nomesCompativeis(cv.name, name)) return true;
        if (name && cv.processId && String(cv.processId).trim() === String(name).trim()) return true;
        return false;
    },

    // Acha numa lista o registro do pesquisador. O ID Lattes igual vence. Sem ele,
    // aceita o nome compativel (cvMatches) so se houver UM candidato; com varios, fica
    // o unico de nome identico, ou nenhum. Melhor nao achar do que achar a pessoa
    // errada: quem chama isto grava, mescla ou apaga o registro achado.
    // `filtro` restringe a lista antes (ex.: cv => !cv.isProcesso).
    _acharPesquisador: function (lista, name, lattesId, filtro) {
        const arr = (Array.isArray(lista) ? lista : []).filter(cv => cv && (!filtro || filtro(cv)));
        const id = String(lattesId || '').trim();
        if (id) {
            const porId = arr.find(cv => String(cv.lattesId || '').trim() === id);
            if (porId) return porId;
        }
        const candidatos = arr.filter(cv => this.cvMatches(cv, name, lattesId));
        if (candidatos.length <= 1) return candidatos[0] || null;
        const n = this.normalizeName(name);
        const identicos = candidatos.filter(cv => this.normalizeName(cv.name) === n);
        return identicos.length === 1 ? identicos[0] : null;
    },

    // Dois membros da mesma equipe sao a mesma pessoa? Para tirar repetidos de uma
    // lista ja conhecida: IDs decidem quando os dois tem; senao, so nome identico (sem
    // a regra aproximada, que juntaria dois membros diferentes da mesma lista).
    _mesmoMembro: function (a, b) {
        if (!a || !b) return false;
        const ia = String(a.lattesId || '').trim();
        const ib = String(b.lattesId || '').trim();
        if (ia && ib) return ia === ib;
        const na = this.normalizeName(a.name);
        return na !== '' && na === this.normalizeName(b.name);
    },

    // Identifica UMA linha da tabela do banco: o mesmo registro, e nao um parecido.
    // cvMatches aceita nomes aproximados ("Maria Silva" = "Maria José da Silva") e e
    // feito para casar membros de propostas com CVs; usado para editar, limpar ou
    // excluir uma linha, o findIndex pegava o primeiro CV de nome parecido no banco e
    // a acao caia em outra linha. Aqui: processId, senao lattesId, senao nome identico
    // (ignorando caixa e acentos) entre registros sem lattesId.
    _mesmoRegistro: function (cv, name, lattesId, processId) {
        if (!cv) return false;
        const proc = String(processId || '').trim();
        if (proc) return String(cv.processId || '').trim() === proc;
        const id = String(lattesId || '').trim();
        if (id) return String(cv.lattesId || '').trim() === id;
        if (String(cv.lattesId || '').trim()) return false;
        const n = this.normalizeName(name);
        return n !== '' && this.normalizeName(cv.name) === n;
    },

    // Chave de armazenamento individual do CV (preferindo o ID Lattes).
    // Registros de Processo (piccTools) usam a chave jcr_proc:proc:<processId>
    _cvStorageKey: function (cv) {
        if (!cv) return (this.cvKeyPrefix || 'jcr_cv:') + 'unknown';
        if (cv.isProcesso || cv.processId) {
            const procId = String(cv.processId || cv.lattesId || 'proc');
            return (this.procKeyPrefix || 'jcr_proc:') + 'proc:' + procId;
        }
        return (this.cvKeyPrefix || 'jcr_cv:') + (cv.lattesId ? 'id:' + cv.lattesId : 'nm:' + (cv.name || ''));
    },

    piccCvPrefix: 'jcr_picc_cv:',

    // Chave de armazenamento dedicada aos CVs do piccTools
    _piccCvStorageKey: function (cv) {
        if (!cv) return 'jcr_picc_cv:unknown';
        if (cv.lattesId) return this.piccCvPrefix + 'id:' + String(cv.lattesId).trim();
        const name = (cv.name || '').trim().toLowerCase();
        return this.piccCvPrefix + 'nm:' + name;
    },

    // Retorna todos os CVs salvos no banco dedicado do piccTools
    getPiccCVs: function () {
        return new Promise((resolve) => {
            if (!chrome.runtime?.id) { resolve([]); return; }
            chrome.storage.local.get(null, (allItems) => {
                if (chrome.runtime.lastError || !allItems) { resolve([]); return; }
                const list = [];
                Object.keys(allItems).forEach(k => {
                    if (k.startsWith(this.piccCvPrefix || 'jcr_picc_cv:')) {
                        list.push(allItems[k]);
                    }
                });
                resolve(list);
            });
        });
    },

    // Retorna true se o registro de CV possui dados completos analisados (publicações, orientações, estatísticas, etc.)
    // Retorna false se for apenas um registro básico/esqueleto criado ao importar a proposta
    isFullCv: function (cv) {
        if (!cv) return false;
        if (cv.hasFullCv === true) return true;
        if (cv.hasFullCv === false) return false;

        // Avaliação de fallback para registros existentes criados antes da flag hasFullCv:
        if (Array.isArray(cv.publications) && cv.publications.length > 0) return true;
        if (Array.isArray(cv.rawPatents) && cv.rawPatents.length > 0) return true;
        if (Array.isArray(cv.rawEvents) && cv.rawEvents.length > 0) return true;
        if ((cv.totalPapers || 0) > 0 || (cv.papersWithJcr || 0) > 0) return true;
        if ((cv.wosHIndex || 0) > 0 || (cv.wosCitations || 0) > 0) return true;
        if (cv.supervisions && (
            (cv.supervisions.phdCount || 0) > 0 ||
            (cv.supervisions.mscCount || 0) > 0 ||
            (Array.isArray(cv.supervisions.phdCompleted) && cv.supervisions.phdCompleted.length > 0) ||
            (Array.isArray(cv.supervisions.mscCompleted) && cv.supervisions.mscCompleted.length > 0)
        )) return true;
        if ((cv.totalPhdOrientations || 0) > 0 || (cv.totalMscOrientations || 0) > 0) return true;
        if (cv.dateAdded && (cv.publications !== undefined || cv.totalPapers !== undefined)) return true;

        return false;
    },

    // Salva ou atualiza um CV no banco dedicado do piccTools
    savePiccCV: function (cvData) {
        return new Promise((resolve, reject) => {
            if (!chrome.runtime?.id) { resolve(); return; }
            if (!cvData) { resolve(); return; }
            if (this.isFullCv(cvData)) {
                cvData.hasFullCv = true;
            }
            const key = this._piccCvStorageKey(cvData);
            chrome.storage.local.set({ [key]: cvData }, () => {
                if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                else resolve();
            });
        });
    },

    // ---------------------------------------------------------------------------
    // Conteúdos pesados das Propostas (PDF em base64, HTML do CV congelado, HTMLs de
    // pareceres, anexos em base64) ficam FORA do registro da proposta, em chave própria
    // jcr_proc_blob:<processId>. Motivo: getDB() faz chrome.storage.local.get(null) e
    // desserializa tudo; com megabytes de base64 embutidos no registro, toda listagem
    // pagava esse custo. O visualizador carrega esses conteúdos sob demanda.
    // ---------------------------------------------------------------------------
    procBlobPrefix: 'jcr_proc_blob:',

    _procBlobKey: function (processId) {
        return (this.procBlobPrefix || 'jcr_proc_blob:') + String(processId || 'proc');
    },

    getProcBlobs: function (processId) {
        return new Promise((resolve) => {
            if (!chrome.runtime?.id || !processId) { resolve({}); return; }
            const key = this._procBlobKey(processId);
            chrome.storage.local.get(key, (result) => {
                if (chrome.runtime.lastError || !result) { resolve({}); return; }
                resolve(result[key] || {});
            });
        });
    },

    // Mescla com o que já existe (não perde conteúdos salvos em execuções anteriores)
    saveProcBlobs: async function (processId, blobs) {
        if (!chrome.runtime?.id || !processId || !blobs || Object.keys(blobs).length === 0) return;
        const key = this._procBlobKey(processId);
        const existing = await this.getProcBlobs(processId);
        const merged = Object.assign({}, existing, blobs);
        await new Promise((resolve, reject) => {
            chrome.storage.local.set({ [key]: merged }, () => {
                if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                else resolve();
            });
        });
    },

    // Prefixo da chamada usado no caminho dos PDFs em anexosform.cnpq.br/doc/<prefixo>/.
    // Guardado por chamada (a chave e o valor da coluna "Chamada" da planilha, compactado),
    // porque cada edital tem o seu. Vai junto no backup: quem leva a base para outra
    // maquina nao precisa redescobrir o prefixo.
    piccChamadasKey: 'jcr_picc_chamadas',

    _chaveChamada: function (valorColuna) {
        const c = String(valorColuna || '').replace(/\s+/g, '').toLowerCase();
        return c || '(sem coluna)';
    },

    getPiccChamadas: function () {
        return new Promise((resolve) => {
            if (!chrome.runtime?.id) { resolve({}); return; }
            chrome.storage.local.get(this.piccChamadasKey, (r) => {
                if (chrome.runtime.lastError || !r) { resolve({}); return; }
                const v = r[this.piccChamadasKey];
                resolve((v && typeof v === 'object') ? v : {});
            });
        });
    },

    savePiccChamadas: async function (mapa) {
        if (!chrome.runtime?.id || !mapa || typeof mapa !== 'object') return;
        await new Promise((resolve) => {
            chrome.storage.local.set({ [this.piccChamadasKey]: mapa }, () => resolve());
        });
    },

    // Grava o prefixo de uma chamada, preservando os demais
    setPiccChamada: async function (valorColuna, prefixo) {
        const mapa = await this.getPiccChamadas();
        mapa[this._chaveChamada(valorColuna)] = String(prefixo || '');
        await this.savePiccChamadas(mapa);
        return mapa;
    },

    // ---------------------------------------------------------------------------
    // Leitura da pasta piccData sincronizada (OneDrive e afins).
    //
    // Uma extensao nao consegue ler arquivos por caminho: fetch('file://') e bloqueado e
    // chrome.downloads.open so alcanca downloads DESTE perfil — numa segunda maquina os
    // arquivos chegaram pela sincronizacao e nao estao no historico. O unico caminho e a
    // File System Access API: o usuario aponta a pasta uma vez e guardamos a referencia.
    //
    // O handle nao cabe em chrome.storage (nao e serializavel em JSON), entao vai para o
    // IndexedDB, que preserva o tipo. A permissao precisa ser reconfirmada a cada sessao,
    // sempre a partir de um clique — por isso a leitura acontece nos handlers de botao.
    // ---------------------------------------------------------------------------
    pastaIdbNome: 'jcr_picc_fs',
    pastaIdbStore: 'handles',
    pastaIdbChave: 'piccData',

    _abrirIdb: function () {
        return new Promise((resolve, reject) => {
            if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB indisponível')); return; }
            const req = indexedDB.open(this.pastaIdbNome, 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(this.pastaIdbStore)) {
                    req.result.createObjectStore(this.pastaIdbStore);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error || new Error('falha ao abrir o IndexedDB'));
        });
    },

    _idbHandle: function (valor) {
        // sem argumento: le. Com argumento: grava (null apaga).
        const lendo = arguments.length === 0;
        return this._abrirIdb().then(db => new Promise((resolve, reject) => {
            const tx = db.transaction(this.pastaIdbStore, lendo ? 'readonly' : 'readwrite');
            const store = tx.objectStore(this.pastaIdbStore);
            const req = lendo ? store.get(this.pastaIdbChave)
                      : (valor === null ? store.delete(this.pastaIdbChave) : store.put(valor, this.pastaIdbChave));
            req.onsuccess = () => resolve(lendo ? req.result : true);
            req.onerror = () => reject(req.error);
        })).catch(() => (lendo ? null : false));
    },

    pastaLocalDisponivel: function () {
        return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
    },

    // Pede ao usuario que aponte a pasta piccData. Precisa vir de um clique.
    escolherPastaLocal: async function () {
        if (!this.pastaLocalDisponivel()) return null;
        try {
            const handle = await window.showDirectoryPicker({ id: 'piccData', mode: 'read' });
            await this._idbHandle(handle);
            return handle;
        } catch (e) {
            if (e && e.name !== 'AbortError') console.warn('[dbTools] Falha ao escolher a pasta:', e);
            return null;
        }
    },

    // Devolve o handle guardado se a permissao ainda valer. Com pedir=true tenta
    // reobter a permissao (so funciona dentro de um clique).
    pastaLocalHandle: async function (pedir = false) {
        const handle = await this._idbHandle();
        if (!handle || typeof handle.queryPermission !== 'function') return null;
        try {
            if (await handle.queryPermission({ mode: 'read' }) === 'granted') return handle;
            if (!pedir) return null;
            if (await handle.requestPermission({ mode: 'read' }) === 'granted') return handle;
        } catch (e) {
            console.warn('[dbTools] Permissão da pasta local indisponível:', e);
        }
        return null;
    },

    // Procura <sub>/<arquivo> dentro do handle, tolerando o nivel que o usuario escolheu:
    // a propria piccData, a pasta que a contem, ou ja a pasta da proposta.
    _acharArquivoNaPasta: async function (raiz, subpasta, arquivo) {
        const tentativas = [[subpasta], ['piccData', subpasta], []];
        for (const caminho of tentativas) {
            try {
                let dir = raiz;
                for (const parte of caminho) dir = await dir.getDirectoryHandle(parte);
                const fh = await dir.getFileHandle(arquivo);
                return await fh.getFile();
            } catch (e) { /* proximo caminho */ }
        }
        return null;
    },

    // Lê um arquivo da proposta na pasta sincronizada. Devolve o File ou null.
    lerArquivoDaProposta: async function (proc, arquivo, pedirPermissao = false) {
        if (!proc || !arquivo || !this.pastaLocalDisponivel()) return null;
        const raiz = await this.pastaLocalHandle(pedirPermissao);
        if (!raiz) return null;
        const subpasta = String(this._projectFolderPath(proc) || '').replace(/^piccData\//, '');
        if (!subpasta) return null;
        try {
            return await this._acharArquivoNaPasta(raiz, subpasta, arquivo);
        } catch (e) {
            console.warn('[dbTools] Falha ao ler da pasta local:', e);
            return null;
        }
    },

    // Caminho da pasta da proposta nos Downloads (mesma regra usada pelo piccTools)
    // Nome da pasta da proposta nos Downloads:
    //   piccData/<proponente> - <processo>
    // A faixa foi retirada do nome: a extracao dela do PDF nem sempre e confiavel, e um
    // valor errado (ou ausente) mudaria a pasta da proposta.
    // Implementacao unica: piccTools e as mensagens do relatorio usam esta funcao.
    //
    // O nome e reduzido a ASCII (sem acentos nem pontuacao). Acentos podem ser gravados
    // em formas Unicode diferentes (NFC/NFD) por quem cria e por quem le o caminho, e
    // duas cadeias visualmente iguais deixam de casar — foi o que impedia de localizar a
    // pasta pelo historico de downloads.
    _nomeSeguro: function (v, barraViraHifen) {
        let t = String(v || '');
        if (barraViraHifen) t = t.replace(/[\/\\]/g, '-');
        return t
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')   // remove acentos
            .replace(/[^A-Za-z0-9 _-]/g, '')                        // remove pontuacao
            .replace(/\s+/g, ' ')
            .trim();
    },

    _projectFolderPath: function (proc) {
        if (!proc) return 'piccData/processo';

        const processId = this._nomeSeguro(proc.processId || '', true);
        const propName = this._nomeSeguro((proc.proponente && proc.proponente.name) ? proc.proponente.name : (proc.name || ''));

        const partes = [];
        if (propName) partes.push(propName);
        if (processId) partes.push(processId);

        return `piccData/${partes.join(' - ') || 'processo'}`;
    },

    // Chave do CV de um pesquisador dentro dos blobs da proposta
    _memberCvBlobKey: function (lattesId, name) {
        const id = String(lattesId || '').trim();
        if (id) return 'memberCv_id:' + id;
        return 'memberCv_nm:' + String(name || '').trim().toLowerCase();
    },

    // Localiza as propostas em que o pesquisador aparece (proponente ou equipe)
    findProposalsForResearcher: async function (lattesId, name) {
        const id = String(lattesId || '').trim();
        const nm = String(name || '').trim().toLowerCase();
        if (!id && !nm) return [];
        const procs = await this.getDB(true);
        return procs.filter(proc => {
            const people = [];
            if (proc.proponente) people.push(proc.proponente);
            if (Array.isArray(proc.teamMembers)) people.push(...proc.teamMembers);
            // Com ID dos dois lados, so o ID decide: o nome identico de um homonimo
            // gravaria o CV na pasta da proposta de outra pessoa.
            return people.some(p => {
                if (!p) return false;
                const pid = String(p.lattesId || '').trim();
                if (id && pid) return pid === id;
                return !!(nm && p.name && String(p.name).trim().toLowerCase() === nm);
            });
        });
    },

    // Salva o CV Lattes aberto na pasta de cada proposta em que o pesquisador participa
    // e guarda uma cópia nos blobs da proposta para a leitura em modo local.
    saveCvToMatchingProposals: async function (lattesId, name, htmlText) {
        const resultado = { propostas: [], erro: null };
        if (!htmlText || (!lattesId && !name)) return resultado;
        try {
            const alvos = await this.findProposalsForResearcher(lattesId, name);
            if (alvos.length === 0) return resultado;

            const safeId = String(lattesId || name || 'cv').replace(/[\/\?%*:|"<>\s]/g, '_');
            const blobKey = this._memberCvBlobKey(lattesId, name);

            for (const proc of alvos) {
                const filename = `${this._projectFolderPath(proc)}/curriculo_lattes_${safeId}.html`;
                try {
                    chrome.runtime.sendMessage({ action: 'download_data', data: htmlText, filename }, () => {
                        if (chrome.runtime.lastError) {
                            console.warn('[JCRLattes] Falha ao salvar CV na pasta da proposta:', chrome.runtime.lastError.message);
                        }
                    });
                } catch (e) {
                    console.warn('[JCRLattes] Falha ao solicitar download do CV:', e);
                }
                await this.saveProcBlobs(proc.processId, { [blobKey]: htmlText });
                resultado.propostas.push(proc.processId);
            }
        } catch (e) {
            resultado.erro = e.message;
            console.warn('[JCRLattes] Erro ao salvar CV nas propostas:', e);
        }
        return resultado;
    },

    // Salva vários CVs do piccTools em UMA única escrita no storage.
    // Usado pelo fluxo em lote do picc, que antes gravava um a um.
    savePiccCVs: function (cvArray) {
        return new Promise((resolve, reject) => {
            if (!chrome.runtime?.id) { resolve(); return; }
            if (!Array.isArray(cvArray) || cvArray.length === 0) { resolve(); return; }
            const toSet = {};
            cvArray.forEach(cv => {
                if (!cv || !cv.name) return;
                if (this.isFullCv(cv)) cv.hasFullCv = true;
                toSet[this._piccCvStorageKey(cv)] = cv;
            });
            if (Object.keys(toSet).length === 0) { resolve(); return; }
            chrome.storage.local.set(toSet, () => {
                if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                else resolve();
            });
        });
    },

    // Escapa e valida uma URL para uso em atributo href ('' se não for http/https)
    // Bolsa como a tabela do banco a mostra. O registro gravado antes de o leitor
    // conhecer a sigla da modalidade traz o nome por extenso ("Apoio a Difusao do
    // Conhecimento do CNPq - Nivel 1C"): aqui ele ja sai como "ADC 1C", sem esperar o CV
    // ser lido de novo. So a exibicao: o registro nao muda (ele se corrige na proxima
    // leitura). Valor curto e sigla, e fica como esta; sem o leitor do Lattes novo na
    // pagina, tambem.
    _bolsaNaTabela: function (valor) {
        const v = String(valor == null ? '' : valor).replace('-', ' ').replace(/\s+/g, ' ').trim();
        const leitor = window.JCRLattesParserNovo;
        if (v.length <= 12 || !leitor || typeof leitor._bolsaDoCartao !== 'function') return v;
        return leitor._bolsaDoCartao(v) || v;
    },

    _safeUrl: function (url) {
        const s = String(url || '');
        return /^https?:\/\//i.test(s) ? this._esc(s) : '';
    },

    // Returns true if the CV has old-format fields or an outdated schema version that require a re-save
    cvNeedsUpdate: function(cv) {
        if (!cv.dateAdded) return true;
        if ((cv._schemaVersion || 0) < this.DB_SCHEMA_VERSION) return true;
        if (!cv.publications || cv.publications.length === 0) return false;
        if (cv.publications.some(p => p.impactFactor !== undefined || p.isFirstAuthor !== undefined)) return true;
        // All publications lack both journalName and paperTitle → saved before those fields were extracted
        if (cv.publications.every(p => !p.journalName && !p.paperTitle)) return true;
        return false;
    },

    METRICS_CONFIG: [
        { key: 'name', label: 'Nome', title: 'Nome do Pesquisador (link para o Lattes)' },
        { key: 'prioridade', label: 'Prioridade', title: 'Prioridade da Proposta (-, 0, 1, 2, 3, 4)', numeric: true },
        { key: 'faixa', label: 'Faixa', title: 'Faixa da Proposta (ex: A, B, C)', numeric: true },
        { key: 'fellowshipString', label: 'Bolsa', title: 'Bolsa e Nível' },
        { key: 'instituicaoExecutora', label: 'Executora/Sede', title: 'Instituição Executora/Sede da proposta (extraída do PDF)' },
        { key: 'teamCount', label: 'Equipe', title: 'Nº de participantes da proposta (proponente + equipe extraída do PDF)', numeric: true },
        { key: 'reviewCount', label: 'Pareceres', title: 'Nº de pareceres ad hoc recebidos pela proposta', numeric: true },
        { key: 'totalPapers', label: 'Total Artigos', title: 'Total de artigos completos publicados', numeric: true },
        { key: 'papersWithJcr', label: 'Artigos JCR', title: 'Total de artigos com Fator de Impacto (JCR)', numeric: true },
        { key: 'gcCount', label: 'GC (et al)', title: 'Artigos em Grandes Colaborações (et al.)', numeric: true },
        { key: 'firstAuthorCount', label: '1º Autor', title: 'Total de artigos como primeiro autor', numeric: true },
        { key: 'lastAuthorCount', label: 'Últ. Autor', title: 'Total de artigos como último autor', numeric: true },
        { key: 'totalPhdOrientations', label: 'Doutorado', title: 'Orientações de doutorado concluídas', division: true, numeric: true },
        { key: 'totalMscOrientations', label: 'Mestrado', title: 'Orientações de mestrado concluídas', numeric: true },
        { key: 'totalPatents', label: 'Patentes', title: 'Total de patentes e registros', numeric: true },
        { key: 'wosHIndex', label: 'Índice H (WoS)', title: 'Índice H extraído das citações declaradas no Lattes (Web of Science)', division: true, numeric: true },
        { key: 'wosCitations', label: 'Citações (WoS)', title: 'Total de citações da Web of Science extraídas do Lattes', numeric: true },
        // ResearcherID e Google Scholar: na tabela, so indice H, publicacoes e citacoes
        // de cada um -- com mais colunas a tabela passava da largura da tela e a barra
        // de rolagem horizontal fica la embaixo, depois de todos os CVs. As colunas com
        // soNoCsv continuam no registro e na exportacao CSV. Os enderecos dos perfis
        // sairam da tabela; seguem no relatorio individual e, no CSV, como identificador.
        { key: 'ridHIndex', label: 'Índice H RID', title: 'Índice H da Web of Science (direto do ResearcherID)', division: true, numeric: true },
        { key: 'ridWosPublications', label: 'Pubs RID', title: 'Publicações indexadas na Web of Science (ResearcherID)', numeric: true },
        { key: 'ridPublications', label: 'Pubs CC', title: 'Publicações da Web of Science Core Collection (ResearcherID)', numeric: true, soNoCsv: true },
        { key: 'ridSumOfTimesCited', label: 'Citações RID', title: 'Soma de Vezes Citado (ResearcherID)', numeric: true },
        { key: 'ridSumOfTimesCitedWithoutSelf', label: 'Citações RID (sem auto)', title: 'Soma de Vezes Citado sem autocitações (ResearcherID)', numeric: true, soNoCsv: true },
        { key: 'scholarHIndex', label: 'Índice H GS', title: 'Índice H no Google Scholar (lido do perfil)', division: true, numeric: true },
        { key: 'scholarPublications', label: 'Pubs GS', title: 'Publicações listadas no perfil do Google Scholar', numeric: true },
        { key: 'scholarCitations', label: 'Citações GS', title: 'Total de citações no Google Scholar', numeric: true },
        { key: 'customId', label: 'ID', title: 'ID ou Grupo customizado', customRender: true },
        { key: 'dateAdded', label: 'Atualizado', title: 'Data da última atualização no banco de dados', division: true }
    ],

    init: async function (mountId, nameLink, stats, lattesInfo = [], ridStats = null) {
        this.lastArgs = { nameLink, stats, lattesInfo, ridStats };
        this.extractData(nameLink, stats, lattesInfo, ridStats);
        await this.loadSettings();

        // Check if we are still waiting for ResearcherID stats
        const hasRidLink = !!nameLink.researcherIdLink;
        const isRidPending = hasRidLink && !ridStats;

        if (this.isUnlocked) {
            try {
                const db = await this.getDB(false);
                const isAlreadyInDb = !!this._acharPesquisador(db,
                    this.currentCvData.name, this.currentCvData.lattesId, cv => !cv.isProcesso);

                // Existing CVs: always auto-save immediately — the save protection logic preserves
                // existing RID fields, so we don't need to wait for RID stats to arrive.
                // New CVs with autoSave=true: wait for RID stats before the first save.
                const ridBlocksSave = isRidPending && this.autoSave && !isAlreadyInDb;

                if ((this.autoSave || isAlreadyInDb) && !ridBlocksSave) {
                    if (this._saveTimeout) clearTimeout(this._saveTimeout);
                    this._saveTimeout = setTimeout(() => {
                        if (this.lastArgs) {
                            this.extractData(this.lastArgs.nameLink, this.lastArgs.stats, this.lastArgs.lattesInfo, this.lastArgs.ridStats);
                        }
                        this.saveCurrentCV(true).catch(() => {}); // silent auto-save; suppress unhandled rejection
                    }, 3000);
                }
            } catch (e) {
                console.warn('[JCRLattes] init: could not check DB for existing CV:', e.message);
            }
        }

        this.renderUI(mountId);
    },

    extractData: function (nameLink, stats, lattesInfo = [], ridStats = null) {
        // Recalculate counts directly from lattesInfo to ensure accuracy regardless of JCR loading state
        let totalCount = lattesInfo.length;
        let papersWithJcr = lattesInfo.filter(p => p.impactFactor && parseFloat(p.impactFactor) > 0).length;

        // Extract Lattes ID from the link if possible
        let lattesId = '';
        if (nameLink.link) {
            const match = nameLink.link.match(/id=([^&]+)/);
            if (match) {
                lattesId = match[1];
            } else {
                const parts = nameLink.link.split('/');
                lattesId = parts[parts.length - 1];
            }
        }

        this.currentCvData = {
            name: nameLink.name || 'Desconhecido',
            lattesId: lattesId,
            totalPapers: totalCount,
            papersWithJcr: papersWithJcr,
            gcCount: stats.all.total.gcCount,
            firstAuthorCount: stats.all.total.firstAuthorCount,
            lastAuthorCount: stats.all.total.lastAuthorCount,
            sumAuthors: stats.all.total.sumAuthors,
            sumAuthorsNonGc: stats.all.total.sumAuthorsNonGc,
            countNonGc: stats.all.total.countNonGc,
            wosHIndex: stats.all.citations.wos.hIndex,
            wosCitations: stats.all.citations.wos.sum,
            scopusHIndex: stats.all.citations.scopus.hIndex,
            fellowshipText: nameLink.fellowshipText || '',
            fellowshipString: nameLink.fellowshipString || '',
            titulacao: nameLink.titulacao || null,
            researcherIdLink: nameLink.researcherIdLink || '',
            // ORCID do pesquisador, so o identificador ("0000-0002-1825-0097"); '' se o
            // curriculo nao o informa
            orcid: nameLink.orcid || '',
            // perfil no Google Scholar ('' se o curriculo nao traz o endereco). undefined em
            // nameLink = a fonte nao le esse dado (formato antigo): saveCurrentCV mantem o gravado
            googleScholarLink: nameLink.googleScholarLink || '',
            // metricas lidas do perfil no Google Scholar (nameLink.scholarStats, posto por
            // content.js quando a busca termina); '' enquanto nao houver
            scholarHIndex: nameLink.scholarStats && nameLink.scholarStats.hIndex != null ? nameLink.scholarStats.hIndex : '',
            scholarI10Index: nameLink.scholarStats && nameLink.scholarStats.i10Index != null ? nameLink.scholarStats.i10Index : '',
            scholarCitations: nameLink.scholarStats && nameLink.scholarStats.citations != null ? nameLink.scholarStats.citations : '',
            scholarPublications: nameLink.scholarStats && nameLink.scholarStats.publications != null ? nameLink.scholarStats.publications : '',
            scholarStats: nameLink.scholarStats || {},
            scholarUpdatedAt: nameLink.scholarStats ? (nameLink.scholarStats.atualizadoEm || new Date().toISOString()) : '',
            // Scopus ID do argumento da base SCOPUS ('' se o curriculo nao o traz; undefined
            // em nameLink quando a fonte nao o le) e o que foi lido do perfil do autor:
            // scopusStats = { hIndex, citations, publications, citingDocuments }. Os campos
            // scopusHIndex/scopusCitations do registro sao OUTRA coisa: calculados das
            // citacoes de cada artigo da lista.
            scopusAuthorId: nameLink.scopusAuthorId || '',
            scopusStats: nameLink.scopusStats || {},
            scopusUpdatedAt: nameLink.scopusStats ? (nameLink.scopusStats.atualizadoEm || new Date().toISOString()) : '',
            ridHIndex: ridStats?.hIndex !== undefined && ridStats.hIndex !== null ? ridStats.hIndex : '',
            ridPublications: ridStats?.publications !== undefined && ridStats.publications !== null ? ridStats.publications : '',
            ridWosPublications: ridStats?.wosPublications !== undefined && ridStats.wosPublications !== null ? ridStats.wosPublications : '',
            ridSumOfTimesCited: ridStats?.sumOfTimesCited !== undefined && ridStats.sumOfTimesCited !== null ? ridStats.sumOfTimesCited : '',
            ridSumOfTimesCitedWithoutSelf: ridStats?.sumOfTimesCitedWithoutSelf !== undefined && ridStats.sumOfTimesCitedWithoutSelf !== null ? ridStats.sumOfTimesCitedWithoutSelf : '',
            ridBeamplotPercentile: ridStats?.beamplotPercentile !== undefined && ridStats.beamplotPercentile !== null ? ridStats.beamplotPercentile : '',
            ridStats: ridStats || {},
            // quando os dados do ResearcherID foram buscados (ISO); '' se nunca foram
            ridUpdatedAt: ridStats ? (ridStats.atualizadoEm || new Date().toISOString()) : '',
            supervisions: stats.supervisions || {},
            patents: stats.all.patents || { total: 0, statusCounts: {} },
            totalPatents: stats.all.patents?.total || 0,
            totalConcludedOrientations: Object.values(stats.supervisions?.concluded || {}).reduce((sum, arr) => sum + arr.length, 0),
            totalPhdOrientations: Array.isArray(stats.supervisions?.concluded?.['Tese de doutorado']) ? stats.supervisions.concluded['Tese de doutorado'].length : 0,
            totalMscOrientations: Array.isArray(stats.supervisions?.concluded?.['Dissertação de mestrado']) ? stats.supervisions.concluded['Dissertação de mestrado'].length : 0,
            highJcr: stats.highJcr || 7.0,
            lowJcr: stats.lowJcr || 1.5,
            rawPatents: stats.patents || [],
            rawEvents: stats.events || [],
            declaredCitations: stats.declaredCitations || null,
            dateAdded: new Date().toISOString(),
            publications: lattesInfo.map(pub => ({
                year: pub.year,
                issn: pub.issn || '',
                journalName: pub.journalName || pub.title || '',
                paperTitle: pub.paperTitle || '',
                jif: pub.impactFactor ? parseFloat(pub.impactFactor) : 0,
                authorCount: pub.authorCount || 0,
                authorRank: pub.authorRank || -1,
                hasEtAl: pub.hasEtAl,
                wosCitations: pub.wosCitations || 0,
                scopusCitations: pub.scopusCitations || 0,
                doi: pub.doi || '',
                reference: pub.reference || ''
            })),
            _schemaVersion: this.DB_SCHEMA_VERSION
        };

        // De que formato do Lattes veio este CV: false no leitor da pagina antiga, true
        // na pagina nova e na API. So entra quando a fonte declara -- uma fonte que nao
        // declara (esqueleto do piccTools, por exemplo) deixa a chave de fora, e
        // saveCurrentCV preserva a que o registro ja tiver. Ver autoriaConfiavel em
        // report_utils.js, que decide os indicadores de autoria a partir dela.
        if (typeof nameLink.lidoNoLattesNovo === 'boolean') {
            this.currentCvData.lidoNoLattesNovo = nameLink.lidoNoLattesNovo;
        }
    },

    // Le as opcoes globais e passa a acompanhar mudancas feitas em outra aba (o CV
    // Lattes, outro relatorio): o relatorio aberto adota os novos valores na proxima
    // remontagem.
    carregarOpcoesGlobais: async function () {
        this.opcoesGlobais = await window.JCRReportUtils.lerOpcoes();
        if (this._ouvindoOpcoes) return;
        try {
            chrome.storage.onChanged.addListener((mudancas, area) => {
                const m = mudancas[window.JCRReportUtils.OPCOES_CHAVE];
                if (area !== 'local' || !m) return;
                this.opcoesGlobais = m.newValue || {};
                const st = this.reportState;
                if (!st) return;
                const o = window.JCRReportUtils.opcoesEfetivas(this.opcoesGlobais);
                Object.assign(st, { highJcr: o.highJcr, lowJcr: o.lowJcr, customYears: o.customYears, targetAuthorRank: o.targetAuthorRank });
                if (o.lembrarFiltros) Object.assign(st, {
                    showHighJcr: o.filtros.jcr.high, showMidJcr: o.filtros.jcr.mid, showLowJcr: o.filtros.jcr.low, showNoJcr: o.filtros.jcr.none,
                    showAuthorFirst: o.filtros.author.first, showAuthorLast: o.filtros.author.last,
                    showAuthorOthers: o.filtros.author.others, showAuthorGc: o.filtros.author.gc
                });
            });
            this._ouvindoOpcoes = true;
        } catch (e) { /* sem chrome.storage (testes) */ }
    },

    loadSettings: async function () {
        await this.carregarOpcoesGlobais();
        return new Promise((resolve) => {
            try {
                if (!chrome.runtime?.id) { resolve(); return; }
                chrome.storage.local.get(this.settingsKey, (result) => {
                    if (chrome.runtime.lastError) { resolve(); return; }
                    if (result && result[this.settingsKey]) {
                        // as ferramentas do banco nao se ocultam mais; um false gravado por versao antiga e ignorado
                        this.isUnlocked = true;
                        this.autoSave = result[this.settingsKey].autoSave !== undefined ? result[this.settingsKey].autoSave : false;
                        this.exportIncludeHtml = result[this.settingsKey].exportIncludeHtml !== false;
                        const salvos = result[this.settingsKey].reportCollapsed;
                        this.reportCollapsed = (salvos && typeof salvos === 'object') ? { ...salvos } : {};
                        this.dbPrintOrientation = result[this.settingsKey].dbPrintOrientation === 'portrait' ? 'portrait' : 'landscape';
                    }
                    resolve();
                });
            } catch (e) {
                resolve();
            }
        });
    },

    saveSettings: function () {
        try {
            if (!chrome.runtime?.id) return;
            chrome.storage.local.set({
                [this.settingsKey]: {
                    isUnlocked: this.isUnlocked,
                    autoSave: this.autoSave,
                    reportCollapsed: this.reportCollapsed || {},
                    exportIncludeHtml: this.exportIncludeHtml !== false,
                    dbPrintOrientation: this.dbPrintOrientation
                }
            });
        } catch (e) { /* extension context invalidated */ }
    },

    getDB: async function (isProcessoOnly = false) {
        const items = await new Promise((resolve) => {
            try {
                if (!chrome.runtime?.id) { resolve(null); return; }
                chrome.storage.local.get(null, (result) => {
                    if (chrome.runtime.lastError) { resolve(null); return; }
                    resolve(result || {});
                });
            } catch (e) {
                resolve(null);
            }
        });
        if (!items) return [];

        const cvPrefix = this.cvKeyPrefix || 'jcr_cv:';
        const procPrefix = this.procKeyPrefix || 'jcr_proc:';

        const db = Object.keys(items)
            .filter(k => {
                if (isProcessoOnly) {
                    return k.startsWith(procPrefix) || k.startsWith(cvPrefix + 'proc:');
                }
                return k.startsWith(cvPrefix) && !k.startsWith(cvPrefix + 'proc:');
            })
            .map(k => items[k])
            .filter(cv => {
                if (!cv) return false;
                const isProc = !!(cv.isProcesso || cv.processId);
                return isProcessoOnly ? isProc : !isProc;
            });

        // Migração: formato antigo (array único em dbKey) → uma chave por CV.
        const legacy = items[this.dbKey];
        if (Array.isArray(legacy)) {
            for (const cv of legacy) {
                if (!cv || (!cv.name && !cv.processId)) continue;
                const isProc = !!(cv.isProcesso || cv.processId);
                if ((isProcessoOnly && isProc) || (!isProcessoOnly && !isProc)) {
                    if (!db.some(c => this._cvStorageKey(c) === this._cvStorageKey(cv))) db.push(cv);
                }
            }
            try {
                await this.saveCVs(db);
                await new Promise((resolve) => {
                    chrome.storage.local.remove(this.dbKey, () => {
                        void chrome.runtime.lastError;
                        resolve();
                    });
                });
            } catch (e) {
                // migração falhou: mantém a chave legada para retentar no próximo acesso
            }
        }

        // Um pesquisador pode ser membro de uma proposta do piccTools e, ao mesmo tempo,
        // ter o CV salvo pelo usuario. O registro mora numa chave so (jcr_picc_cv:), para
        // nao existirem duas copias que divergem, e aparece tambem aqui quando foi salvo
        // DE PROPOSITO — e so entao.
        //
        // `inGeneralDb === true` e a marca de "o usuario mandou salvar", posta apenas por
        // saveCurrentCV. Ter o CV analisado nao basta: abrir no Lattes o CV de um membro
        // de equipe analisa o curriculo para alimentar a proposta, e isso enchia a lista
        // pessoal de gente que o usuario nunca pediu para colecionar.
        //
        // A ausencia do campo, portanto, esconde. Nao ha migracao a fazer: antes desta
        // marca existir, um CV da base do piccTools NUNCA aparecia no banco geral — o
        // saveCurrentCV apagava a copia de la —, entao exigir a marca devolve exatamente
        // o que havia antes.
        if (!isProcessoOnly) {
            const jaNoGeral = new Set(db.map(cv => this._cvStorageKey(cv)));
            const piccPrefix = this.piccCvPrefix || 'jcr_picc_cv:';
            Object.keys(items).forEach(k => {
                if (!k.startsWith(piccPrefix)) return;
                const cv = items[k];
                if (!cv || cv.isProcesso || cv.processId) return;
                if (cv.inGeneralDb !== true) return;
                if (jaNoGeral.has(this._cvStorageKey(cv))) return;
                // A chave real fica marcada fora da serializacao: quem gravar ou exportar
                // o registro depois nao leva a marca junto.
                Object.defineProperty(cv, '_piccOnlyKey', { value: k, enumerable: false, configurable: true });
                db.push(cv);
            });
        }

        // Normalize older entries that don't have wosCitations
        db.forEach(cv => {
            if (cv.wosCitations === undefined && cv.publications) {
                let sum = 0;
                cv.publications.forEach(p => {
                    if (p.wosCitations) sum += p.wosCitations;
                });
                cv.wosCitations = sum;
            }
        });
        return db;
    },

    // Grava (upsert) apenas os CVs informados, cada um em sua própria chave.
    // Nunca apaga registros: exclusões passam por removeCVs.
    saveCVs: function (cvArray) {
        return new Promise((resolve, reject) => {
            try {
                if (!chrome.runtime?.id) { reject(new Error('Extension context invalidated')); return; }
                const toSet = {};
                cvArray.forEach(cv => {
                    // _piccOnlyKey: registro emprestado da base do piccTools (ver getDB).
                    // Editar algo nele pelo banco geral — um ID de grupo, por exemplo —
                    // tem de gravar de volta na chave de origem, ou nasceria uma segunda
                    // copia em jcr_cv: que passaria a divergir da que a proposta usa.
                    if (cv && cv.name) {
                        if (typeof cv.customId === 'string') cv.customId = this._idsOrdenados(cv.customId);
                        toSet[cv._piccOnlyKey || this._cvStorageKey(cv)] = cv;
                    }
                });
                if (Object.keys(toSet).length === 0) { resolve(); return; }
                chrome.storage.local.set(toSet, () => {
                    if (chrome.runtime.lastError) {
                        const msg = chrome.runtime.lastError.message || 'Erro desconhecido';
                        console.error('[JCRLattes] saveCVs failed:', msg);
                        this.showToast(`Erro ao salvar: ${msg}`, '#c62828');
                        reject(new Error(msg));
                    } else {
                        resolve();
                    }
                });
            } catch (e) {
                reject(e);
            }
        });
    },

    // Remove registros do storage.
    //
    // Ao excluir uma Proposta (piccTools), remove também os CVs-esqueleto que ela criou no
    // banco dedicado do picc (jcr_picc_cv:) — mas apenas se nenhuma outra proposta ainda
    // referenciar aquela pessoa.
    //
    // IMPORTANTE: nunca remove chaves do banco principal de CVs (jcr_cv:). Esses registros
    // podem ter sido analisados no Lattes pelo usuário (publicações, orientações,
    // estatísticas) e não pertencem à proposta. Havia aqui uma segunda implementação de
    // removeCVs que fazia exatamente isso; ela era código morto (a chave duplicada no
    // objeto fazia a versão simples vencer) e foi removida.
    removeCVs: async function (cvArray) {
        if (!chrome.runtime?.id) throw new Error('Extension context invalidated');
        if (!Array.isArray(cvArray) || cvArray.length === 0) return;

        const keys = new Set();
        const piccCandidates = new Set();
        const aDesvincular = [];

        const peopleOf = (proc) => {
            const people = [];
            if (proc && proc.proponente) people.push(proc.proponente);
            if (proc && Array.isArray(proc.teamMembers)) people.push(...proc.teamMembers);
            return people.filter(p => p && (p.lattesId || p.name));
        };

        cvArray.forEach(cv => {
            if (!cv) return;
            // Registro que vive na base do piccTools e so aparece no banco geral por
            // emprestimo (ver getDB): excluir "do geral" nao pode apagar o CV de que a
            // proposta depende. Marca-se que ele deixou de ser do banco geral e o
            // registro fica onde esta.
            if (cv._piccOnlyKey) { aDesvincular.push(cv); return; }
            keys.add(this._cvStorageKey(cv));
            if (cv._storageKey) keys.add(cv._storageKey);
            if (cv.isProcesso || cv.processId) {
                peopleOf(cv).forEach(p => piccCandidates.add(this._piccCvStorageKey(p)));
                if (cv.processId) keys.add(this._procBlobKey(cv.processId));
            }
        });

        // Preserva o CV-esqueleto se outra proposta ainda o referencia
        if (piccCandidates.size > 0) {
            try {
                const remaining = (await this.getDB(true)).filter(p => !keys.has(this._cvStorageKey(p)));
                const stillReferenced = new Set();
                remaining.forEach(proc => {
                    peopleOf(proc).forEach(p => stillReferenced.add(this._piccCvStorageKey(p)));
                });
                piccCandidates.forEach(k => { if (!stillReferenced.has(k)) keys.add(k); });
            } catch (e) {
                console.warn('[JCRLattes] removeCVs: falha ao checar referências restantes; CVs do picc preservados.', e);
            }
        }

        if (aDesvincular.length > 0) {
            const toSet = {};
            aDesvincular.forEach(cv => { cv.inGeneralDb = false; toSet[cv._piccOnlyKey] = cv; });
            await new Promise((resolve, reject) => {
                chrome.storage.local.set(toSet, () => {
                    if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                    else resolve();
                });
            });
        }

        const keysArray = Array.from(keys).filter(Boolean);
        if (keysArray.length === 0) return;

        await new Promise((resolve, reject) => {
            chrome.storage.local.remove(keysArray, () => {
                if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
                else resolve();
            });
        });
    },

    // Upsert de um CV; remove a chave antiga se o registro mudou de chave
    // (ex.: CV salvo antes sem lattesId que agora tem ID).
    upsertCV: async function (cvData, existingCv = null) {
        if (existingCv && this._cvStorageKey(existingCv) !== this._cvStorageKey(cvData)) {
            await this.removeCVs([existingCv]);
        }
        await this.saveCVs([cvData]);
    },

    // Compatibilidade (usado pelo piccTools): upsert de todos os CVs do array.
    // Helper que verifica se um pesquisador (nome ou lattesId) pertence a alguma proposta do piccTools
    isPiccProposalMember: async function (name, lattesId = '') {
        const proposals = await this.getDB(true);
        if (!Array.isArray(proposals) || proposals.length === 0) return false;
        // Mesma regra de identidade de cvMatches (ID decide; sem ID, nome compativel).
        // Havia aqui uma comparacao propria em que "ana silva" casava com "luciana silva".
        return proposals.some(proc => {
            if (!proc || (!proc.isProcesso && !proc.processId)) return false;
            if (proc.proponente && this.cvMatches(proc.proponente, name, lattesId)) return true;
            return Array.isArray(proc.teamMembers) && proc.teamMembers.some(tm => this.cvMatches(tm, name, lattesId));
        });
    },


    saveCurrentCV: async function (silent = false) {
        // Ensure we have the latest data before saving
        if (this.lastArgs) {
            this.extractData(this.lastArgs.nameLink, this.lastArgs.stats, this.lastArgs.lattesInfo, this.lastArgs.ridStats);
        }

        if (!this.currentCvData || !this.currentCvData.name) return;
        // Pagina que nao carregou todos os artigos (ver marcarLeitura em content.js)
        if (this.leituraIncompleta) {
            if (!silent) this.showToast('CV não gravado: a lista de artigos não carregou inteira. Recarregue a página.', '#e53935');
            return;
        }

        // Se o pesquisador pertence a alguma proposta do piccTools, salva EXCLUSIVAMENTE no banco dedicado (jcr_picc_cv:)
        const isPicc = await this.isPiccProposalMember(this.currentCvData.name, this.currentCvData.lattesId);
        this.currentCvData.hasFullCv = true;

        if (isPicc) {
            // O CV mora na base dedicada do piccTools, mas continua sendo um CV que o
            // usuário analisou: inGeneralDb registra que ele pertence também ao banco
            // geral, e getDB() o mostra lá. Antes, este ramo apagava a cópia do banco
            // geral — quem analisasse no Lattes alguém que por acaso estivesse numa
            // proposta via o CV sumir da sua lista.
            this.currentCvData.inGeneralDb = true;
            await this.savePiccCV(this.currentCvData);
            // Se havia uma cópia em jcr_cv: (CV analisado antes de a pessoa entrar numa
            // proposta), ela sai: o registro do picc passa a ser o único.
            const copiaAntiga = this._acharPesquisador(await this.getDB(false),
                this.currentCvData.name, this.currentCvData.lattesId,
                cv => !cv.isProcesso && !cv._piccOnlyKey);
            if (copiaAntiga) await this.removeCVs([copiaAntiga]);
            if (!silent) this.showToast('CV do piccTools Salvo na Base Dedicada!');
            return;
        }

        const db = await this.getDB(false);
        // Ignora registros de Processo (piccTools): o save de um CV do Lattes
        // nunca deve substituir/remover um Processo do mesmo proponente.
        // existing e mesclado no CV novo (ID de grupo, RID) e, se a chave mudar, APAGADO
        // por upsertCV: tem de ser a mesma pessoa, nunca um nome parecido.
        const existing = this._acharPesquisador(db,
            this.currentCvData.name, this.currentCvData.lattesId, cv => !cv.isProcesso);
        if (existing) {

            // Define RID-related fields that we want to protect from being overwritten by null/empty values
            const ridFields = [
                'ridHIndex', 'ridPublications', 'ridWosPublications', 'ridSumOfTimesCited', 
                'ridSumOfTimesCitedWithoutSelf', 'ridBeamplotPercentile', 
                'ridStats', 'ridUpdatedAt'
            ];

            // Define JCR/WoS fields that we want to protect if the new extraction results in zeros
            // but the previous one had non-zero values (suggesting an incomplete load)
            const jcrFields = ['papersWithJcr', 'wosHIndex', 'scopusHIndex', 'wosCitations'];

            // Check if the current extraction was successful for RID.
            // We consider it failed if ridHIndex is empty string (default when ridStats is null/undefined)
            const isNewRidSuccessful = this.currentCvData.ridHIndex !== '';

            if (!isNewRidSuccessful) {
                // Preserve existing RID data if the new extraction doesn't have it
                ridFields.forEach(field => {
                    if (existing[field] !== undefined && existing[field] !== null && existing[field] !== '') {
                        this.currentCvData[field] = existing[field];
                    }
                });
                
                // Also preserve the link if it was missing in the new data but exists in the DB
                if (!this.currentCvData.researcherIdLink && existing.researcherIdLink) {
                    this.currentCvData.researcherIdLink = existing.researcherIdLink;
                }
            }

            // Protect JCR/WoS fields from being overwritten by incomplete page loads.
            // If the new paper count is lower than what was previously saved, treat it as a
            // partial load (Lattes AJAX still running) and restore all previous metric values.
            const isPartialLoad = existing.totalPapers > 0 &&
                this.currentCvData.totalPapers < existing.totalPapers;
            jcrFields.forEach(field => {
                const newVal = this.currentCvData[field];
                const oldVal = existing[field];
                if (isPartialLoad && oldVal && oldVal !== 0 && oldVal !== '') {
                    this.currentCvData[field] = oldVal;
                } else if ((newVal === 0 || newVal === '') && oldVal && oldVal !== 0 && oldVal !== '') {
                    if (this.currentCvData.totalPapers > 0) {
                        this.currentCvData[field] = oldVal;
                    }
                }
            });
            
            // Metricas do Google Scholar: uma leitura sem elas (busca que falhou, CV
            // atualizado pela API, formato antigo) nao apaga as que o banco ja tem.
            if (this.currentCvData.scholarHIndex === '' || this.currentCvData.scholarHIndex === undefined) {
                ['scholarHIndex', 'scholarI10Index', 'scholarCitations', 'scholarPublications', 'scholarStats', 'scholarUpdatedAt'].forEach(campo => {
                    if (existing[campo] !== undefined && existing[campo] !== null && existing[campo] !== '') this.currentCvData[campo] = existing[campo];
                });
            }

            // ORCID: uma leitura que nao o trouxe nao apaga o que o banco ja tem
            if (!this.currentCvData.orcid && existing.orcid) this.currentCvData.orcid = existing.orcid;

            // Formato do Lattes: uma fonte que nao o declara nao apaga o que o banco
            // ja sabe. Quem declara sobrescreve -- um CV lido no formato antigo e
            // depois atualizado pela API passa a valer como lido no novo.
            if (this.currentCvData.lidoNoLattesNovo === undefined && existing.lidoNoLattesNovo !== undefined) {
                this.currentCvData.lidoNoLattesNovo = existing.lidoNoLattesNovo;
            }

            // Scopus: mesma regra. O ID so e trocado por uma fonte que o le; as metricas
            // do perfil ficam enquanto o ID for o mesmo e a leitura nova nao trouxer outras.
            const fonteLeScopus = !!(this.lastArgs && this.lastArgs.nameLink && this.lastArgs.nameLink.scopusAuthorId !== undefined);
            if (!fonteLeScopus && !this.currentCvData.scopusAuthorId && existing.scopusAuthorId) {
                this.currentCvData.scopusAuthorId = existing.scopusAuthorId;
            }
            const semScopusNovo = !this.currentCvData.scopusStats || this.currentCvData.scopusStats.hIndex === undefined || this.currentCvData.scopusStats.hIndex === null;
            if (semScopusNovo && existing.scopusStats && existing.scopusStats.hIndex != null
                && this.currentCvData.scopusAuthorId && this.currentCvData.scopusAuthorId === existing.scopusAuthorId) {
                this.currentCvData.scopusStats = existing.scopusStats;
                this.currentCvData.scopusUpdatedAt = existing.scopusUpdatedAt || '';
            }

            // Link do Google Scholar: so o Lattes novo o informa. Lido pelo formato antigo
            // (campo ausente em nameLink), o CV nao apaga o link que o banco ja tem.
            const fonteLeScholar = !!(this.lastArgs && this.lastArgs.nameLink && this.lastArgs.nameLink.googleScholarLink !== undefined);
            if (!fonteLeScholar && !this.currentCvData.googleScholarLink && existing.googleScholarLink) {
                this.currentCvData.googleScholarLink = existing.googleScholarLink;
            }

            // Preserve custom ID (e o periodo de cada ID, quando houver)
            if (existing.customId !== undefined) {
                this.currentCvData.customId = existing.customId;
            } else {
                this.currentCvData.customId = '';
            }
            if (existing.idPeriodos) this.currentCvData.idPeriodos = existing.idPeriodos;
            // Leitura do Lattes novo sem bolsa (fellowshipUnknown): nao apaga a bolsa
            // que o banco ja conhece.
            const semBolsaNaFonte = !!(this.lastArgs && this.lastArgs.nameLink && this.lastArgs.nameLink.fellowshipUnknown);
            if (semBolsaNaFonte && !this.currentCvData.fellowshipString && existing.fellowshipString) {
                this.currentCvData.fellowshipString = existing.fellowshipString;
                this.currentCvData.fellowshipText = existing.fellowshipText || '';
            }
        } else {
            if (this.currentCvData.customId === undefined) {
                this.currentCvData.customId = '';
            }
        }
        // Grava só este CV no banco de CVs geral (chave própria)
        await this.upsertCV(this.currentCvData, existing);
        if (!silent) this.showToast('CV Salvo no Banco de Dados!');
    },

    // O banco pode ler curriculos pela API? (chaves em lattes_api_parser.js)
    apiNoBancoAtiva: function () {
        const api = window.JCRLattesApi;
        return !!(api && api.ATIVA && api.ATIVA_NO_BANCO !== false);
    },

    // Le um curriculo pela API do Lattes novo (window.JCRLattesApi) e o grava pelo mesmo
    // caminho de um CV aberto na pagina: mesmas estatisticas (calculateReportStats),
    // mesmo extractData e mesmo saveCurrentCV, com todas as protecoes de la (ID de
    // grupo, bolsa ja conhecida, dados do ResearcherID, base do piccTools).
    atualizarCvPelaApi: async function (idLattes) {
        const api = window.JCRLattesApi;
        if (!this.apiNoBancoAtiva()) throw new Error('API do Lattes desligada');
        const cv = api.lerCurriculo(await api.buscarCurriculo(idLattes));
        if (!cv.identificacao.name) throw new Error('currículo sem identificação');
        const U = window.JCRReportUtils;
        const salvas = await new Promise((resolve) => {
            try { chrome.storage.local.get(U.OPCOES_CHAVE, (r) => resolve(r ? r[U.OPCOES_CHAVE] : null)); }
            catch (e) { resolve(null); }
        });
        const o = U.opcoesEfetivas(salvas);
        const ano = new Date().getFullYear();
        const stats = U.calculateReportStats(cv.publications, cv.patentes, cv.eventos, cv.orientacoes, cv.citacoes,
            ano, o.customYears, ano - 5, ano - 10, ano - o.customYears, o.highJcr, o.lowJcr, o.targetAuthorRank);
        const nameLink = Object.assign({}, cv.identificacao, { titulacao: cv.titulacao });

        // saveCurrentCV trabalha sobre o "CV atual" (lastArgs/currentCvData); guarda e
        // devolve o que estava la para nao interferir com quem estiver usando.
        const antes = { lastArgs: this.lastArgs, currentCvData: this.currentCvData };
        try {
            this.lastArgs = { nameLink, stats, lattesInfo: cv.publications, ridStats: null };
            this.extractData(nameLink, stats, cv.publications, null);
            await this.saveCurrentCV(true);
            return { nome: cv.identificacao.name, artigos: cv.publications.length };
        } finally {
            this.lastArgs = antes.lastArgs;
            this.currentCvData = antes.currentCvData;
        }
    },

    // Varios curriculos, um de cada vez, com uma pausa entre eles para nao sobrecarregar
    // o servico. Para na terceira falha seguida: e sinal de que a API saiu do ar ou
    // passou a recusar, e insistir so geraria mais recusas.
    // deveParar (opcional): funcao consultada antes de cada curriculo; devolvendo true, o
    // lote para ali. Os ja atualizados ficam gravados e r.cancelados conta os que faltaram.
    atualizarCvsPelaApi: async function (ids, aoAvancar, deveParar) {
        const validos = (Array.isArray(ids) ? ids : []).filter(id => /^\d{16}$/.test(String(id || '')));
        const r = { atualizados: 0, semId: (Array.isArray(ids) ? ids.length : 0) - validos.length, falhas: [], cancelados: 0 };
        let seguidas = 0;
        for (let i = 0; i < validos.length; i++) {
            if (typeof deveParar === 'function' && deveParar()) {
                r.cancelados = validos.length - i;
                break;
            }
            try {
                await this.atualizarCvPelaApi(validos[i]);
                r.atualizados++;
                seguidas = 0;
            } catch (e) {
                r.falhas.push({ id: validos[i], erro: String(e && e.message || e) });
                if (++seguidas >= 3) {
                    validos.slice(i + 1).forEach(id => r.falhas.push({ id, erro: 'não tentado (API falhando)' }));
                    break;
                }
            }
            if (typeof aoAvancar === 'function') aoAvancar(i + 1, validos.length);
            if (i < validos.length - 1) await new Promise(res => setTimeout(res, 400));
        }
        return r;
    },

    // Le uma lista colada pelo usuario: IDs Lattes de 16 digitos soltos ou dentro de um
    // endereco (lattes.cnpq.br/<id>, busca-cv-lattes.cnpq.br/curriculo/<id>, ...),
    // separados por linha, espaco, virgula ou ponto e virgula. Devolve os IDs sem
    // repeticao, na ordem da lista, e os trechos em que nenhum ID foi achado (o endereco
    // antigo do buscatextual, com id=K..., nao traz o ID de 16 digitos).
    _idsLattesDaLista: function (texto) {
        const ids = [], vistos = new Set(), naoReconhecidos = [];
        String(texto || '').split(/[\s,;]+/).forEach(t => {
            if (!t) return;
            const achados = t.match(/(?<!\d)\d{16}(?!\d)/g);
            if (!achados) { naoReconhecidos.push(t); return; }
            achados.forEach(id => { if (!vistos.has(id)) { vistos.add(id); ids.push(id); } });
        });
        return { ids, naoReconhecidos };
    },

    // customId com mais um ID de grupo (ou varios, separados por virgula), sem repetir.
    _comIdDeGrupo: function (customId, grupo) {
        const atuais = String(customId || '').split(',').map(s => s.trim()).filter(Boolean);
        String(grupo || '').split(',').map(s => s.trim()).filter(Boolean)
            .forEach(id => { if (!atuais.includes(id)) atuais.push(id); });
        return atuais.join(', ');
    },

    // Carrega (ou atualiza) pela API do Lattes os curriculos de uma lista de IDs e marca
    // todos com o ID de grupo. Usa atualizarCvsPelaApi, portanto o mesmo caminho de
    // gravacao de um CV aberto na pagina. pularExistentes: quem ja esta no banco nao e
    // lido de novo, so recebe o ID. O ID de grupo vai para todo CV da lista que estiver no
    // banco ao fim, inclusive os que ja estavam e falharam na leitura.
    carregarCvsPorLista: async function (ids, grupoId, opcoes, aoAvancar, deveParar) {
        const lista = (Array.isArray(ids) ? ids : []).filter(id => /^\d{16}$/.test(String(id || '')));
        const pular = !!(opcoes && opcoes.pularExistentes);
        const doBanco = (db) => new Set(db.filter(cv => !cv.isProcesso && cv.lattesId).map(cv => String(cv.lattesId)));
        const antes = doBanco(await this.getDB(false));
        const aLer = pular ? lista.filter(id => !antes.has(id)) : lista;
        const r = await this.atualizarCvsPelaApi(aLer, aoAvancar, deveParar);
        r.pulados = lista.length - aLer.length;

        const depois = await this.getDB(false);
        const presentes = doBanco(depois);
        r.novos = lista.filter(id => !antes.has(id) && presentes.has(id)).length;
        r.comId = 0;
        const grupo = String(grupoId || '').trim();
        if (grupo) {
            const mudados = [];
            const marcados = new Set();
            depois.forEach(cv => {
                if (cv.isProcesso || !lista.includes(String(cv.lattesId || ''))) return;
                marcados.add(String(cv.lattesId));
                const novo = this._comIdDeGrupo(cv.customId, grupo);
                if (novo !== String(cv.customId || '')) { cv.customId = novo; mudados.push(cv); }
            });
            if (mudados.length) await this.saveCVs(mudados);
            r.comId = marcados.size;
        }
        return r;
    },

    // A data ISO cai no dia de hoje (no fuso do navegador)?
    _ehHoje: function (iso, agora) {
        if (!iso) return false;
        const d = new Date(iso), h = agora || new Date();
        if (isNaN(d.getTime())) return false;
        return d.getFullYear() === h.getFullYear() && d.getMonth() === h.getMonth() && d.getDate() === h.getDate();
    },

    // Dados do ResearcherID ja gravados HOJE para este pesquisador, ou null. A busca no
    // ResearcherID abre uma aba oculta no Web of Science e leva dezenas de segundos:
    // nao vale repeti-la a cada leitura do curriculo no mesmo dia.
    ridGravadoHoje: async function (name, lattesId) {
        try {
            const cv = this._acharPesquisador(await this.getDB(false), name, lattesId, c => !c.isProcesso);
            if (!cv || !this._ehHoje(cv.ridUpdatedAt)) return null;
            const r = cv.ridStats;
            if (!r || r.hIndex === undefined || r.hIndex === null) return null;
            return Object.assign({}, r, { atualizadoEm: cv.ridUpdatedAt });
        } catch (e) {
            return null;
        }
    },

    // Metricas do Scopus ja gravadas HOJE para este pesquisador e este Scopus ID, ou null.
    scopusGravadoHoje: async function (name, lattesId, scopusId) {
        try {
            const cv = this._acharPesquisador(await this.getDB(false), name, lattesId, c => !c.isProcesso);
            if (!cv || !this._ehHoje(cv.scopusUpdatedAt)) return null;
            if (scopusId && String(cv.scopusAuthorId || '') !== String(scopusId)) return null;
            const s = cv.scopusStats;
            if (!s || s.hIndex === undefined || s.hIndex === null) return null;
            return Object.assign({}, s, { atualizadoEm: cv.scopusUpdatedAt });
        } catch (e) {
            return null;
        }
    },

    // Metricas do Google Scholar ja gravadas HOJE para este pesquisador, ou null (mesma
    // regra do ResearcherID: nao repetir a busca no mesmo dia).
    scholarGravadoHoje: async function (name, lattesId) {
        try {
            const cv = this._acharPesquisador(await this.getDB(false), name, lattesId, c => !c.isProcesso);
            if (!cv || !this._ehHoje(cv.scholarUpdatedAt)) return null;
            const s = cv.scholarStats;
            if (!s || s.hIndex === undefined || s.hIndex === null) return null;
            // so vale reaproveitar uma leitura completa e feita pela contagem por lotes: as da
            // primeira versao paravam em 100 publicacoes
            if (s.metodo !== 2 || s.completo === false) return null;
            return Object.assign({}, s, { atualizadoEm: cv.scholarUpdatedAt });
        } catch (e) {
            return null;
        }
    },

    // Dialogo "Carregar CVs por lista" da pagina do banco: caixa para colar IDs Lattes ou
    // enderecos de CVs, campo do ID de grupo (com os IDs ja usados como sugestao) e a
    // opcao de nao reler quem ja esta no banco. A leitura e pela API do Lattes, um CV de
    // cada vez; durante ela o botao principal cancela. aoFechar(grupoId) e chamado ao
    // fechar depois de uma leitura, para a pagina remontar a tabela. Sem handler inline:
    // a CSP da pagina da extensao bloqueia.
    dialogoCarregarLista: function (targetTab, idsExistentes, aoFechar) {
        const alvo = (targetTab && !targetTab.closed && targetTab.document) ? targetTab : window;
        const doc = alvo.document;
        if (!doc || !doc.body) return;
        const el = (tag, css, texto) => {
            const e = doc.createElement(tag);
            if (css) e.style.cssText = css;
            if (texto !== undefined) e.textContent = texto;
            return e;
        };
        const estiloBtn = 'padding: 8px 16px; border-radius: 4px; cursor: pointer; font-weight: bold;';
        const btnPrincipal = estiloBtn + ' background: #16a085; color: white; border: none;';
        const btnNeutro = estiloBtn + ' background: #ECEFF1; color: #37474F; border: 1px solid #CFD8DC;';

        const fundo = el('div', 'position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 10000; display: flex; align-items: center; justify-content: center;');
        const cartao = el('div', 'background: #fff; border-radius: 8px; padding: 22px; width: min(640px, 92vw); max-height: 90vh; overflow: auto; box-shadow: 0 8px 30px rgba(0,0,0,0.35); font-family: \'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; color: #333; box-sizing: border-box;');
        const titulo = el('h3', 'margin: 0 0 10px 0; color: #16a085;', '⚡ Carregar CVs por lista');
        const explica = el('p', 'margin: 0 0 12px 0; font-size: 0.9em; line-height: 1.5; color: #555;');
        explica.textContent = 'Cole os IDs Lattes (16 dígitos) ou os endereços dos currículos que contêm o ID, '
            + 'um por linha ou separados por espaço, vírgula ou ponto e vírgula. Os currículos são lidos '
            + 'diretamente da base do CNPq, um de cada vez, sem abrir abas.';

        const area = el('textarea', 'width: 100%; height: 150px; padding: 10px; border: 1px solid #A3E4D7; border-radius: 6px; font-family: Consolas, monospace; font-size: 13px; resize: vertical; box-sizing: border-box; line-height: 1.5;');
        area.placeholder = '1234567890123456\nhttp://lattes.cnpq.br/1234567890123456\nhttps://busca-cv-lattes.cnpq.br/curriculo/1234567890123456';
        const contagem = el('div', 'margin-top: 6px; font-size: 0.85em; color: #777; min-height: 1.2em;');

        const linhaId = el('div', 'display: flex; align-items: center; gap: 8px; margin-top: 14px;');
        const rotuloId = el('label', 'font-weight: bold; font-size: 0.9em; white-space: nowrap;', 'ID do grupo:');
        const inputId = el('input', 'flex: 1; padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; font-size: 0.95em;');
        inputId.type = 'text';
        inputId.placeholder = 'ex.: DEPTO (opcional)';
        inputId.title = 'Este ID é acrescentado a todos os CVs da lista que estiverem no banco ao final, sem apagar os IDs que eles já têm.';
        const listaSugestoes = doc.createElement('datalist');
        listaSugestoes.id = 'jcr-lista-ids-grupo';
        (Array.isArray(idsExistentes) ? idsExistentes : []).forEach(id => {
            const o = doc.createElement('option'); o.value = id; listaSugestoes.appendChild(o);
        });
        inputId.setAttribute('list', listaSugestoes.id);
        rotuloId.appendChild(listaSugestoes);
        linhaId.appendChild(rotuloId);
        linhaId.appendChild(inputId);

        const linhaPular = el('label', 'display: flex; align-items: center; gap: 6px; margin-top: 10px; font-size: 0.9em; cursor: pointer;');
        const caixaPular = doc.createElement('input');
        caixaPular.type = 'checkbox';
        linhaPular.appendChild(caixaPular);
        linhaPular.appendChild(doc.createTextNode('Não reler os CVs que já estão no banco (só recebem o ID)'));

        const progresso = el('div', 'margin-top: 14px; font-size: 0.9em; line-height: 1.5; display: none;');
        const barra = el('div', 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px;');
        const btnCarregar = el('button', btnPrincipal, 'Carregar');
        const btnFechar = el('button', btnNeutro, 'Fechar');
        barra.appendChild(btnFechar);
        barra.appendChild(btnCarregar);

        [titulo, explica, area, contagem, linhaId, linhaPular, progresso, barra].forEach(n => cartao.appendChild(n));
        fundo.appendChild(cartao);
        doc.body.appendChild(fundo);
        area.focus();

        let lidos = this._idsLattesDaLista('');
        const atualizarContagem = () => {
            lidos = this._idsLattesDaLista(area.value);
            const partes = [`${lidos.ids.length} ID(s) Lattes reconhecido(s)`];
            if (lidos.naoReconhecidos.length) {
                const amostra = lidos.naoReconhecidos.slice(0, 3).map(t => t.length > 40 ? t.slice(0, 40) + '…' : t).join('  ');
                partes.push(`${lidos.naoReconhecidos.length} trecho(s) sem ID ignorado(s): ${amostra}${lidos.naoReconhecidos.length > 3 ? ' …' : ''}`);
            }
            contagem.textContent = area.value.trim() ? partes.join(' · ') : '';
            contagem.style.color = lidos.naoReconhecidos.length ? '#E65100' : '#777';
            btnCarregar.disabled = lidos.ids.length === 0;
            btnCarregar.style.opacity = btnCarregar.disabled ? '0.5' : '1';
        };
        area.addEventListener('input', atualizarContagem);
        atualizarContagem();

        let estado = 'editando';   // editando | lendo | concluido
        let cancelar = false;
        let grupoUsado = '';
        const fechar = () => {
            if (estado === 'lendo') return;   // cancelar antes de fechar
            if (fundo.parentNode) fundo.parentNode.removeChild(fundo);
            doc.removeEventListener('keydown', esc);
            if (estado === 'concluido' && typeof aoFechar === 'function') aoFechar(grupoUsado);
        };
        const esc = (e) => { if (e.key === 'Escape') fechar(); };
        doc.addEventListener('keydown', esc);
        btnFechar.addEventListener('click', fechar);
        fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });

        btnCarregar.addEventListener('click', async () => {
            if (estado === 'lendo') {
                cancelar = true;
                btnCarregar.disabled = true;
                btnCarregar.textContent = 'Cancelando…';
                return;
            }
            if (estado === 'concluido' || lidos.ids.length === 0) return;
            estado = 'lendo';
            grupoUsado = inputId.value.trim();
            [area, inputId, caixaPular].forEach(c => { c.disabled = true; });
            btnFechar.disabled = true;
            btnFechar.style.opacity = '0.5';
            btnCarregar.textContent = '✖ Cancelar leitura';
            btnCarregar.style.background = '#c0392b';
            progresso.style.display = 'block';
            progresso.style.color = '#333';
            progresso.textContent = `Lendo 0 de ${lidos.ids.length}…`;

            let r = null, erro = null;
            try {
                r = await this.carregarCvsPorLista(lidos.ids, grupoUsado, { pularExistentes: caixaPular.checked },
                    (feitos, total) => { if (!cancelar) progresso.textContent = `Lendo ${feitos} de ${total}…`; },
                    () => cancelar);
            } catch (e) {
                erro = e;
            }

            estado = 'concluido';
            btnFechar.disabled = false;
            btnFechar.style.opacity = '1';
            btnCarregar.style.display = 'none';
            progresso.innerHTML = '';
            if (erro) {
                progresso.style.color = '#c62828';
                progresso.textContent = 'Erro: ' + String(erro && erro.message || erro);
                return;
            }
            const linhas = [`${r.atualizados} currículo(s) lido(s) e gravado(s), ${r.novos} novo(s) no banco.`];
            if (r.pulados) linhas.push(`${r.pulados} já estava(m) no banco e não foi(ram) relido(s).`);
            if (r.cancelados) linhas.push(`${r.cancelados} não lido(s): leitura cancelada.`);
            if (grupoUsado) linhas.push(`ID "${grupoUsado}" em ${r.comId} CV(s).`);
            linhas.forEach(t => progresso.appendChild(el('div', '', t)));
            if (r.falhas.length) {
                const titFalhas = el('div', 'margin-top: 8px; color: #E65100; font-weight: bold;', `${r.falhas.length} com falha:`);
                const caixaFalhas = el('textarea', 'width: 100%; height: 80px; margin-top: 4px; font-family: Consolas, monospace; font-size: 12px; box-sizing: border-box; color: #555;');
                caixaFalhas.readOnly = true;
                caixaFalhas.value = r.falhas.map(f => `${f.id}  ${f.erro}`).join('\n');
                progresso.appendChild(titFalhas);
                progresso.appendChild(caixaFalhas);
                console.warn('[JCRLattes] Falhas ao carregar CVs pela API:', r.falhas);
            }
            btnFechar.focus();
        });
    },

    // Dialogo "Limpar IDs": uma caixa por ID de grupo dos CVs escolhidos. Marcada = todos
    // os CVs tem o ID; cinza (indeterminada) = so alguns. A caixa desmarcada indica o ID
    // a tirar de todos os CVs que o tem; a cinza, clicada, alterna entre desmarcada e
    // cinza (nunca acrescenta o ID a quem nao o tem). Resolve a lista de IDs a tirar, ou
    // null se cancelado. Sem handler inline: a CSP da pagina da extensao bloqueia.
    dialogoLimparIds: function (targetTab, cvs) {
        return new Promise((resolve) => {
            const alvo = (targetTab && !targetTab.closed && targetTab.document) ? targetTab : window;
            const doc = alvo.document;
            if (!doc || !doc.body) { resolve(null); return; }
            const el = (tag, css, texto) => {
                const e = doc.createElement(tag);
                if (css) e.style.cssText = css;
                if (texto !== undefined) e.textContent = texto;
                return e;
            };
            const lista = Array.isArray(cvs) ? cvs : [];
            const ids = this._idsDoConjunto(lista);
            const estiloBtn = 'padding: 8px 16px; border-radius: 4px; cursor: pointer; font-weight: bold;';

            const fundo = el('div', 'position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 10000; display: flex; align-items: center; justify-content: center;');
            const cartao = el('div', 'background: #fff; border-radius: 8px; padding: 22px; width: min(480px, 92vw); max-height: 90vh; overflow: auto; box-shadow: 0 8px 30px rgba(0,0,0,0.35); font-family: \'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; color: #333; box-sizing: border-box;');
            const titulo = el('h3', 'margin: 0 0 8px 0; color: #E65100;', '\u{1F9F9} Limpar IDs');
            const nomeUnico = lista.length === 1 ? (lista[0].name || '') : '';
            const explica = el('p', 'margin: 0 0 12px 0; font-size: 0.9em; line-height: 1.5; color: #555;');
            explica.textContent = (nomeUnico ? `${nomeUnico}. ` : `${lista.length} CVs selecionados. `)
                + 'Desmarque os IDs que devem ser retirados.'
                + (lista.length > 1 ? ' Caixa cinza: só alguns dos CVs têm o ID.' : '');

            const caixas = el('div', 'display: flex; flex-direction: column; gap: 6px; max-height: 50vh; overflow: auto; padding: 8px 10px; border: 1px solid #FFE0B2; border-radius: 6px; background: #FFFBF5;');
            const itens = ids.map(info => {
                const linha = el('label', 'display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 0.95em;');
                const cx = doc.createElement('input');
                cx.type = 'checkbox';
                const parcial = !info.todos;
                const fixar = (tirar) => {
                    cx.checked = !tirar && !parcial;
                    cx.indeterminate = !tirar && parcial;
                    nome.style.textDecoration = tirar ? 'line-through' : 'none';
                    nome.style.color = tirar ? '#c62828' : '#333';
                };
                const nome = el('span', '', info.id);
                const conta = el('span', 'color: #888; font-size: 0.85em;', lista.length > 1 ? `(${info.quantos} de ${lista.length})` : '');
                const item = { id: info.id, tirar: false, fixar: null };
                item.fixar = (t) => { item.tirar = t; fixar(t); atualizar(); };
                cx.addEventListener('click', (e) => {
                    e.preventDefault();   // o estado e controlado aqui (inclusive o cinza)
                    setTimeout(() => item.fixar(!item.tirar), 0);
                });
                linha.appendChild(cx); linha.appendChild(nome); linha.appendChild(conta);
                caixas.appendChild(linha);
                fixar(false);
                return item;
            });

            const atalhos = el('div', 'display: flex; gap: 12px; margin-top: 8px; font-size: 0.85em;');
            const link = (texto, fn) => {
                const a = el('a', 'color: #1565C0; cursor: pointer; text-decoration: underline;', texto);
                a.addEventListener('click', fn);
                return a;
            };
            atalhos.appendChild(link('Desmarcar todos', () => itens.forEach(i => i.fixar(true))));
            atalhos.appendChild(link('Restaurar', () => itens.forEach(i => i.fixar(false))));

            const resumo = el('div', 'margin-top: 10px; font-size: 0.85em; color: #777; min-height: 1.2em;');
            const barra = el('div', 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px;');
            const btnCancelar = el('button', estiloBtn + ' background: #ECEFF1; color: #37474F; border: 1px solid #CFD8DC;', 'Cancelar');
            const btnLimpar = el('button', estiloBtn + ' background: #E65100; color: white; border: none;', 'Limpar');
            barra.appendChild(btnCancelar); barra.appendChild(btnLimpar);

            function atualizar() {
                const tirar = itens.filter(i => i.tirar).map(i => i.id);
                const afetados = lista.filter(cv => String(cv.customId || '').split(',').map(s => s.trim()).some(id => tirar.includes(id))).length;
                resumo.textContent = tirar.length
                    ? `Serão retirados: ${tirar.join(', ')}` + (lista.length > 1 ? ` (${afetados} CV(s) mudam).` : '.')
                    : 'Nenhum ID desmarcado.';
                btnLimpar.disabled = tirar.length === 0;
                btnLimpar.style.opacity = btnLimpar.disabled ? '0.5' : '1';
            }

            [titulo, explica, caixas, atalhos, resumo, barra].forEach(n => cartao.appendChild(n));
            fundo.appendChild(cartao);
            doc.body.appendChild(fundo);
            atualizar();

            const terminar = (valor) => {
                if (fundo.parentNode) fundo.parentNode.removeChild(fundo);
                doc.removeEventListener('keydown', esc);
                resolve(valor);
            };
            const esc = (e) => { if (e.key === 'Escape') terminar(null); };
            doc.addEventListener('keydown', esc);
            btnCancelar.addEventListener('click', () => terminar(null));
            fundo.addEventListener('click', (e) => { if (e.target === fundo) terminar(null); });
            btnLimpar.addEventListener('click', () => {
                const tirar = itens.filter(i => i.tirar).map(i => i.id);
                if (tirar.length) terminar(tirar);
            });
        });
    },

    showAlert: function (msg, targetTab = null) {
        if (targetTab && !targetTab.closed && typeof targetTab.alert === 'function') {
            targetTab.alert(msg);
        } else if (typeof window !== 'undefined' && typeof window.alert === 'function') {
            window.alert(msg);
        }
    },

    showConfirm: function (msg, targetTab = null) {
        if (targetTab && !targetTab.closed && typeof targetTab.confirm === 'function') {
            return targetTab.confirm(msg);
        } else if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
            return window.confirm(msg);
        }
        return false;
    },

    // Dialogo do backup de propostas: explicacao + caixa para incluir os documentos em
    // HTML + OK. Um confirm() nativo nao aceita caixa de selecao, entao e montado no
    // documento da aba (sem handler inline: a CSP da pagina da extensao bloqueia).
    // Resolve { ok, comHtml }; o valor da caixa fica guardado nas configuracoes.
    // Lista dos numeros de processo pronta para colar no campo "Processos" da barra do
    // piccTools, na planilha de julgamento. Aquele campo aceita espaco, virgula ou ponto
    // e virgula como separador; usamos espaco, que e o que o placeholder dele pede.
    // `origem` so descreve de onde veio a lista (selecao ou tabela inteira).
    mostrarListaProcessos: function (targetTab, processos, origem) {
        const alvo = (targetTab && !targetTab.closed && targetTab.document) ? targetTab
                   : ((typeof window !== 'undefined' && window.document) ? window : null);
        const doc = alvo && alvo.document;
        if (!doc || !doc.body) return;

        const lista = (Array.isArray(processos) ? processos : []).join(' ');

        const fundo = doc.createElement('div');
        fundo.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 10000; display: flex; align-items: center; justify-content: center;';

        const cartao = doc.createElement('div');
        cartao.style.cssText = 'background: #fff; border-radius: 8px; padding: 22px; width: min(620px, 92vw); box-shadow: 0 8px 30px rgba(0,0,0,0.35); font-family: \'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; color: #333;';

        const titulo = doc.createElement('h3');
        titulo.textContent = '\u{1F4CB} Processos para extração';
        titulo.style.cssText = 'margin: 0 0 10px 0; color: #1565C0;';

        const texto = doc.createElement('p');
        texto.style.cssText = 'margin: 0 0 14px 0; font-size: 0.9em; line-height: 1.5; color: #555;';
        texto.innerHTML = 'Cole no campo <strong>Processos</strong> da barra do piccTools, na planilha de julgamento, '
            + 'e extraia somente estas propostas.<br><span style="color:#777;">'
            + processos.length + ' processo(s) — ' + origem + '.</span>';

        const area = doc.createElement('textarea');
        area.readOnly = true;
        area.value = lista;
        area.style.cssText = 'width: 100%; height: 110px; padding: 10px; border: 1px solid #90CAF9; border-radius: 6px; font-family: Consolas, monospace; font-size: 13px; resize: vertical; box-sizing: border-box; background: #F5F9FF; color: #333; line-height: 1.5;';

        const barra = doc.createElement('div');
        barra.style.cssText = 'display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 16px;';

        const aviso = doc.createElement('span');
        aviso.style.cssText = 'font-size: 0.85em; font-weight: bold; color: #2E7D32; visibility: hidden;';
        aviso.textContent = '✓ Copiado';

        const acoes = doc.createElement('div');
        acoes.style.cssText = 'display: flex; gap: 10px;';

        const btnCopiar = doc.createElement('button');
        btnCopiar.textContent = '\u{1F4CB} Copiar';
        btnCopiar.style.cssText = 'padding: 8px 16px; background: #1565C0; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;';

        const btnFechar = doc.createElement('button');
        btnFechar.textContent = 'Fechar';
        btnFechar.style.cssText = 'padding: 8px 16px; background: #ECEFF1; color: #37474F; border: 1px solid #CFD8DC; border-radius: 4px; cursor: pointer; font-weight: bold;';

        const fechar = () => { if (fundo.parentNode) fundo.parentNode.removeChild(fundo); };

        btnCopiar.addEventListener('click', async () => {
            let copiou = false;
            try {
                if (alvo.navigator && alvo.navigator.clipboard) {
                    await alvo.navigator.clipboard.writeText(lista);
                    copiou = true;
                }
            } catch (e) { /* sem permissao de clipboard: cai no execCommand */ }
            if (!copiou) {
                // Fallback para quando a aba nao tem acesso a API de clipboard
                area.select();
                try { copiou = doc.execCommand('copy'); } catch (e) { copiou = false; }
            }
            aviso.textContent = copiou ? '✓ Copiado' : 'Copie com Ctrl+C (texto já selecionado)';
            aviso.style.color = copiou ? '#2E7D32' : '#E65100';
            aviso.style.visibility = 'visible';
            if (!copiou) area.select();
        });

        btnFechar.addEventListener('click', fechar);
        fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
        doc.addEventListener('keydown', function esc(e) {
            if (e.key === 'Escape') { fechar(); doc.removeEventListener('keydown', esc); }
        });

        acoes.appendChild(btnCopiar);
        acoes.appendChild(btnFechar);
        barra.appendChild(aviso);
        barra.appendChild(acoes);
        cartao.appendChild(titulo);
        cartao.appendChild(texto);
        cartao.appendChild(area);
        cartao.appendChild(barra);
        fundo.appendChild(cartao);
        doc.body.appendChild(fundo);

        area.focus();
        area.select();
    },

    perguntarOpcoesBackup: function (targetTab = null) {
        return new Promise((resolve) => {
            const alvo = (targetTab && !targetTab.closed && targetTab.document) ? targetTab
                       : ((typeof window !== 'undefined' && window.document) ? window : null);
            const doc = alvo && alvo.document;
            const marcadoInicial = this.exportIncludeHtml !== false;
            if (!doc || !doc.body) { resolve({ ok: true, comHtml: marcadoInicial }); return; }

            const fundo = doc.createElement('div');
            fundo.style.cssText = 'position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 10000; display: flex; align-items: center; justify-content: center;';

            const cartao = doc.createElement('div');
            cartao.style.cssText = 'background: #fff; border-radius: 8px; padding: 22px; width: min(520px, 92vw); box-shadow: 0 8px 30px rgba(0,0,0,0.35); font-family: \'Segoe UI\', Tahoma, Geneva, Verdana, sans-serif; color: #333;';

            const titulo = doc.createElement('h3');
            titulo.textContent = '\u{1F4BE} Backup das propostas';
            titulo.style.cssText = 'margin: 0 0 10px 0; color: #1565C0;';

            const texto = doc.createElement('p');
            texto.style.cssText = 'margin: 0 0 16px 0; font-size: 0.9em; line-height: 1.5; color: #555;';
            texto.textContent = 'O backup sempre leva os dados das propostas. Os documentos em HTML '
                + '(pareceres ad hoc, CV congelado e CVs da equipe) sao opcionais: incluir deixa o '
                + 'arquivo autossuficiente, mas bem maior. Se voce sincroniza a pasta piccData, pode '
                + 'deixar de fora e apontar a pasta no relatorio da proposta (botao \u{1F4C1}).';

            const rotulo = doc.createElement('label');
            rotulo.style.cssText = 'display: flex; align-items: flex-start; gap: 10px; cursor: pointer; background: #F5F7FA; border: 1px solid #CFD8DC; border-radius: 6px; padding: 12px; font-size: 0.92em;';

            const caixa = doc.createElement('input');
            caixa.type = 'checkbox';
            caixa.checked = marcadoInicial;
            caixa.style.cssText = 'width: 16px; height: 16px; margin-top: 2px; cursor: pointer; accent-color: #1565C0;';

            const textoCaixa = doc.createElement('span');
            textoCaixa.innerHTML = '<strong>Incluir os documentos em HTML</strong>'
                + '<br><span style="color:#777; font-size:0.9em;">Pareceres ad hoc, CV congelado e CVs da equipe.</span>';

            rotulo.appendChild(caixa);
            rotulo.appendChild(textoCaixa);

            const barra = doc.createElement('div');
            barra.style.cssText = 'display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;';

            const btnCancelar = doc.createElement('button');
            btnCancelar.textContent = 'Cancelar';
            btnCancelar.style.cssText = 'padding: 8px 16px; border: 1px solid #B0BEC5; background: #fff; border-radius: 4px; cursor: pointer; font-weight: bold;';

            const btnOk = doc.createElement('button');
            btnOk.textContent = 'OK';
            btnOk.style.cssText = 'padding: 8px 22px; border: none; background: #1565C0; color: #fff; border-radius: 4px; cursor: pointer; font-weight: bold;';

            barra.appendChild(btnCancelar);
            barra.appendChild(btnOk);
            cartao.appendChild(titulo);
            cartao.appendChild(texto);
            cartao.appendChild(rotulo);
            cartao.appendChild(barra);
            fundo.appendChild(cartao);
            doc.body.appendChild(fundo);

            let encerrado = false;
            const fechar = (ok) => {
                if (encerrado) return;
                encerrado = true;
                const comHtml = caixa.checked;
                if (fundo.parentNode) fundo.parentNode.removeChild(fundo);
                if (ok) {
                    this.exportIncludeHtml = comHtml;
                    this.saveSettings();
                }
                resolve({ ok, comHtml });
            };

            btnOk.addEventListener('click', () => fechar(true));
            btnCancelar.addEventListener('click', () => fechar(false));
            fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(false); });
            fundo.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') fechar(false);
                else if (e.key === 'Enter') fechar(true);
            });
            btnOk.focus();
        });
    },

    // Abre o relatório individual do CV atualmente exibido na página do Lattes
    viewCurrentReport: function () {
        if (this.lastArgs) {
            this.extractData(this.lastArgs.nameLink, this.lastArgs.stats, this.lastArgs.lattesInfo, this.lastArgs.ridStats);
        }
        if (!this.currentCvData) {
            this.showAlert('Os dados do CV ainda estão sendo carregados. Tente novamente em instantes.');
            return;
        }
        const newTab = window.open('', '_blank');
        if (!newTab) {
            this.showAlert('Por favor, permita pop-ups para abrir o relatório.');
            return;
        }
        this.renderCVReport(this.currentCvData, newTab);
    },

    clearDB: async function (silent = false, isProcessoOnly = false, targetTab = null) {
        const confirmMsg = isProcessoOnly 
            ? "Tem certeza que deseja apagar TODAS as Propostas e CVs salvos do piccTools?" 
            : "Tem certeza que deseja apagar todos os CVs e Propostas salvas?";
        if (silent || this.showConfirm(confirmMsg, targetTab)) {
            const allItems = await new Promise(res => chrome.storage.local.get(null, res)) || {};
            const cvPrefix = this.cvKeyPrefix || 'jcr_cv:';
            const procPrefix = this.procKeyPrefix || 'jcr_proc:';
            const piccCvPrefix = this.piccCvPrefix || 'jcr_picc_cv:';
            const blobPrefix = this.procBlobPrefix || 'jcr_proc_blob:';
            const keysToRemove = new Set();

            Object.keys(allItems).forEach(k => {
                const val = allItems[k];
                // ATENCAO: 'jcr_proc_blob:' NAO comeca com 'jcr_proc:' — o separador do
                // primeiro e '_', nao ':'. Por isso o blob precisa do seu proprio teste;
                // sem ele sobrevivia aos dois botoes de limpar, e e justamente o que mais
                // pesa no storage (PDF da proposta em base64, HTML dos pareceres, CV
                // congelado e os CVs dos membros). Excluir uma proposta sozinha ja levava
                // o blob junto (removeCVs); so a limpeza geral o esquecia.
                const isProcKey = k.startsWith(procPrefix) || k.startsWith(cvPrefix + 'proc:');
                const isBlobKey = k.startsWith(blobPrefix);
                const isPiccCvKey = k.startsWith(piccCvPrefix);
                const isCvKey = k.startsWith(cvPrefix);

                if (isProcessoOnly) {
                    if (isProcKey || isBlobKey || isPiccCvKey) {
                        keysToRemove.add(k);
                    } else if (val && typeof val === 'object') {
                        if (val.isProcesso || val.processId) keysToRemove.add(k);
                    }
                } else {
                    if (isProcKey || isBlobKey || isPiccCvKey || isCvKey) {
                        keysToRemove.add(k);
                    } else if (val && typeof val === 'object') {
                        if (val.isProcesso || val.processId || val.lattesId || val.publications) keysToRemove.add(k);
                    }
                }
            });

            // A chave legada jcr_cv_database e do banco de CVs: propostas nunca foram
            // gravadas nela, entao limpar as propostas nao mexe nesse array.
            if (!isProcessoOnly && allItems[this.dbKey] && Array.isArray(allItems[this.dbKey])) {
                keysToRemove.add(this.dbKey);
            }

            const keysArray = Array.from(keysToRemove);
            if (keysArray.length > 0) {
                await new Promise(res => chrome.storage.local.remove(keysArray, res));
            }

            if (!silent) this.showToast(isProcessoOnly ? 'Banco de Propostas e CVs do piccTools limpo com sucesso!' : 'Banco de Dados de CVs e Propostas limpo com sucesso!');
        }
    },

    toggleAutoSave: function () {
        this.autoSave = !this.autoSave;
        this.saveSettings();
        if (this.autoSave) {
            this.saveCurrentCV(); // Save immediately if turned on
        }
        const mount = document.getElementById('jcr-db-tools-mount');
        if (mount) this.renderUI('jcr-db-tools-mount');
    },

    getJaccardSimilarity: function(str1, str2, cacheMap) {
        if (!str1 || !str2) return 0;

        const getSet = (str) => {
            if (cacheMap && cacheMap.has(str)) return cacheMap.get(str);
            const normalize = s => s.toLowerCase().replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2);
            const set = new Set(normalize(str));
            if (cacheMap) cacheMap.set(str, set);
            return set;
        };

        const set1 = getSet(str1);
        const set2 = getSet(str2);

        if (set1.size === 0 && set2.size === 0) return 1;
        if (set1.size === 0 || set2.size === 0) return 0;

        let intersectionSize = 0;
        const [smallerSet, largerSet] = set1.size < set2.size ? [set1, set2] : [set2, set1];
        for (const x of smallerSet) {
            if (largerSet.has(x)) intersectionSize++;
        }
        
        const unionSize = set1.size + set2.size - intersectionSize;
        return intersectionSize / unionSize;
    },

    deduplicateItems: function(items, exactKey, textKey, threshold = 0.8) {
        const unique = [];
        const cacheMap = new Map();
        for (const item of items) {
            let isDuplicate = false;
            for (const existing of unique) {
                // Exact match (e.g. DOI or registration number)
                if (exactKey && item[exactKey] && existing[exactKey] && item[exactKey] === existing[exactKey]) {
                    isDuplicate = true;
                    break;
                }
                // Fuzzy match using textKey (e.g. reference)
                if (textKey && item[textKey] && existing[textKey]) {
                    const sim = this.getJaccardSimilarity(item[textKey], existing[textKey], cacheMap);
                    if (sim > threshold) {
                        isDuplicate = true;
                        break;
                    }
                }
            }
            if (!isDuplicate) {
                unique.push(item);
            }
        }
        return unique;
    },

    isCaMemberAuthValid: function () {
        return new Promise((resolve) => {
            if (typeof chrome === 'undefined' || !chrome.storage?.local) { resolve(false); return; }
            chrome.storage.local.get(['jcr_ca_member_auth'], (result) => {
                if (chrome.runtime?.lastError || !result || !result['jcr_ca_member_auth']) {
                    resolve(false);
                    return;
                }
                const auth = result['jcr_ca_member_auth'];
                if (auth && auth.isCaMember === true && auth.validUntil && Date.now() < auth.validUntil) {
                    resolve(true);
                } else {
                    resolve(false);
                }
            });
        });
    },

    viewDB: async function (existingTab = null, options = null) {
        await this.carregarOpcoesGlobais();
        if (options !== null && options !== undefined) {
            if (typeof options === 'boolean') {
                options = { processOnly: options };
            }
            this._activeDbOptions = options;
        } else {
            options = this._activeDbOptions || {};
        }

        const isProcessoOnly = !!(options.processOnly || options.isProcesso);

        if (isProcessoOnly) {
            const isCaValid = await this.isCaMemberAuthValid();
            if (!isCaValid) {
                if (existingTab && !existingTab.closed && typeof existingTab.close === 'function') {
                    try { existingTab.close(); } catch (e) {}
                }
                return;
            }
        }

        // Fora da página da extensão (ou seja, chamado de um content script), abre a página
        // dedicada db.html em vez de um about:blank. Um about:blank aberto por content script
        // herda a origem do CNPq, que tem zoom próprio no Chrome — daí a tabela aparecer com
        // tamanho diferente conforme o caminho de abertura. Com origem única (chrome-extension://)
        // todas as aberturas ficam idênticas e há um só caminho de renderização.
        const isExtensionPage = typeof location !== 'undefined' && location.protocol === 'chrome-extension:';
        if (!existingTab && !isExtensionPage) {
            try {
                chrome.runtime.sendMessage({
                    action: 'open_db_page',
                    view: isProcessoOnly ? 'propostas' : 'cvs'
                }, (res) => {
                    const err = chrome.runtime.lastError ? chrome.runtime.lastError.message
                              : (res && res.success === false ? res.error : null);
                    if (err) {
                        console.warn('[JCRLattes] Não foi possível abrir a página do banco:', err);
                        this.showToast('Não foi possível abrir o banco de dados.', '#c62828');
                    }
                });
            } catch (e) {
                console.warn('[JCRLattes] Não foi possível abrir a página do banco:', e);
            }
            return;
        }

        let db = await this.getDB(isProcessoOnly);
        const piccCvRecords = isProcessoOnly ? await this.getPiccCVs() : [];
        const generalCvRecords = isProcessoOnly ? await this.getDB(false) : [];
        const allCvRecords = isProcessoOnly ? [...piccCvRecords, ...generalCvRecords] : [];

        // Sort data based on current configuration
        db.sort((a, b) => {
            let valA = this._valorColuna(a, this.sortConfig.key);
            let valB = this._valorColuna(b, this.sortConfig.key);
            
            // Normalize values for sorting
            if (valA === undefined || valA === null) valA = '';
            if (valB === undefined || valB === null) valB = '';

            let comparison = 0;
            if (typeof valA === 'number' && typeof valB === 'number') {
                comparison = valA - valB;
            } else {
                // Use numeric: true for strings that might contain numbers (like IDs or versions)
                comparison = String(valA).localeCompare(String(valB), undefined, { numeric: true, sensitivity: 'base' });
            }
            
            return this.sortConfig.ascending ? comparison : -comparison;
        });

        // Filtro por faixa (so na tabela de propostas). As opcoes saem da lista completa,
        // para que qualquer faixa continue selecionavel depois de filtrar; daqui em diante
        // `db` e a lista visivel — selecao, exclusao e navegacao seguem o que esta na tela.
        const totalSemFiltro = db.length;
        let faixasDisponiveis = [];
        if (isProcessoOnly) {
            const contagem = new Map();
            db.forEach(cv => { const f = this._faixaDe(cv); contagem.set(f, (contagem.get(f) || 0) + 1); });
            faixasDisponiveis = Array.from(contagem.entries())
                .sort((a, b) => (a[0] === '-') - (b[0] === '-') || a[0].localeCompare(b[0], undefined, { numeric: true }));
            if (this.faixaFilter && !contagem.has(this.faixaFilter)) this.faixaFilter = '';   // faixa sumiu do banco
            if (this.faixaFilter) db = db.filter(cv => this._faixaDe(cv) === this.faixaFilter);
        } else {
            this.faixaFilter = '';
        }

        let newTab = existingTab;
        if (!newTab || newTab.closed) {
            newTab = window.open('', '_blank');
            if (!newTab) {
                alert("Por favor, permita pop-ups para abrir a visualização do banco de dados.");
                return;
            }
        }

        const titleText = isProcessoOnly ? 'piccTools - Banco de Propostas' : 'JCR Lattes - Banco de CVs';
        const headerTitle = isProcessoOnly ? `piccTools - Banco de Propostas (${db.length}${this.faixaFilter ? ' de ' + totalSemFiltro : ''})` : `JCR Lattes - Banco de CVs (${db.length})`;

        // Generate HTML for the table
        let tableHtml = `
            <!DOCTYPE html>
            <html>
            <head>
                <title>${this._esc(titleText)}</title>
                <meta charset="utf-8">
                <style>
                    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; padding: 20px; background-color: #f5f5f5; color: #333; }
                    .header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; background: #fff; padding: 15px 20px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); width: 100%; margin-left: auto; margin-right: auto; box-sizing: border-box; }
                    h1 { margin: 0; color: #1565C0; font-size: 24px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                    /* Barra de botoes do topo. Em tela estreita (notebook) ela nao quebra em
                       duas linhas: os rotulos encurtam em dois passos -- primeiro some a
                       parte longa (.rotulo-longo), depois a curta (.rotulo-curto) e fica so
                       o icone. A dica de cada botao continua dizendo o que ele faz. */
                    .barra-topo { display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; flex-shrink: 0; }
                    .btn { padding: 8px 14px; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 14px; white-space: nowrap; transition: background 0.2s; }
                    .btn-export { background-color: #2E7D32; color: white; }
                    .btn-export:hover { background-color: #1B5E20; }
                    .btn-clear { background-color: #d32f2f; color: white; margin-left: 2px; }
                    .btn-clear:hover { background-color: #b71c1c; }
                    .btn-refresh { background-color: #1976D2; color: white; }
                    .btn-refresh:hover { background-color: #1565C0; }
                    .btn-view-report { background-color: #E3F2FD; color: #333; padding: 4px 6px; font-size: 14px; margin-right: 5px; border: 1px solid #90CAF9; border-radius: 4px; }
                    .btn-view-report:hover { background-color: #BBDEFB; }
                    .btn-rename-id { background-color: #FFF8E1; color: #333; padding: 4px 6px; font-size: 14px; margin-right: 5px; border: 1px solid #FFE082; border-radius: 4px; }
                    .btn-rename-id:hover { background-color: #FFECB3; }
                    .btn-clear-id { background-color: #FFF3E0; color: #333; padding: 4px 6px; font-size: 14px; margin-right: 5px; border: 1px solid #FFCC80; border-radius: 4px; }
                    .btn-clear-id:hover { background-color: #FFE0B2; }
                    .btn-delete-row { background-color: #FFEBEE; color: #333; padding: 4px 6px; font-size: 14px; border: 1px solid #EF9A9A; border-radius: 4px; }
                    .btn-delete-row:hover { background-color: #FFCDD2; }
                    .btn-export-group { background-color: #E8F5E9; color: #333; padding: 4px 6px; font-size: 14px; margin-right: 5px; border: 1px solid #A5D6A7; border-radius: 4px; }
                    .btn-export-group:hover { background-color: #C8E6C9; }
                    .group-summary { width: 100%; margin-left: auto; margin-right: auto; box-sizing: border-box; }
                    .table-container { background: #fff; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); overflow-x: auto; width: 100%; margin-left: auto; margin-right: auto; box-sizing: border-box; }
                    table { width: 100%; border-collapse: collapse; }
                    th, td { padding: 8px 10px; border-bottom: 1px solid #eee; line-height: 1.2; }
                    th { background-color: #f8f9fa; font-weight: 600; color: #555; position: sticky; top: 0; font-size: 0.85em; white-space: normal; vertical-align: bottom; }
                    .sortable-header { cursor: pointer; user-select: none; transition: background 0.2s; }
                    th.sortable-header:hover { background-color: #f0f0f0; }
                    .sort-indicator { margin-left: 3px; font-size: 0.75em; }
                    .division-left { border-left: 1px solid #bbb !important; }
                    .division-right { border-right: 1px solid #bbb !important; }
                    .numeric-cell { text-align: center; }
                    .bolsa-cell { min-width: 95px; white-space: nowrap; text-align: center; }
                    /* Modalidade de bolsa sem sigla conhecida vem por extenso: a etiqueta
                       corta com reticencias em vez de alargar a tabela; a dica traz tudo. */
                    .bolsa-etiqueta { max-width: 110px; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
                    .executora-cell { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: left; }
                    tr:hover { background-color: #f9f9f9; }
                    .name-cell { min-width: 150px; }

                    /* Os dois cortes vieram de medir a barra: com os rotulos inteiros ela
                       pede ~1640px (titulo incluido), so com a primeira palavra ~1140px e
                       so com os icones ~750px; os cortes ficam acima disso, com folga. */
                    @media (max-width: 1650px) {
                        .rotulo-longo { display: none; }
                        .btn { padding: 7px 11px; font-size: 13px; }
                        h1 { font-size: 21px; }
                    }
                    @media (max-width: 1250px) {
                        .rotulo-curto { display: none; }
                        .btn { padding: 7px 9px; }
                        h1 { font-size: 19px; }
                    }

                    @media print {
                        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
                        body { background: #fff !important; padding: 0 !important; }
                        .header { box-shadow: none; padding: 0 0 10px 0; }
                        .header > div { display: none !important; }            /* botões do topo */
                        .group-summary { display: none !important; }           /* bloco de resumo do grupo */
                        .table-container { box-shadow: none; overflow: visible; }

                        /* Coluna de checkboxes (primeira) e de ações (última) */
                        th:first-child, td:first-child,
                        th:last-child, td:last-child { display: none !important; }

                        /* Ícones e controles dentro da tabela */
                        .sort-indicator, .stale-icon,
                        #bulk-id-input, #bulk-id-select, .custom-id-select { display: none !important; }
                        .custom-id-input { border: none !important; background: transparent !important; padding: 0 !important; }

                        tr { break-inside: avoid; page-break-inside: avoid; }
                        thead { display: table-header-group; }
                        table { font-size: 8pt; }
                    }
                </style>
            </head>
            <body>
                <style id="print-orientation-style">@page { size: ${this.dbPrintOrientation}; }</style>
                <div class="header">
                    <h1 title="${this._esc(headerTitle)}">${this._esc(headerTitle)}</h1>
                    <div class="barra-topo">
                        ${isProcessoOnly ? '' : `<select id="print-orientation-select" title="Orientação da página na impressão" style="padding: 7px; border-radius: 4px; border: 1px solid #ccc; background: white; cursor: pointer;">
                            <option value="landscape"${this.dbPrintOrientation === 'landscape' ? ' selected' : ''}>🖨️ Paisagem</option>
                            <option value="portrait"${this.dbPrintOrientation === 'portrait' ? ' selected' : ''}>🖨️ Retrato</option>
                        </select>`}
                        <button id="refreshBtn" class="btn btn-refresh" title="Relê o banco e remonta a tabela">🔄 <span class="rotulo-curto">Atualizar<span class="rotulo-longo"> Lista</span></span></button>
                        ${isProcessoOnly || !this.apiNoBancoAtiva() ? '' : `<button id="loadListBtn" class="btn btn-export" style="background-color: #16a085;" title="Carrega um conjunto de CVs a partir de uma lista de IDs Lattes ou endereços de currículos, direto da base do CNPq, e marca todos com um ID de grupo">⚡ <span class="rotulo-curto">Carregar<span class="rotulo-longo"> CVs por lista</span></span></button>`}
                        ${isProcessoOnly ? '' : `<button id="exportBtn" class="btn btn-export" title="Exporta a tabela em CSV, pronta para o Excel. Com CVs marcados, exporta só os marcados; sem nenhum, a lista inteira.">📊 <span class="rotulo-curto">Exportar<span class="rotulo-longo"> (CSV)</span></span></button>`}
                        <button id="exportJsonBtn" class="btn btn-export" style="background-color: #f39c12;" title="Backup do banco inteiro em JSON">📥 <span class="rotulo-curto">Backup<span class="rotulo-longo"> (JSON)</span></span></button>
                        <button id="importJsonBtn" class="btn btn-export" style="background-color: #8e44ad;" title="Restaura o banco a partir de um arquivo JSON de backup">📤 <span class="rotulo-curto">Restaurar<span class="rotulo-longo"> (JSON)</span></span></button>
                        <input type="file" id="importJsonInput" style="display:none" accept=".json">
                        <button id="clearBtn" class="btn btn-clear" title="Apaga o banco de dados">🗑️ <span class="rotulo-curto">Apagar<span class="rotulo-longo"> Banco de Dados</span></span></button>
                    </div>
                </div>
                <div class="table-container">
        `;

        if (totalSemFiltro === 0) {
            let emptyMsg = isProcessoOnly ? "Nenhuma Proposta/Processo (piccTools) salva no banco de dados." : "Nenhum CV salvo no banco de dados.";
            tableHtml += `<div class="empty-msg" style="padding: 20px; text-align: center; color: #777;">${this._esc(emptyMsg)}</div>`;
        } else {
            const uniqueIds = Array.from(new Set(
                db.flatMap(cv => (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== ''))
            )).sort();
            let dropdownOptionsHtml = `<option value="">&#9660;</option>`;
            let groupOptions = `<option value="">-- Selecione um Grupo --</option><option value="__selecionados__">✔ CVs selecionados</option>`;
            uniqueIds.forEach(id => {
                const safeId = this._esc(id);
                dropdownOptionsHtml += `<option value="${safeId}">${safeId}</option>`;
                groupOptions += `<option value="${safeId}">${safeId}</option>`;
            });

            if (!isProcessoOnly) {
                tableHtml += `
                    <div class="group-summary" style="margin-bottom: 20px; padding: 15px; background: #E8F5E9; border: 1px solid #C8E6C9; border-radius: 8px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px;">
                            <div>
                                <strong>Resumo do Grupo:</strong> 
                                <select id="group-id-select" style="padding: 5px; margin-left: 10px; border-radius: 4px; border: 1px solid #ccc; background: white;">
                                    ${groupOptions}
                                </select>
                            </div>
                            <div id="group-actions-container" style="display: none; align-items: center;">
                                <button id="group-btn-report" class="btn btn-view-report" title="Relatório do Grupo">📊</button>
                                <button id="group-btn-export-json" class="btn btn-export-group" title="Salvar JSON deste grupo">📥</button>
                                <button id="group-btn-rename" class="btn btn-rename-id" title="Renomear ID deste grupo">✏️</button>
                                <button id="group-btn-clear" class="btn btn-clear-id" title="Limpar este ID de todos os CVs">🧹</button>
                                <button id="group-btn-delete" class="btn btn-delete-row" title="Excluir todos os CVs deste grupo">🗑️</button>
                            </div>
                        </div>
                        <div id="group-stats-display" style="display: none; padding: 10px; background: #fff; border-radius: 4px; border: 1px solid #eee;">
                            <table style="width: 100%; text-align: center;">
                                <tr>
                                    <th style="background: none; border-bottom: 1px solid #eee; color: #1565C0;">Membros</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Total Artigos</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Artigos JCR</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">GC (et al)</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Citações (WoS)</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">H-Index (WoS)</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Doutorado</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Mestrado</th>
                                    <th style="background: none; border-bottom: 1px solid #eee;">Patentes</th>
                                </tr>
                                <tr>
                                    <td id="gstat-membros" style="font-size: 1.2em; font-weight: bold; border: none; color: #1565C0;">0</td>
                                    <td id="gstat-total" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-jcr" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-gc" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-citacoes" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-hindex" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-doutorado" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-mestrado" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                    <td id="gstat-patentes" style="font-size: 1.2em; font-weight: bold; border: none;">0</td>
                                </tr>
                            </table>
                        </div>
                    </div>
                `;
            }

            let theadHtml = `<tr>`;
            theadHtml += `<th style="width: 30px; text-align: center;"><input type="checkbox" id="selectAllCheckbox" title="Selecionar Todos"></th>`;
            const proposalAllowedKeys = ['name', 'prioridade', 'faixa', 'fellowshipString', 'instituicaoExecutora', 'teamCount', 'reviewCount'];
            const processOnlyKeys = ['prioridade', 'faixa', 'instituicaoExecutora', 'teamCount', 'reviewCount'];
            const targetRank = window.JCRReportUtils.rankAlvoEfetivo(this.reportState && this.reportState.targetAuthorRank);
            // A coluna "Ult. Autor" fica com traco nos CVs lidos no Lattes novo. O aviso
            // no cabecalho so sai quando ha pelo menos um assim na lista: numa lista
            // inteira do formato antigo a coluna esta cheia e o icone seria ruido.
            const algumSemAutoria = !isProcessoOnly &&
                db.some(cv => cv && !cv.isProcesso && !window.JCRReportUtils.autoriaConfiavel(cv));
            this.METRICS_CONFIG.forEach(m => {
                if (m.soNoCsv) return;
                if (isProcessoOnly && !proposalAllowedKeys.includes(m.key)) return;
                if (!isProcessoOnly && processOnlyKeys.includes(m.key)) return;
                const arrow = this.sortConfig.key === m.key ? (this.sortConfig.ascending ? ' ▲' : ' ▼') : '';
                let label = m.label;
                let title = m.title;
                if (m.key === 'firstAuthorCount') {
                    label = `${targetRank}º Autor`;
                    title = `Total de artigos como ${targetRank}º autor`;
                }
                // Com o indicador ligado a coluna existe, mas fica com traco nos CVs
                // lidos no Lattes novo: a dica do cabecalho diz por que.
                if (m.key === 'lastAuthorCount') {
                    if (!window.JCRReportUtils.ULTIMO_AUTOR_ATIVO) {
                        title = window.JCRReportUtils.TEXTO_DESABILITADO;
                        label += window.JCRReportUtils.AVISO_COLUNA;
                    } else {
                        // A coluna existe, mas fica com traco nos CVs lidos no Lattes
                        // novo: o aviso so sai se houver algum assim na lista, e a dica
                        // do cabecalho diz por que.
                        title = m.title + '. Fica com — nos currículos lidos na nova Plataforma Lattes, que corta a lista de autores.';
                        label += window.JCRReportUtils.avisoSeNao(!algumSemAutoria);
                    }
                }
                if (m.key === 'gcCount') {
                    if (!window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS) {
                        title = window.JCRReportUtils.TEXTO_DESABILITADO;
                        label += window.JCRReportUtils.AVISO_COLUNA;
                    } else {
                        title = m.title + '. Fica com — nos currículos lidos na nova Plataforma Lattes, onde o “et.al” não distingue uma grande colaboração de uma lista de autores cortada.';
                        label += window.JCRReportUtils.avisoSeNao(!algumSemAutoria);
                    }
                }
                // Bolsa no banco de CVs: o Lattes novo (pagina e API) informa a bolsa VIGENTE.
                // Quando ele nao informa nenhuma, o banco mantem a ultima que conhecia
                // (saveCurrentCV, fellowshipUnknown): nao da para distinguir "a bolsa acabou"
                // de "o site deixou de mostrar". Dai o aviso na dica.
                if (m.key === 'fellowshipString' && !isProcessoOnly) {
                    title = 'Bolsa vigente e nível, como o currículo Lattes informa. '
                        + 'Se o currículo deixa de informar uma bolsa, o banco mantém a última conhecida, que pode estar encerrada.';
                }
                // o title sai escapado: as frases de aviso levam aspas e travessoes
                const titleAttr = title ? ` title="${this._esc(title)}"` : '';
                let classes = ['sortable-header'];
                if (m.division) classes.push('division-left');
                if (m.numeric) classes.push('numeric-cell');
                if (m.key === 'fellowshipString') classes.push('bolsa-cell');
                if (m.key === 'instituicaoExecutora') classes.push('executora-cell');
                const classAttr = ` class="${classes.join(' ')}"`;
                
                if (m.key === 'faixa' && isProcessoOnly) {
                    const opcoes = [`<option value=""${this.faixaFilter === '' ? ' selected' : ''}>Todas (${totalSemFiltro})</option>`]
                        .concat(faixasDisponiveis.map(([f, n]) =>
                            `<option value="${this._esc(f)}"${this.faixaFilter === f ? ' selected' : ''}>${f === '-' ? 'Sem faixa' : 'Faixa ' + this._esc(f)} (${n})</option>`))
                        .join('');
                    const filtrando = this.faixaFilter !== '';
                    theadHtml += `<th${titleAttr} data-key="${m.key}"${classAttr}>
                        ${label}<span class="sort-indicator">${arrow}</span><br>
                        <select id="faixa-filter-select" title="Mostrar só as propostas de uma faixa"
                            style="margin-top: 4px; max-width: 100%; padding: 2px 4px; font-weight: ${filtrando ? 'bold' : 'normal'}; border: 1px solid ${filtrando ? '#E65100' : '#ccc'}; border-radius: 3px; background: ${filtrando ? '#FFF3E0' : 'white'}; color: ${filtrando ? '#E65100' : 'inherit'}; cursor: pointer;">${opcoes}</select>
                    </th>`;
                } else if (m.key === 'customId') {
                    theadHtml += `<th${titleAttr} data-key="${m.key}"${classAttr}>
                        ${label}<span class="sort-indicator">${arrow}</span><br>
                        <div style="display: flex; gap: 2px; margin-top: 4px;">
                            <input type="text" id="bulk-id-input" placeholder="Filtrar..." title="Sem CVs marcados: filtra a tabela pelo ID. Com CVs marcados: define o ID deles." value="${this._esc(this.idFilter || '')}" style="width: 100%; min-width: 60px; padding: 2px 4px; font-weight: normal; border: 1px solid #ccc; border-radius: 3px; box-sizing: border-box;">
                            <select id="bulk-id-select" style="width: 24px; border: 1px solid #ccc; border-radius: 3px; background: white;" title="Selecionar ID Existente">${dropdownOptionsHtml}</select>
                        </div>
                    </th>`;
                } else {
                    theadHtml += `<th${titleAttr} data-key="${m.key}"${classAttr}>${label}<span class="sort-indicator">${arrow}</span></th>`;
                }
            });
            theadHtml += `<th class="division-left" style="font-size: 0.85em; text-align: center; white-space: nowrap;">
                Ações<br>
                <div style="margin-top: 4px;">
                    ${isProcessoOnly ? '' : `<button id="bulk-btn-report" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="Relatório dos Selecionados">📊</button>`}
                    ${isProcessoOnly ? '' : `<button id="bulk-btn-clear" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="Limpar ID dos Selecionados">🧹</button>`}
                    ${isProcessoOnly ? `<button id="bulk-btn-proclist" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="Lista dos números de processo para colar no campo &quot;Processos&quot; da planilha do piccTools (os selecionados ou, sem seleção, todos os da tabela)">📋</button>` : ''}
                    <button id="bulk-btn-delete" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="${isProcessoOnly ? 'Excluir Propostas Selecionadas' : 'Excluir Selecionados'}">🗑️</button>
                    ${isProcessoOnly ? '' : `<button id="bulk-btn-open" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="Abrir CVs selecionados no Lattes para atualizar">🔄</button>`}
                    ${isProcessoOnly || !this.apiNoBancoAtiva() ? '' : `<button id="bulk-btn-api" style="border:1px solid #ccc; border-radius:3px; cursor:pointer; background:#fff; padding:2px 4px;" title="Atualizar os CVs selecionados direto do Lattes, sem abrir abas">⚡</button>`}
                </div>
            </th></tr>`;

            let tbodyHtml = ``;
            if (db.length === 0 && this.faixaFilter) {
                const colunas = (theadHtml.match(/<th\b/g) || []).length;
                tbodyHtml += `<tr><td colspan="${colunas}" style="padding: 20px; text-align: center; color: #777;">
                    Nenhuma proposta ${this.faixaFilter === '-' ? 'sem faixa' : 'na faixa ' + this._esc(this.faixaFilter)}.
                </td></tr>`;
            }
            db.forEach(cv => {
                tbodyHtml += `<tr>`;
                tbodyHtml += `<td style="text-align: center;"><input type="checkbox" class="row-checkbox" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" data-needs-update="${this.cvNeedsUpdate(cv) ? 'true' : 'false'}"></td>`;
                this.METRICS_CONFIG.forEach(m => {
                    if (m.soNoCsv) return;
                    if (isProcessoOnly && !proposalAllowedKeys.includes(m.key)) return;
                    if (!isProcessoOnly && processOnlyKeys.includes(m.key)) return;
                    const valBruto = this._valorColuna(cv, m.key);
                    const val = valBruto !== undefined ? valBruto : '';
                    let classes = [];
                    if (m.division) classes.push('division-left');
                    if (m.numeric) classes.push('numeric-cell');
                    if (m.key === 'name') classes.push('name-cell');
                    if (m.key === 'fellowshipString') classes.push('bolsa-cell');
                    if (m.key === 'instituicaoExecutora') classes.push('executora-cell');
                    const classAttr = classes.length > 0 ? ` class="${classes.join(' ')}"` : '';

                    if (m.key === 'name') {
                        let nameHtml = '';
                        if (isProcessoOnly || cv.isProcesso || cv.processId) {
                            const procId = cv.processId || 'Proposta';
                            nameHtml = `<strong><a href="javascript:void(0);" class="btn-process-report" data-name="${this._esc(cv.name || '')}" data-processid="${this._esc(cv.processId || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" style="color: #1565C0; text-decoration: none;" title="Abrir Relatório da Proposta">📊 ${this._esc(cv.name || procId)}</a></strong>`;
                            if (cv.processId) {
                                nameHtml += ` <span style="background: #E3F2FD; color: #1565C0; border: 1px solid #90CAF9; font-size: 0.75em; padding: 1px 5px; border-radius: 3px; font-weight: normal;" title="Nº do Processo">📁 ${this._esc(cv.processId)}</span>`;
                            }
                            if (cv.edital) {
                                nameHtml += ` <span style="background: #E8F5E9; color: #2E7D32; border: 1px solid #A5D6A7; font-size: 0.75em; padding: 1px 5px; border-radius: 3px; font-weight: normal; margin-left: 3px;" title="Edital / Chamada">📜 ${this._esc(cv.edital)}</span>`;
                            }
                        } else {
                            const lattesLink = this._esc(this._linkLattes(cv)) || '#';
                            nameHtml = `<strong><a href="${lattesLink}" target="_blank" style="color: #1565C0; text-decoration: none;">${this._esc(String(val))}</a></strong>`;
                        }
                        tbodyHtml += `<td${classAttr}>${nameHtml}</td>`;
                    } else if (m.key === 'prioridade') {
                        const currentPrio = cv.prioridade !== undefined && cv.prioridade !== null && cv.prioridade !== '' ? String(cv.prioridade) : '-';
                        const prioOptions = ['-', '0', '1', '2', '3', '4'].map(opt =>
                            `<option value="${opt}"${opt === currentPrio ? ' selected' : ''}>${opt}</option>`
                        ).join('');
                        tbodyHtml += `<td${classAttr} style="text-align: center;">
                            <select class="priority-select" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" style="padding: 2px 6px; border: 1px solid #ccc; border-radius: 3px; font-weight: bold; background: white; cursor: pointer;">
                                ${prioOptions}
                            </select>
                        </td>`;
                    } else if (m.key === 'faixa') {
                        const currentFaixa = cv.faixa !== undefined && cv.faixa !== null && cv.faixa !== '' ? String(cv.faixa).toUpperCase() : '-';
                        const badgeHtml = currentFaixa !== '-' 
                            ? `<span style="background: #FFF3E0; color: #E65100; border: 1px solid #FFE0B2; font-weight: bold; padding: 2px 8px; border-radius: 4px; font-size: 0.85em;">Faixa ${this._esc(currentFaixa)}</span>`
                            : `<span style="color: #888; font-weight: bold;">-</span>`;
                        tbodyHtml += `<td${classAttr} style="text-align: center;">${badgeHtml}</td>`;
                    } else if (m.key === 'fellowshipString') {
                        const isValid = (s) => s && typeof s === 'string' && s.trim() !== '' && s.trim() !== '-';
                        let bolsaVal = (cv.proponente && isValid(cv.proponente.bolsa)) ? cv.proponente.bolsa : (isValid(cv.fellowshipString) ? cv.fellowshipString : (isValid(cv.bolsa) ? cv.bolsa : ''));
                        // Dica da celula: a bolsa por extenso, como o curriculo a escreve
                        // ("Bolsista de doutorado GD"), do mesmo registro de onde veio a sigla.
                        let bolsaPorExtenso = (isValid(bolsaVal) && bolsaVal === cv.fellowshipString && isValid(cv.fellowshipText)) ? cv.fellowshipText : '';
                        
                        if (!isValid(bolsaVal)) {
                            const propName = cv.name || (cv.proponente && cv.proponente.name);
                            const propLattes = cv.lattesId || (cv.proponente && cv.proponente.lattesId);
                            const matchingCv = allCvRecords.find(c => !c.isProcesso && this.cvMatches(c, propName, propLattes));
                            if (matchingCv && isValid(matchingCv.fellowshipString)) {
                                bolsaVal = matchingCv.fellowshipString;
                                if (isValid(matchingCv.fellowshipText)) bolsaPorExtenso = matchingCv.fellowshipText;
                            } else if (matchingCv && isValid(matchingCv.bolsa)) {
                                bolsaVal = matchingCv.bolsa;
                            }
                        }

                        if (!isValid(bolsaVal) && Array.isArray(cv.teamMembers)) {
                            const propName = cv.name || (cv.proponente && cv.proponente.name);
                            const propLattes = cv.lattesId || (cv.proponente && cv.proponente.lattesId);
                            const tmProp = cv.teamMembers.find(tm => this.cvMatches(tm, propName, propLattes));
                            if (tmProp && isValid(tmProp.bolsa)) {
                                bolsaVal = tmProp.bolsa;
                            } else if (cv.teamMembers.length > 0 && isValid(cv.teamMembers[0].bolsa)) {
                                const firstTmName = cv.teamMembers[0].name || '';
                                if (this.cvMatches({ name: firstTmName }, propName, '')) {
                                    bolsaVal = cv.teamMembers[0].bolsa;
                                }
                            }
                        }

                        const displayBolsa = isValid(bolsaVal) ? this._bolsaNaTabela(bolsaVal) : '-';
                        if (!bolsaPorExtenso && isValid(bolsaVal) && displayBolsa !== String(bolsaVal).trim()) bolsaPorExtenso = String(bolsaVal).trim();
                        const badgeHtml = displayBolsa !== '-' 
                            ? `<span class="bolsa-etiqueta" title="${this._esc(bolsaPorExtenso || displayBolsa)}" style="background: #E8F5E9; color: #2E7D32; border: 1px solid #A5D6A7; font-weight: bold; padding: 3px 10px; border-radius: 4px; font-size: 0.85em; display: inline-block; white-space: nowrap;">${this._esc(displayBolsa)}</span>`
                            : `<span style="color: #888; font-weight: bold;">-</span>`;
                        tbodyHtml += `<td${classAttr} style="text-align: center; white-space: nowrap; min-width: 95px;">${badgeHtml}</td>`;
                    } else if (m.key === 'instituicaoExecutora') {
                        // Abrevia apenas na exibição da tabela (o valor salvo continua completo,
                        // assim como o tooltip e o cabeçalho do relatório).
                        const execVal = val ? String(val) : '';
                        const execShort = execVal
                            .replace(/,\s*Brasil\.?\s*$/i, '')
                            .replace(/\bUniversidade\b/gi, 'Univ.')
                            .replace(/\bFederal\b/gi, 'Fed.')
                            .replace(/\bInstituto\b/gi, 'Inst.')
                            .trim();
                        tbodyHtml += `<td${classAttr}${execVal ? ` title="${this._esc(execVal)}"` : ''}>${execVal ? this._esc(execShort) : '<span style="color:#999;">-</span>'}</td>`;
                    } else if (m.key === 'teamCount' || m.key === 'reviewCount') {
                        const n = Number(val) || 0;
                        const corpo = n > 0
                            ? `<strong>${n}</strong>`
                            : '<span style="color:#999;">0</span>';
                        tbodyHtml += `<td${classAttr} style="text-align: center;">${corpo}</td>`;
                    } else if (m.key === 'firstAuthorCount') {
                        let count = 0;
                        if (cv.publications && Array.isArray(cv.publications)) {
                            count = cv.publications.filter(p => {
                                if (targetRank === 1) {
                                    return p.authorRank === 1 || (p.authorRank === undefined && p.isFirstAuthor);
                                }
                                return p.authorRank === targetRank;
                            }).length;
                        } else {
                            count = cv.firstAuthorCount || 0;
                        }
                        tbodyHtml += `<td${classAttr}>${count}</td>`;
                    } else if (m.key === 'dateAdded') {
                        const dateStr = val ? new Date(val).toLocaleDateString() : '';
                        tbodyHtml += `<td${classAttr} style="text-align: center; white-space: nowrap;">${dateStr}</td>`;
                    } else if (m.key === 'customId') {
                        tbodyHtml += `<td${classAttr}>
                            <div style="display: flex; gap: 2px;">
                                <input type="text" class="custom-id-input" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" value="${this._esc(this._idsOrdenados(val))}" placeholder="ID..." style="width: 100%; min-width: 100px; padding: 2px 4px; border: 1px solid #ccc; border-radius: 3px; box-sizing: border-box;">
                                <select class="custom-id-select" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" style="width: 24px; border: 1px solid #ccc; border-radius: 3px; background: white;" title="Adicionar ID existente. Escolher um ID que o CV já tem abre o período de participação nele.">${dropdownOptionsHtml}</select>
                            </div>
                            <div class="custom-id-periodos">${this._periodosDoCvHTML(cv)}</div>
                        </td>`;
                    } else {
                        tbodyHtml += `<td${classAttr}>${this._esc(String(val))}</td>`;
                    }
                });
                const isProc = isProcessoOnly || cv.isProcesso || cv.processId;
                tbodyHtml += `<td class="division-left" style="white-space: nowrap;${isProcessoOnly ? ' text-align: center;' : ''}">
                    <button class="btn btn-view-report" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" title="${isProc ? 'Relatório da Proposta' : 'Relatório do CV'}">📊</button>
                    ${isProc ? '' : `<button class="btn btn-clear-id" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" title="Limpar ID">🧹</button>`}
                    <button class="btn btn-delete-row" data-name="${this._esc(cv.name || '')}" data-lattesid="${this._esc(cv.lattesId || '')}" data-processid="${this._esc(cv.processId || '')}" title="Excluir">🗑️</button>
                    ${cv.lattesId ? `<button class="btn btn-open-cv" data-lattesid="${this._esc(cv.lattesId || '')}" title="Abrir Lattes do Proponente">🔄</button>` : ''}
                </td></tr>`;
            });

            tableHtml += `
                <table>
                    <thead>
                        ${theadHtml}
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            `;
        }

        tableHtml += `
                </div>
            </body>
            </html>
        `;
        
        newTab.document.open();
        newTab.document.write(tableHtml);
        newTab.document.close();

        // Attach events directly to avoid Content Security Policy (CSP) inline script errors
        const exportBtn = newTab.document.getElementById('exportBtn');
        if (exportBtn) {
            // com linhas marcadas na tabela, exporta so elas; sem nenhuma, o banco inteiro
            exportBtn.addEventListener('click', () => {
                const marcados = Array.from(newTab.document.querySelectorAll('.row-checkbox'))
                    .filter(cb => cb.checked)
                    .map(cb => ({ name: cb.getAttribute('data-name'), lattesId: cb.getAttribute('data-lattesid'), processId: cb.getAttribute('data-processid') }));
                this.exportCSV(newTab, marcados);
            });
        }

        const exportJsonBtn = newTab.document.getElementById('exportJsonBtn');
        if (exportJsonBtn) {
            exportJsonBtn.addEventListener('click', () => {
                this.exportJSON(newTab, isProcessoOnly);
            });
        }

        const importJsonBtn = newTab.document.getElementById('importJsonBtn');
        const importJsonInput = newTab.document.getElementById('importJsonInput');
        if (importJsonBtn && importJsonInput) {
            importJsonBtn.addEventListener('click', () => {
                importJsonInput.click();
            });
            importJsonInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    this.importJSON(file, newTab, isProcessoOnly).then(() => {
                        this.viewDB(newTab, { processOnly: isProcessoOnly });
                    });
                }
            });
        }

        const loadListBtn = newTab.document.getElementById('loadListBtn');
        if (loadListBtn) {
            loadListBtn.addEventListener('click', async () => {
                const idsGrupo = Array.from(new Set((await this.getDB(false))
                    .flatMap(cv => String(cv.customId || '').split(',').map(s => s.trim()).filter(Boolean)))).sort();
                this.dialogoCarregarLista(newTab, idsGrupo, (grupo) => {
                    // a tabela volta ja filtrada pelo ID do grupo carregado
                    if (grupo) this.idFilter = grupo;
                    this.viewDB(newTab, { processOnly: isProcessoOnly });
                });
            });
        }

        const refreshBtn = newTab.document.getElementById('refreshBtn');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => {
                this.viewDB(newTab, { processOnly: isProcessoOnly });
            });
        }

        // Orientação da impressão: atualiza a regra @page e persiste a escolha.
        // (Fixar @page direto no CSS travaria o seletor do diálogo de impressão do Chrome.)
        const orientationSelect = newTab.document.getElementById('print-orientation-select');
        if (orientationSelect) {
            orientationSelect.addEventListener('change', (e) => {
                this.dbPrintOrientation = e.target.value === 'portrait' ? 'portrait' : 'landscape';
                const styleEl = newTab.document.getElementById('print-orientation-style');
                if (styleEl) styleEl.textContent = `@page { size: ${this.dbPrintOrientation}; }`;
                this.saveSettings();
            });
        }

        const clearBtn = newTab.document.getElementById('clearBtn');
        if (clearBtn) {
            clearBtn.addEventListener('click', () => {
                this.clearDB(false, isProcessoOnly, newTab).then(() => {
                    this.viewDB(newTab, { processOnly: isProcessoOnly });
                });
            });
        }


        const customIdInputs = newTab.document.querySelectorAll('.custom-id-input');
        const customIdSelects = newTab.document.querySelectorAll('.custom-id-select');
        
        const updateAllDropdowns = (db) => {
            const uniqueIds = Array.from(new Set(
                db.flatMap(cv => (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== ''))
            )).sort();

            let newOptionsHtml = `<option value="">&#9660;</option>`;
            uniqueIds.forEach(id => {
                const safeId = this._esc(id);
                newOptionsHtml += `<option value="${safeId}">${safeId}</option>`;
            });

            const allSelects = newTab.document.querySelectorAll('.custom-id-select, #bulk-id-select');
            allSelects.forEach(select => {
                select.innerHTML = newOptionsHtml;
            });
            
            // Also update the group select
            const groupSelect = newTab.document.getElementById('group-id-select');
            if (groupSelect) {
                const currentVal = groupSelect.value;
                let groupOptions = `<option value="">-- Selecione um Grupo --</option><option value="__selecionados__"${currentVal === '__selecionados__' ? ' selected' : ''}>✔ CVs selecionados</option>`;
                uniqueIds.forEach(id => {
                    const safeId = this._esc(id);
                    const selected = id === currentVal ? ' selected' : '';
                    groupOptions += `<option value="${safeId}"${selected}>${safeId}</option>`;
                });
                groupSelect.innerHTML = groupOptions;
            }
        };

        // Acoes sobre UMA linha usam a identidade exata do registro (_mesmoRegistro), e
        // nao a comparacao aproximada de nomes de cvMatches: com ela a acao caia no
        // primeiro CV de nome parecido do banco, que podia ser outra linha.
        const findCvIndex = (dbArr, name, lattesId, processId) =>
            dbArr.findIndex(cv => this._mesmoRegistro(cv, name, lattesId, processId));
        const linhaSelecionada = (cv, selected) =>
            selected.some(s => this._mesmoRegistro(cv, s.name, s.lattesId, s.processId));

        // `periodos` = { ID: periodo | null } para os IDs cujo periodo mudou (null =
        // carreira toda). IDs retirados perdem o periodo.
        const updateCustomId = async (name, lattesId, processId, newValue, inputEl, periodos) => {
            const freshDb = await this.getDB(isProcessoOnly);
            const cvIndex = findCvIndex(freshDb, name, lattesId, processId);
            if (cvIndex >= 0) {
                const finalValue = this._idsOrdenados(newValue);

                const reg = freshDb[cvIndex];
                reg.customId = finalValue;
                const novos = Object.assign({}, reg.idPeriodos || {});
                Object.keys(periodos || {}).forEach(k => { if (periodos[k]) novos[k] = periodos[k]; else delete novos[k]; });
                const limpos = this._periodosSoDosIds(novos, finalValue);
                if (Object.keys(limpos).length > 0) reg.idPeriodos = limpos; else delete reg.idPeriodos;
                await this.saveCVs([reg]);
                updateAllDropdowns(freshDb);

                const localIndex = findCvIndex(db, name, lattesId, processId);
                if (localIndex >= 0) {
                    db[localIndex].customId = finalValue;
                    if (reg.idPeriodos) db[localIndex].idPeriodos = reg.idPeriodos; else delete db[localIndex].idPeriodos;
                }

                if (inputEl) {
                    inputEl.value = finalValue;
                    const caixa = inputEl.closest('td') && inputEl.closest('td').querySelector('.custom-id-periodos');
                    if (caixa) caixa.innerHTML = this._periodosDoCvHTML(reg);
                }
            }
        };

        // Pergunta, um por vez, o periodo de cada ID atribuido a esta linha.
        const perguntarPeriodos = async (registro, ids) => {
            const r = {};
            for (const id of ids) r[id] = await this._perguntarPeriodoNoGrupo(newTab, id, this._periodoNoGrupo(registro, id));
            return r;
        };
        const registroDaLinha = (name, lattesId, processId) => {
            const i = findCvIndex(db, name, lattesId, processId);
            return i >= 0 ? db[i] : {};
        };

        customIdInputs.forEach(input => {
            input.addEventListener('change', async (e) => {
                const el = e.currentTarget;
                const name = el.getAttribute('data-name');
                const lattesId = el.getAttribute('data-lattesid');
                const processId = el.getAttribute('data-processid');
                const newValue = el.value;
                const registro = registroDaLinha(name, lattesId, processId);
                const antes = String(registro.customId || '').split(',').map(s => s.trim()).filter(Boolean);
                const novos = newValue.split(',').map(s => s.trim()).filter(s => s && !antes.includes(s));
                const periodos = await perguntarPeriodos(registro, [...new Set(novos)]);
                await updateCustomId(name, lattesId, processId, newValue, el, periodos);
            });
        });

        // Clicar num periodo embaixo do ID reabre o dialogo daquele ID.
        newTab.document.querySelectorAll('td').forEach(td => {
            const caixa = td.querySelector('.custom-id-periodos');
            if (!caixa) return;
            caixa.addEventListener('click', async (e) => {
                const alvo = e.target.closest('.custom-id-periodo');
                if (!alvo) return;
                e.preventDefault();
                const inputEl = td.querySelector('.custom-id-input');
                if (!inputEl) return;
                const name = inputEl.getAttribute('data-name');
                const lattesId = inputEl.getAttribute('data-lattesid');
                const processId = inputEl.getAttribute('data-processid');
                const id = alvo.getAttribute('data-id');
                const periodos = await perguntarPeriodos(registroDaLinha(name, lattesId, processId), [id]);
                await updateCustomId(name, lattesId, processId, inputEl.value, inputEl, periodos);
            });
        });

        customIdSelects.forEach(select => {
            select.addEventListener('change', async (e) => {
                const selectedVal = e.currentTarget.value;
                e.currentTarget.value = '';
                if (!selectedVal) return;

                const name = e.currentTarget.getAttribute('data-name');
                const lattesId = e.currentTarget.getAttribute('data-lattesid');
                const processId = e.currentTarget.getAttribute('data-processid');
                // o campo de texto da MESMA linha (buscar no documento pegava o primeiro
                // com o mesmo lattesId ou nome)
                const linha = e.currentTarget.closest('tr');
                const inputEl = linha ? linha.querySelector('.custom-id-input') : null;

                if (inputEl) {
                    let currentVal = inputEl.value;
                    let existingIds = currentVal.split(',').map(s => s.trim()).filter(s => s !== '');

                    if (!existingIds.includes(selectedVal)) existingIds.push(selectedVal);
                    const finalValue = existingIds.join(', ');
                    inputEl.value = finalValue;
                    const periodos = await perguntarPeriodos(registroDaLinha(name, lattesId, processId), [selectedVal]);
                    await updateCustomId(name, lattesId, processId, finalValue, inputEl, periodos);
                }
            });
        });

        const prioritySelects = newTab.document.querySelectorAll('.priority-select');
        prioritySelects.forEach(select => {
            select.addEventListener('change', async (e) => {
                const newPrio = e.currentTarget.value;
                const name = e.currentTarget.getAttribute('data-name');
                const lattesId = e.currentTarget.getAttribute('data-lattesid');
                const procId = e.currentTarget.getAttribute('data-processid');

                const freshDb = await this.getDB(isProcessoOnly);
                const cvIndex = findCvIndex(freshDb, name, lattesId, procId);
                if (cvIndex >= 0) {
                    freshDb[cvIndex].prioridade = newPrio;
                    await this.saveCVs([freshDb[cvIndex]]);

                    const localIndex = findCvIndex(db, name, lattesId, procId);
                    if (localIndex >= 0) db[localIndex].prioridade = newPrio;

                    this.showToast(`Prioridade de "${name || procId}" alterada para "${newPrio}"`, '#2E7D32');
                }
            });
        });

        // Add Bulk Action and Checkbox Event Listeners
        const selectAllCheckbox = newTab.document.getElementById('selectAllCheckbox');
        const rowCheckboxes = newTab.document.querySelectorAll('.row-checkbox');
        const bulkBtnOpen = newTab.document.getElementById('bulk-btn-open');

        const updateBulkOpenBtn = () => {
            const checked = Array.from(rowCheckboxes).filter(cb => cb.checked);
            const anyNeedsUpdate = checked.some(cb => cb.getAttribute('data-needs-update') === 'true');
            if (bulkBtnOpen) {
                bulkBtnOpen.textContent = anyNeedsUpdate ? '⚠️' : '🔄';
                bulkBtnOpen.title = anyNeedsUpdate
                    ? 'Alguns CVs selecionados precisam de atualização. Abrir no Lattes.'
                    : 'Abrir CVs selecionados no Lattes para atualizar';
            }
        };

        const bulkIdInput = newTab.document.getElementById('bulk-id-input');
        const bulkIdSelect = newTab.document.getElementById('bulk-id-select');

        // O campo de ID do cabecalho tem dois papeis. Sem CV marcado, filtra a tabela:
        // ficam so as linhas com algum ID que contenha o texto digitado (varios separados
        // por virgula valem como "ou"). Marcado um CV, a tabela volta inteira e o campo
        // passa a definir o ID dos marcados. O filtro so esconde linhas, sem remontar a
        // tabela, e fica em this.idFilter para sobreviver a reordenacao das colunas.
        const algumMarcado = () => Array.from(rowCheckboxes).some(cb => cb.checked);
        const idsDaLinha = (tr) => {
            const inp = tr.querySelector('.custom-id-input');
            return String(inp ? inp.value : '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
        };
        const aplicarFiltroId = () => {
            const termos = String(this.idFilter || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
            rowCheckboxes.forEach(cb => {
                const tr = cb.closest('tr');
                if (!tr) return;
                const ids = idsDaLinha(tr);
                const mostra = termos.length === 0 || termos.some(t => ids.some(id => id.includes(t)));
                tr.style.display = mostra ? '' : 'none';
            });
            if (bulkIdInput) {
                const filtrando = termos.length > 0;
                bulkIdInput.placeholder = algumMarcado() ? 'ID p/ marcados...' : 'Filtrar...';
                bulkIdInput.style.borderColor = filtrando ? '#E65100' : '#ccc';
                bulkIdInput.style.background = filtrando ? '#FFF3E0' : '';
            }
        };
        const mudouSelecao = () => {
            updateBulkOpenBtn();
            if (algumMarcado() && this.idFilter) {
                // marcar um CV encerra o filtro: o campo agora e o ID a aplicar
                this.idFilter = '';
                if (bulkIdInput) bulkIdInput.value = '';
            }
            aplicarFiltroId();
        };

        if (selectAllCheckbox) {
            selectAllCheckbox.addEventListener('change', (e) => {
                const isChecked = e.currentTarget.checked;
                // com filtro, "todos" sao os que estao a vista
                rowCheckboxes.forEach(cb => {
                    const tr = cb.closest('tr');
                    if (!isChecked || !tr || tr.style.display !== 'none') cb.checked = isChecked;
                });
                mudouSelecao();
            });
        }
        rowCheckboxes.forEach(cb => cb.addEventListener('change', mudouSelecao));
        aplicarFiltroId();

        const selectedCheckboxData = () => Array.from(rowCheckboxes)
            .filter(cb => cb.checked)
            .map(cb => ({
                name: cb.getAttribute('data-name'),
                lattesId: cb.getAttribute('data-lattesid'),
                processId: cb.getAttribute('data-processid')
            }));

        const applyBulkId = async (newValue, inputEl) => {
            if (!newValue) return;

            const selected = selectedCheckboxData();
            if (selected.length === 0) {
                newTab.alert("Selecione pelo menos um CV na tabela para aplicar o ID em lote.");
                if (inputEl) inputEl.value = '';
                return;
            }

            const newIds = newValue.split(',').map(s => s.trim()).filter(s => s !== '');
            if (newIds.length === 0) {
                if (inputEl) inputEl.value = '';
                return;
            }

            const freshDb = await this.getDB(isProcessoOnly);
            const modifiedCvs = [];

            selected.forEach(({ name, lattesId, processId }) => {
                const cvIndex = findCvIndex(freshDb, name, lattesId, processId);
                if (cvIndex >= 0) {
                    let existingIds = (freshDb[cvIndex].customId || '').split(',').map(s => s.trim()).filter(s => s !== '');
                    let modified = false;

                    newIds.forEach(id => {
                        if (!existingIds.includes(id)) {
                            existingIds.push(id);
                            modified = true;
                        }
                    });

                    if (modified) {
                        freshDb[cvIndex].customId = existingIds.join(', ');
                        modifiedCvs.push(freshDb[cvIndex]);
                    }
                }
            });

            if (modifiedCvs.length > 0) {
                await this.saveCVs(modifiedCvs);
                this.viewDB(newTab, { processOnly: isProcessoOnly });
            } else {
                if (inputEl) inputEl.value = '';
            }
        };

        if (bulkIdInput) {
            bulkIdInput.addEventListener('click', (e) => e.stopPropagation());
            bulkIdInput.addEventListener('input', (e) => {
                if (algumMarcado()) return;
                this.idFilter = e.currentTarget.value;
                aplicarFiltroId();
            });
            bulkIdInput.addEventListener('change', async (e) => {
                if (!algumMarcado()) return;   // sem marcados o campo so filtra
                await applyBulkId(e.currentTarget.value.trim(), e.currentTarget);
            });
        }

        if (bulkIdSelect) {
            bulkIdSelect.addEventListener('click', (e) => e.stopPropagation());
            bulkIdSelect.addEventListener('change', async (e) => {
                const selectedVal = e.currentTarget.value;
                e.currentTarget.value = "";
                if (!selectedVal) return;

                if (!algumMarcado()) {
                    // escolher um ID existente sem marcados filtra por ele
                    this.idFilter = selectedVal;
                    if (bulkIdInput) bulkIdInput.value = selectedVal;
                    aplicarFiltroId();
                    return;
                }

                const currentVal = bulkIdInput ? bulkIdInput.value.trim() : "";
                let existingIds = currentVal.split(',').map(s => s.trim()).filter(s => s !== '');
                
                if (!existingIds.includes(selectedVal)) {
                    existingIds.push(selectedVal);
                    const finalValue = existingIds.join(', ');
                    if (bulkIdInput) {
                        bulkIdInput.value = finalValue;
                        await applyBulkId(finalValue, bulkIdInput);
                    }
                }
            });
        }
        
        const bulkBtnReport = newTab.document.getElementById('bulk-btn-report');
        if (bulkBtnReport) {
            bulkBtnReport.addEventListener('click', async () => {
                const selected = selectedCheckboxData();
                if (selected.length === 0) {
                    newTab.alert("Selecione pelo menos um CV na tabela.");
                    return;
                }
                const selectedDb = db.filter(cv => linhaSelecionada(cv, selected));
                this.renderCVReport(selectedDb[0], newTab, selectedDb);
            });
        }

        // Limpa IDs de grupo dos CVs indicados. Um CV com um ID so: limpa direto (como
        // antes). Com mais de um ID, ou varios CVs (botao do cabecalho): o dialogo mostra
        // os IDs do conjunto e so os desmarcados saem, de cada CV que os tem.
        const limparIdsDe = async (alvos, emLote) => {
            const freshDb = await this.getDB(isProcessoOnly);
            const cvs = alvos.map(({ name, lattesId, processId }) => freshDb[findCvIndex(freshDb, name, lattesId, processId)])
                .filter(Boolean);
            const ids = this._idsDoConjunto(cvs);
            if (ids.length === 0) {
                if (emLote) this.showToast('Os CVs selecionados não têm ID.', '#e67e22');
                return;
            }
            const tirar = (!emLote && ids.length === 1) ? [ids[0].id] : await this.dialogoLimparIds(newTab, cvs);
            if (!tirar || tirar.length === 0) return;
            const mudados = cvs.filter(cv => this._removerIdsDoCv(cv, tirar));
            if (mudados.length === 0) return;
            await this.saveCVs(mudados);
            this.viewDB(newTab, { processOnly: isProcessoOnly });
        };

        const bulkBtnClear = newTab.document.getElementById('bulk-btn-clear');
        if (bulkBtnClear) {
            bulkBtnClear.addEventListener('click', async () => {
                const selected = selectedCheckboxData();
                if (selected.length === 0) return;
                await limparIdsDe(selected, true);
            });
        }

        // Lista de processos para colar na planilha do piccTools. Com linhas marcadas,
        // leva so elas; sem marcacao, leva a tabela inteira — que ja e o resultado do
        // filtro de faixa, porque ele e aplicado antes da renderizacao (as linhas de fora
        // nao chegam a existir), menos as escondidas pelo filtro de ID.
        const bulkBtnProcList = newTab.document.getElementById('bulk-btn-proclist');
        if (bulkBtnProcList) {
            bulkBtnProcList.addEventListener('click', () => {
                const selecionados = selectedCheckboxData();
                const usouSelecao = selecionados.length > 0;
                const fonte = usouSelecao
                    ? selecionados.map(s => s.processId)
                    : Array.from(rowCheckboxes)
                        .filter(cb => { const tr = cb.closest('tr'); return !tr || tr.style.display !== 'none'; })
                        .map(cb => cb.getAttribute('data-processid'));
                const processos = [...new Set(fonte.map(p => String(p || '').trim()).filter(Boolean))];
                if (processos.length === 0) {
                    newTab.alert('Nenhuma proposta com número de processo na tabela.');
                    return;
                }
                this.mostrarListaProcessos(newTab, processos, usouSelecao
                    ? 'apenas as propostas selecionadas'
                    : 'todas as propostas da tabela, já com o filtro atual');
            });
        }

        const bulkBtnDelete = newTab.document.getElementById('bulk-btn-delete');
        if (bulkBtnDelete) {
            bulkBtnDelete.addEventListener('click', async () => {
                const selected = selectedCheckboxData();
                if (selected.length === 0) return;

                if (newTab.confirm(`Tem certeza que deseja EXCLUIR ${selected.length} CV(s) do banco de dados? Esta ação não pode ser desfeita.`)) {
                    const freshDb = await this.getDB(isProcessoOnly);
                    const toRemove = freshDb.filter(cv => linhaSelecionada(cv, selected));
                    await this.removeCVs(toRemove);
                    this.viewDB(newTab, { processOnly: isProcessoOnly });
                }
            });
        }

        if (bulkBtnOpen) {
            bulkBtnOpen.addEventListener('click', () => {
                const selected = selectedCheckboxData();
                if (selected.length === 0) {
                    this.showToast('Nenhum CV selecionado.', '#e67e22');
                    return;
                }
                const MAX_OPEN = 10;
                if (selected.length > MAX_OPEN) {
                    if (!newTab.confirm(`Abrir ${selected.length} CVs de uma vez pode ser bloqueado pelo navegador. Continuar?`)) return;
                }
                selected.forEach(({ lattesId }) => {
                    const urlCv = window.JCRReportUtils.urlCurriculo(lattesId);
                    if (urlCv) newTab.open(urlCv, '_blank');
                });
            });
        }

        // Atualiza os marcados pela API do Lattes novo, um de cada vez, sem abrir abas.
        const bulkBtnApi = newTab.document.getElementById('bulk-btn-api');
        if (bulkBtnApi) {
            let apiEmAndamento = null;
            bulkBtnApi.addEventListener('click', async () => {
                if (apiEmAndamento) { apiEmAndamento(); return; }
                const selected = selectedCheckboxData();
                if (selected.length === 0) {
                    this.showToast('Nenhum CV selecionado.', '#e67e22');
                    return;
                }
                // Com o lote em andamento, o mesmo botao passa a cancelar: o curriculo que
                // esta sendo lido termina e os seguintes nao sao buscados.
                let cancelar = false;
                apiEmAndamento = () => {
                    cancelar = true;
                    bulkBtnApi.disabled = true;
                    bulkBtnApi.textContent = 'Cancelando…';
                };
                bulkBtnApi.title = 'Atualização em andamento. Clique para cancelar';
                bulkBtnApi.textContent = `✖ 0/${selected.length}`;
                let r;
                try {
                    r = await this.atualizarCvsPelaApi(selected.map(s => s.lattesId),
                        (feitos, total) => { if (!cancelar) bulkBtnApi.textContent = `✖ ${feitos}/${total}`; },
                        () => cancelar);
                } finally {
                    apiEmAndamento = null;
                }
                const partes = [`${r.atualizados} atualizado(s)`];
                if (r.cancelados) partes.push(`${r.cancelados} não atualizado(s) (cancelado)`);
                if (r.semId) partes.push(`${r.semId} sem ID Lattes`);
                if (r.falhas.length) partes.push(`${r.falhas.length} com falha`);
                if (r.falhas.length) console.warn('[JCRLattes] Falhas ao atualizar pela API:', r.falhas);
                await this.viewDB(newTab, { processOnly: isProcessoOnly });
                this.showToast(partes.join(', ') + (r.falhas.length ? '. Abra esses CVs no Lattes para atualizar.' : '.'),
                    (r.falhas.length || r.cancelados) ? '#e67e22' : '#4CAF50');
            });
        }

        const openCvBtns = newTab.document.querySelectorAll('.btn-open-cv');
        openCvBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                const lattesId = e.currentTarget.getAttribute('data-lattesid');
                const urlCv = window.JCRReportUtils.urlCurriculo(lattesId);
                if (urlCv) newTab.open(urlCv, '_blank');
            });
        });

        // Botao 🧹 da linha (o do cabecalho de grupo, #group-btn-clear, tem a mesma classe
        // e o seu proprio handler: fica de fora).
        const clearIdBtns = newTab.document.querySelectorAll('.btn-clear-id:not(#group-btn-clear)');
        clearIdBtns.forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const alvo = e.currentTarget;
                await limparIdsDe([{
                    name: alvo.getAttribute('data-name'),
                    lattesId: alvo.getAttribute('data-lattesid'),
                    processId: alvo.getAttribute('data-processid')
                }], false);
            });
        });

        const deleteRowBtns = newTab.document.querySelectorAll('.btn-delete-row');
        deleteRowBtns.forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const name = e.currentTarget.getAttribute('data-name');
                const lattesId = e.currentTarget.getAttribute('data-lattesid');
                const processId = e.currentTarget.getAttribute('data-processid');
                const itemLabel = processId || name || 'este registro';

                if (newTab.confirm(`Tem certeza que deseja EXCLUIR "${itemLabel}" do banco de dados?`)) {
                    const freshDb = await this.getDB(isProcessoOnly);
                    const target = freshDb.find(cv => this._mesmoRegistro(cv, name, lattesId, processId));
                    if (target) {
                        await this.removeCVs([target]);
                        this.viewDB(newTab, { processOnly: isProcessoOnly });
                    }
                }
            });
        });

        const handleOpenReport = (btn) => {
            const name = btn.getAttribute('data-name');
            const lattesId = btn.getAttribute('data-lattesid');
            const processId = btn.getAttribute('data-processid');
            
            const target = db.find(cv => this._mesmoRegistro(cv, name, lattesId, processId));

            if (target) {
                if (isProcessoOnly || target.isProcesso || target.processId) {
                    this.renderProcessReport(target, newTab, this._listaNavegacao(db, target, selectedCheckboxData()));
                } else {
                    this.renderCVReport(target, newTab, db);
                }
            }
        };

        const processReportBtns = newTab.document.querySelectorAll('.btn-process-report');
        processReportBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                handleOpenReport(e.currentTarget);
            });
        });

        const viewReportBtns = newTab.document.querySelectorAll('tbody .btn-view-report');
        viewReportBtns.forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                handleOpenReport(e.currentTarget);
            });
        });

        // Filtro por faixa
        const faixaSelect = newTab.document.getElementById('faixa-filter-select');
        if (faixaSelect) {
            faixaSelect.addEventListener('click', (e) => e.stopPropagation());   // o <th> em volta ordena ao clicar
            faixaSelect.addEventListener('change', (e) => {
                this.faixaFilter = e.target.value;
                this.viewDB(newTab, { processOnly: isProcessoOnly });
            });
        }

        // Add sorting event listeners to headers
        const headers = newTab.document.querySelectorAll('.sortable-header');
        headers.forEach(th => {
            th.addEventListener('click', () => {
                const key = th.getAttribute('data-key');
                if (this.sortConfig.key === key) {
                    this.sortConfig.ascending = !this.sortConfig.ascending;
                } else {
                    this.sortConfig.key = key;
                    this.sortConfig.ascending = true;
                }
                this.viewDB(newTab, { processOnly: isProcessoOnly });
            });
        });

        // Group Handlers
        const updateGroupStats = async (groupId) => {
            const groupActions = newTab.document.getElementById('group-actions-container');
            const groupStats = newTab.document.getElementById('group-stats-display');
            
            if (!groupId) {
                groupActions.style.display = 'none';
                groupStats.style.display = 'none';
                newTab.currentGroupCvData = null;
                return;
            }

            groupActions.style.display = 'flex';
            groupStats.style.display = 'block';

            const displayIds = ['gstat-membros', 'gstat-total', 'gstat-jcr', 'gstat-gc', 'gstat-citacoes', 'gstat-hindex', 'gstat-doutorado', 'gstat-mestrado', 'gstat-patentes'];
            displayIds.forEach(id => {
                const el = newTab.document.getElementById(id);
                if (el) el.innerHTML = '<span style="color: #888; font-size: 0.8em;">...</span>';
            });
            const membrosEl = newTab.document.getElementById('gstat-membros');
            if (membrosEl) membrosEl.innerHTML = '<span style="color: #888; font-size: 0.6em;">Processando...</span>';

            // Yield execution to allow browser to render the loading state
            await new Promise(r => setTimeout(r, 50));

            const db = await this.getDB();
            const isSelectionGroup = groupId === '__selecionados__';
            let groupCvs;
            if (isSelectionGroup) {
                const selected = selectedCheckboxData();
                groupCvs = db.filter(cv => linhaSelecionada(cv, selected));
                if (groupCvs.length === 0) {
                    newTab.alert('Selecione pelo menos um CV nos checkboxes da tabela.');
                    groupActions.style.display = 'none';
                    groupStats.style.display = 'none';
                    newTab.currentGroupCvData = null;
                    const sel = newTab.document.getElementById('group-id-select');
                    if (sel) sel.value = '';
                    return;
                }
            } else {
                // quem participou do grupo so por um tempo entra com o que fez nele
                const anoGrupo = new Date().getFullYear();
                groupCvs = db.filter(cv => {
                    const ids = (cv.customId || '').split(',').map(s => s.trim());
                    return ids.includes(groupId);
                }).map(cv => this._cvNoPeriodoDoGrupo(cv, groupId, anoGrupo));
            }

            // Ações de ID de grupo (exportar/renomear/limpar/excluir) não se aplicam
            // à seleção via checkboxes — só o relatório fica disponível.
            ['group-btn-export-json', 'group-btn-rename', 'group-btn-clear', 'group-btn-delete'].forEach(id => {
                const btn = newTab.document.getElementById(id);
                if (btn) btn.style.display = isSelectionGroup ? 'none' : '';
            });

            let allPubs = [];
            let allPatents = [];
            let allEvents = [];
            let allSupervisions = [];

            for (const cv of groupCvs) {
                if (cv.publications) allPubs = allPubs.concat(cv.publications);
                if (cv.rawPatents) allPatents = allPatents.concat(cv.rawPatents);
                if (cv.rawEvents) allEvents = allEvents.concat(cv.rawEvents);
                if (cv.supervisions && cv.supervisions.raw) {
                    allSupervisions = allSupervisions.concat(cv.supervisions.raw);
                }
            }

            const uniquePubs = this.deduplicateItems(allPubs, 'doi', 'reference');
            const uniquePatents = this.deduplicateItems(allPatents, 'registro', 'reference');
            const uniqueEvents = this.deduplicateItems(allEvents, null, 'reference');
            const uniqueSupervisions = this.deduplicateItems(allSupervisions, null, 'reference');

            let groupInCourse = {};
            let groupConcluded = {};
            uniqueSupervisions.forEach(s => {
                const cat = s.category;
                if (!cat) return;
                if (s.status === 'Concluída') {
                    if (!groupConcluded[cat]) groupConcluded[cat] = [];
                    if (s.year && !isNaN(s.year)) {
                        groupConcluded[cat].push(parseInt(s.year));
                    }
                } else if (s.status === 'Em andamento') {
                    groupInCourse[cat] = (groupInCourse[cat] || 0) + 1;
                }
            });

            const groupCvData = {
                name: `Grupo: ${isSelectionGroup ? 'Seleção' : groupId} (${groupCvs.length} membros)`,
                lattesId: '',
                dateAdded: new Date().toISOString(),
                publications: uniquePubs,
                rawPatents: uniquePatents,
                rawEvents: uniqueEvents,
                supervisions: { 
                    raw: uniqueSupervisions,
                    inCourse: groupInCourse,
                    concluded: groupConcluded
                },
                declaredCitations: null,
                ridStats: null,
                researcherIdLink: null,
                highJcr: 7.0,
                lowJcr: 1.5,
                groupMembers: groupCvs,
            };

            const currentYear = new Date().getFullYear();
            const stats = window.JCRReportUtils.calculateReportStats(
                groupCvData.publications,
                groupCvData.rawPatents,
                groupCvData.rawEvents,
                groupCvData.supervisions,
                groupCvData.declaredCitations,
                currentYear,
                1,
                currentYear - 5,
                currentYear - 10,
                currentYear - 1,
                parseFloat(groupCvData.highJcr),
                parseFloat(groupCvData.lowJcr)
            );

            newTab.currentGroupCvData = groupCvData;

            newTab.document.getElementById('gstat-membros').innerText = groupCvs.length;
            newTab.document.getElementById('gstat-total').innerText = stats.all.total.count;
            newTab.document.getElementById('gstat-jcr').innerText = stats.all.total.countWithJcr;
            newTab.document.getElementById('gstat-gc').innerText =
                (window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS && window.JCRReportUtils.autoriaConfiavelNoGrupo(groupCvs))
                    ? stats.all.total.gcCount : '—';
            newTab.document.getElementById('gstat-citacoes').innerText = stats.all.citations.wos.sum;
            newTab.document.getElementById('gstat-hindex').innerText = stats.all.citations.wos.hIndex;
            
            const phdCount = Array.isArray(stats.supervisions?.concluded?.['Tese de doutorado']) ? stats.supervisions.concluded['Tese de doutorado'].length : 0;
            const mscCount = Array.isArray(stats.supervisions?.concluded?.['Dissertação de mestrado']) ? stats.supervisions.concluded['Dissertação de mestrado'].length : 0;
            
            newTab.document.getElementById('gstat-doutorado').innerText = phdCount;
            newTab.document.getElementById('gstat-mestrado').innerText = mscCount;
            newTab.document.getElementById('gstat-patentes').innerText = stats.all.patents?.total || 0;
        };

        const groupSelect = newTab.document.getElementById('group-id-select');
        if (groupSelect) {
            groupSelect.addEventListener('change', (e) => updateGroupStats(e.target.value));
        }

        const groupBtnReport = newTab.document.getElementById('group-btn-report');
        if (groupBtnReport) {
            groupBtnReport.addEventListener('click', () => {
                if (newTab.currentGroupCvData) {
                    this.renderCVReport(newTab.currentGroupCvData, newTab);
                }
            });
        }

        const groupBtnExportJson = newTab.document.getElementById('group-btn-export-json');
        if (groupBtnExportJson) {
            groupBtnExportJson.addEventListener('click', async () => {
                const groupId = groupSelect.value;
                if (!groupId) return;
                
                const db = await this.getDB();
                const groupCvs = db.filter(cv => {
                    let ids = (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== '');
                    return ids.includes(groupId);
                });
                
                if (groupCvs.length === 0) {
                    newTab.alert("Nenhum CV encontrado para este grupo.");
                    return;
                }

                const jsonContent = JSON.stringify(groupCvs, null, 2);
                const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
                const url = URL.createObjectURL(blob);
                const link = newTab.document.createElement("a");
                link.setAttribute("href", url);
                link.setAttribute("download", `${groupId}_jcr_lattes_database_backup.json`);
                newTab.document.body.appendChild(link);
                link.click();
                newTab.document.body.removeChild(link);
                setTimeout(() => URL.revokeObjectURL(url), 100);
            });
        }

        const groupBtnRename = newTab.document.getElementById('group-btn-rename');
        if (groupBtnRename) {
            groupBtnRename.addEventListener('click', async () => {
                const groupId = groupSelect.value;
                if (!groupId) return;
                const newId = newTab.prompt(`Digite o novo ID para substituir '${groupId}':`);
                if (newId !== null && newId.trim() !== '') {
                    const cleanNewId = newId.trim();
                    const db = await this.getDB();
                    const modifiedCvs = [];
                    db.forEach(cv => {
                        let ids = (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== '');
                        if (ids.includes(groupId)) {
                            const index = ids.indexOf(groupId);
                            ids[index] = cleanNewId;
                            cv.customId = [...new Set(ids)].join(', ');
                            if (cv.idPeriodos && cv.idPeriodos[groupId]) {
                                cv.idPeriodos[cleanNewId] = cv.idPeriodos[groupId];
                                delete cv.idPeriodos[groupId];
                            }
                            modifiedCvs.push(cv);
                        }
                    });
                    await this.saveCVs(modifiedCvs);
                    this.viewDB(newTab);
                }
            });
        }

        const groupBtnClear = newTab.document.getElementById('group-btn-clear');
        if (groupBtnClear) {
            groupBtnClear.addEventListener('click', async () => {
                const groupId = groupSelect.value;
                if (!groupId) return;
                if (newTab.confirm(`Tem certeza que deseja limpar o ID '${groupId}' de todos os currículos?`)) {
                    const db = await this.getDB();
                    const modifiedCvs = [];
                    db.forEach(cv => {
                        let ids = (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== '');
                        if (ids.includes(groupId)) {
                            ids = ids.filter(id => id !== groupId);
                            cv.customId = ids.join(', ');
                            if (cv.idPeriodos) delete cv.idPeriodos[groupId];
                            modifiedCvs.push(cv);
                        }
                    });
                    await this.saveCVs(modifiedCvs);
                    this.viewDB(newTab);
                }
            });
        }

        const groupBtnDelete = newTab.document.getElementById('group-btn-delete');
        if (groupBtnDelete) {
            groupBtnDelete.addEventListener('click', async () => {
                const groupId = groupSelect.value;
                if (!groupId) return;
                if (newTab.confirm(`ATENÇÃO! Tem certeza que deseja EXCLUIR permanentemente todos os currículos com ID '${groupId}' do banco de dados?`)) {
                    const db = await this.getDB();
                    const toRemove = db.filter(cv => {
                        let ids = (cv.customId || '').split(',').map(s => s.trim()).filter(s => s !== '');
                        return ids.includes(groupId);
                    });
                    await this.removeCVs(toRemove);
                }
            });
        }
    },

    // ---------------------------------------------------------------------------
    // Fonte do relatorio consolidado: os CVs da equipe ou a pagina "Producoes e
    // Orientacoes" do proponente. A pagina do efomento cobre apenas os ultimos 10
    // anos e nao traz citacoes por artigo, mas serve quando nenhum membro tem CV
    // no banco — que e o caso mais comum antes de abrir os curriculos no Lattes.
    // ---------------------------------------------------------------------------
    _cvDataDeProducoes: function (proc, htmlProducoes) {
        if (!htmlProducoes || !window.JCRProducoes || typeof window.JCRProducoes.parse !== 'function') return null;
        let lido;
        try {
            lido = window.JCRProducoes.parse(htmlProducoes);
        } catch (e) {
            console.warn('[dbTools] Falha ao ler a página de produções:', e);
            return null;
        }
        if (!lido || (lido.publications.length === 0 && lido.supervisions.raw.length === 0 && lido.patents.length === 0)) {
            return null;
        }

        const nome = lido.nome || (proc && proc.proponente && proc.proponente.name) || (proc && proc.name) || 'Proponente';
        return {
            name: nome,
            lattesId: (proc && proc.proponente && proc.proponente.lattesId) || '',
            dateAdded: new Date().toISOString(),
            publications: lido.publications,
            rawPatents: lido.patents,
            rawEvents: [],                       // trabalhos em eventos ficam de fora
            supervisions: lido.supervisions,
            declaredCitations: lido.declaredCitations,
            ridStats: null,
            researcherIdLink: null,
            highJcr: 7.0,
            lowJcr: 1.5,
            groupMembers: [],
            allTeamCvs: [],
            _fonte: 'producoes',
            _fonteNome: nome,
            _fonteAnos: { min: lido.anoMin, max: lido.anoMax },
            _fonteNivel: lido.nivel,
            _fonteDuplicatas: lido.duplicatasRemovidas || 0
        };
    },

    renderProcessReport: async function(processData, newTab, sortedDb = null) {
        if (!processData || !newTab) return;

        const prop = processData.proponente || {};
        const proponenteName = prop.name || processData.name || 'Proponente';

        const safeProcessId = (processData.processId || 'projeto').replace(/[\/\\?%*:|"<>]/g, '-').trim();

        const folderPath = this._projectFolderPath(processData);
        const uf = prop.uf || '-';
        const inst = prop.instituicao || '-';

        // Fetch all individual CV entries in general DB and dedicated piccTools DB
        const allDbCvs = await this.getDB(false);
        const piccCvs = await this.getPiccCVs();
        const combinedCvs = [...piccCvs, ...allDbCvs];

        // 1. Team Members Structure
        let teamMembers = [];
        teamMembers.push({
            name: proponenteName,
            role: 'Proponente / Coordenador',
            formacao: prop.formacao || '',
            bolsa: prop.bolsa || '-',
            instituicao: inst,
            lattesId: processData.lattesId || prop.lattesId || '',
            cvLink: prop.cvLink || ''
        });

        if (Array.isArray(processData.teamMembers)) {
            processData.teamMembers.forEach(tm => {
                if (tm && tm.name && !teamMembers.some(m => this._mesmoMembro(m, tm))) {
                    teamMembers.push({
                        name: tm.name,
                        role: tm.categoria || tm.role || 'Membro da Equipe',
                        formacao: tm.formacao || '',
                        bolsa: tm.bolsa || '-',
                        instituicao: tm.instituicao || '-',
                        lattesId: tm.lattesId || '',
                        cvLink: tm.cvLink || ''
                    });
                }
            });
        }

        // Check which team members exist in the DB with full parsed CV data
        const excludedCvKeys = Array.isArray(processData.excludedCvKeys) ? processData.excludedCvKeys : [];
        let foundGroupCvs = [];

        // Apenas seleciona os CVs que entram no consolidado. A tabela da equipe é montada
        // em renderCVReport(); a versão que existia aqui era atribuída e nunca usada.
        teamMembers.forEach((member) => {
            const memberCv = this._acharPesquisador(combinedCvs, member.name, member.lattesId, cv => !cv.isProcesso);
            const hasFullCvData = !!(memberCv && this.isFullCv(memberCv));
            
            const memberKey = member.lattesId || member.name;
            const isExcluded = excludedCvKeys.includes(memberKey) || excludedCvKeys.includes(member.name);
            const isIncluded = !isExcluded;

            if (hasFullCvData && memberCv && isIncluded) {
                foundGroupCvs.push(memberCv);
            }
        });


        // Build Group Statistics and full groupCvData for team members present in DB
        let uniquePubs = [];
        let uniquePatents = [];
        let uniqueEvents = [];
        let uniqueSupervisions = [];
        let groupConcluded = {};
        let groupInCourse = {};

        if (foundGroupCvs.length > 0) {
            foundGroupCvs.forEach(cv => {
                if (Array.isArray(cv.publications)) {
                    cv.publications.forEach(p => {
                        const pTitle = (p.paperTitle || p.title || '').trim().toLowerCase();
                        const pDoi = (p.doi || '').trim().toLowerCase();
                        const exists = uniquePubs.some(existing => {
                            const exDoi = (existing.doi || '').trim().toLowerCase();
                            if (exDoi && pDoi && exDoi === pDoi) return true;
                            const exTitle = (existing.paperTitle || existing.title || '').trim().toLowerCase();
                            return exTitle && pTitle && exTitle === pTitle;
                        });
                        if (!exists) uniquePubs.push(p);
                    });
                }
                if (Array.isArray(cv.rawPatents)) {
                    cv.rawPatents.forEach(pat => {
                        if (!uniquePatents.some(existing => existing.title && pat.title && existing.title.toLowerCase() === pat.title.toLowerCase())) {
                            uniquePatents.push(pat);
                        }
                    });
                }
                if (Array.isArray(cv.rawEvents)) {
                    cv.rawEvents.forEach(ev => {
                        if (!uniqueEvents.some(existing => existing.name && ev.name && existing.name.toLowerCase() === ev.name.toLowerCase())) {
                            uniqueEvents.push(ev);
                        }
                    });
                }
                if (cv.supervisions) {
                    const rawSup = Array.isArray(cv.supervisions.raw) ? cv.supervisions.raw : (Array.isArray(cv.supervisions) ? cv.supervisions : []);
                    rawSup.forEach(s => {
                        uniqueSupervisions.push(s);
                        const cat = s.category || 'Outras';
                        if (s.status === 'Concluída') {
                            if (!groupConcluded[cat]) groupConcluded[cat] = [];
                            if (s.year && !isNaN(s.year)) groupConcluded[cat].push(parseInt(s.year));
                        } else if (s.status === 'Em andamento') {
                            groupInCourse[cat] = (groupInCourse[cat] || 0) + 1;
                        }
                    });
                }
            });
        }

        const groupCvData = {
            name: `Equipe da Proposta ${processData.processId || ''} (${foundGroupCvs.length} membros)`,
            lattesId: '',
            dateAdded: new Date().toISOString(),
            publications: uniquePubs,
            rawPatents: uniquePatents,
            rawEvents: uniqueEvents,
            supervisions: {
                raw: uniqueSupervisions,
                inCourse: groupInCourse,
                concluded: groupConcluded
            },
            declaredCitations: null,
            ridStats: null,
            researcherIdLink: null,
            highJcr: 7.0,
            lowJcr: 1.5,
            groupMembers: foundGroupCvs,
            allTeamCvs: combinedCvs
        };

        // ---- Fonte do relatorio ----
        // Preferencia gravada na proposta; sem ela, usa as producoes quando nenhum
        // membro da equipe tem CV no banco.
        let htmlProducoes = processData.producoesHtml || '';
        if (!htmlProducoes && processData.processId) {
            try {
                const blobs = await this.getProcBlobs(processData.processId);
                htmlProducoes = (blobs && blobs.producoes) || '';
            } catch (e) { /* segue sem as producoes */ }
        }
        const temProducoes = !!htmlProducoes;
        const temCvs = foundGroupCvs.length > 0;
        const escolha = processData.fonteRelatorio;      // 'cvs' | 'producoes' | undefined
        const usarProducoes = temProducoes && (escolha === 'producoes' || (!escolha && !temCvs));

        let dadosRelatorio = groupCvData;
        if (usarProducoes) {
            const deProducoes = this._cvDataDeProducoes(processData, htmlProducoes);
            if (deProducoes) {
                deProducoes.allTeamCvs = combinedCvs;
                dadosRelatorio = deProducoes;
            }
        }
        dadosRelatorio._temProducoes = temProducoes;
        dadosRelatorio._temCvs = temCvs;
        dadosRelatorio._totalCvs = foundGroupCvs.length;

        return this.renderCVReport(dadosRelatorio, newTab, sortedDb, processData);
    },

    // Blocos recolhíveis de uma lista do relatório — publicações e orientações usam esta
    // mesma função. Elas foram escritas em momentos diferentes e o estilo tinha divergido;
    // com um desenhista só, "mesmo estilo" continua verdade depois de qualquer ajuste.
    //
    // Recebe os blocos no formato que report_utils devolve ({ titulo, grupos, total }) e
    // `linhaHTML(item, n)`, que sabe desenhar um item — é a única parte que difere entre
    // as duas listas. Grupo sem título não vira subtítulo: é o caso das publicações, que
    // não têm segundo nível.
    // `reiniciar` recomeca a numeracao a cada conjunto: o grupo com titulo (categoria)
    // ou, sem ele, o bloco (ano).
    _listaEmBlocosHTML: function (blocos, linhaHTML, rotuloTotal, reiniciar) {
        const rotulo = rotuloTotal || 'item(ns)';
        let n = 0;
        let html = '';
        (Array.isArray(blocos) ? blocos : []).forEach(bloco => {
            html += `
            <div style="margin-bottom: 15px;">
                <div class="jcr-bloco-header" style="background: #e0e0e0; padding: 6px 12px; cursor: pointer; font-weight: bold; border-radius: 4px; display: flex; justify-content: space-between; border: 1px solid #ccc;">
                    <span>${this._esc(bloco.titulo)}</span>
                    <span><span style="font-weight: normal; color: #555; margin-right: 10px;">${bloco.total} ${rotulo}</span><span class="y-icon">[-]</span></span>
                </div>
                <div class="jcr-bloco-content" style="padding: 12px; border: 1px solid #ccc; border-top: none; background: #fff; display: block; border-radius: 0 0 4px 4px;">`;

            bloco.grupos.forEach(grupo => {
                if (reiniciar) n = 0;
                if (grupo.titulo) {
                    html += `<div style="font-weight: bold; color: #37474F; margin: 4px 0 6px;">${this._esc(grupo.titulo)} <span style="font-weight: normal; color: #777;">(${grupo.itens.length})</span></div>`;
                }
                grupo.itens.forEach(item => {
                    n++;
                    html += `<div style="margin-bottom: 12px; padding-bottom: 12px; border-bottom: 1px dashed #ddd; text-align: left;">
                        ${linhaHTML(item, n)}
                    </div>`;
                });
            });

            html += `</div></div>`;
        });
        return html;
    },

    // Recolher/expandir de cada bloco. Era inline em onclick, bloqueado pela CSP em db.html.
    _ligarBlocosRecolhiveis: function (container) {
        if (!container || typeof container.querySelectorAll !== 'function') return;
        container.querySelectorAll('.jcr-bloco-header').forEach(header => {
            header.addEventListener('click', () => {
                const content = header.nextElementSibling;
                if (!content) return;
                const escondido = content.style.display === 'none';
                content.style.display = escondido ? 'block' : 'none';
                const icon = header.querySelector('.y-icon');
                if (icon) icon.textContent = escondido ? '[-]' : '[+]';
            });
        });
    },

    // Campo "Periodo (anos)" das secoes do relatorio, todos com a mesma regra
    // (JCRReportUtils.inicioDoPeriodo): N anos completos + o atual, 0 = so o ano
    // atual, e "Toda a carreira" num checkbox ao lado, que desliga o numero. O tooltip
    // mostra o periodo por extenso. Na impressao sai o numero ou "toda a carreira".
    _seletorPeriodoHTML: function (id, anos, carreira, anoAtual) {
        const titulo = window.JCRReportUtils.descricaoPeriodo(carreira ? null : anos, anoAtual);
        return `<span class="jcr-periodo${carreira ? ' carreira' : ''}" title="${this._esc(titulo)}">Período (anos): <input type="number" id="${id}" value="${this._esc(String(anos))}" min="0" style="width: 50px; padding: 2px;"${carreira ? ' disabled' : ''}>
            <label class="no-print" style="cursor: pointer;"><input type="checkbox" id="${id}-carreira"${carreira ? ' checked' : ''}> Toda a carreira</label><span class="somente-impressao jcr-periodo-carreira-txt" style="display: none;">toda a carreira</span></span>`;
    },

    // Liga um campo de _seletorPeriodoHTML. Nao ha botao Atualizar: o tooltip
    // acompanha o numero e a secao se refaz sozinha (aoMudar) — na hora ao marcar a
    // carreira, e com um pequeno atraso ao mexer no numero, para nao recalcular a cada
    // clique nas setas. Campo vazio (apagando para digitar outro) nao dispara nada.
    // Devolve o leitor do campo: { anos, carreira, valor }, com valor = null na
    // carreira toda (o que os calculos esperam).
    _ligarSeletorPeriodo: function (doc, id, anoAtual, aoMudar) {
        const inp = doc.getElementById(id);
        const chk = doc.getElementById(id + '-carreira');
        const caixa = inp && typeof inp.closest === 'function' ? inp.closest('.jcr-periodo') : null;
        const ler = () => {
            const v = parseInt(inp && inp.value, 10);
            const anos = isNaN(v) || v < 0 ? 0 : v;
            const carreira = !!(chk && chk.checked);
            return { anos: anos, carreira: carreira, valor: carreira ? null : anos };
        };
        const atualizar = () => {
            const p = ler();
            if (inp) inp.disabled = p.carreira;
            if (caixa) {
                caixa.classList.toggle('carreira', p.carreira);
                caixa.title = window.JCRReportUtils.descricaoPeriodo(p.valor, anoAtual);
            }
        };
        const disparar = this._comAtraso(aoMudar);
        if (inp) inp.addEventListener('input', () => {
            atualizar();
            if (inp.value !== '') disparar();
        });
        if (chk) chk.addEventListener('change', () => { atualizar(); disparar.agora(); });
        return ler;
    },

    // Chama fn so depois de `ms` sem novas chamadas; .agora() chama na hora e
    // cancela a pendente.
    _comAtraso: function (fn, ms) {
        let t = null;
        const f = () => {
            clearTimeout(t);
            t = setTimeout(() => { t = null; if (fn) fn(); }, ms || 600);
        };
        f.agora = () => { clearTimeout(t); t = null; if (fn) fn(); };
        return f;
    },

    // Abre uma secao recolhivel do relatorio (o que o clique no cabecalho faria).
    _abrirSecao: function (content, header) {
        if (content) content.style.display = 'block';
        const icone = header && header.querySelector('.toggle-icon');
        if (icone) icone.textContent = '[-]';
    },

    // Controles de cópia de uma lista: o checkbox da numeração, o botão e o aviso. Ficam
    // por último no cabeçalho, depois dos filtros — são o que se usa no fim, e é onde o
    // usuário espera achá-los nas duas listas.
    //
    // A numeração começa desligada: colada num documento ela vira texto fixo, e qualquer
    // linha inserida depois obriga a renumerar tudo à mão. Quem quiser a lista pronta,
    // com número, marca a caixa. A lista NA TELA é sempre numerada — ali o número serve
    // para ler e contar, e não vai para lugar nenhum.
    //
    // "Reiniciar" (a cada grupo) vale para a tela e para a copia: a contagem recomeca em
    // cada conjunto depois de um separador (ano ou categoria).
    _opcoesDeCopiaHTML: function (prefixo, numerar, reiniciar) {
        return `
            <label class="no-print" style="cursor: pointer; color: #555;" title="Reiniciar a numeração a cada grupo: recomeça em 1 a cada ano ou categoria, na tela e no texto copiado.">
                <input type="checkbox" id="chk-${prefixo}-list-reiniciar" ${reiniciar ? 'checked' : ''}> Reiniciar
            </label>
            <label class="no-print" style="cursor: pointer; color: #555;" title="Numerar ao copiar: inclui a numeração no texto copiado. A lista na tela é sempre numerada.">
                <input type="checkbox" id="chk-${prefixo}-list-numerar" ${numerar ? 'checked' : ''}> Numerar
            </label>
            <button id="btn-${prefixo}-list-copy" class="no-print" style="padding: 2px 8px; cursor: pointer; border-radius: 3px; border: 1px solid #1565C0; background: #fff; color: #1565C0;">📋 Copiar</button>
            <span id="${prefixo}-list-copy-aviso" class="no-print" style="font-size: 0.9em; font-weight: bold; color: #2E7D32; visibility: hidden;">✓ Copiado</span>`;
    },

    // Põe um texto na área de transferência da aba do relatório. Sem a API de clipboard
    // (aba sem permissão), cai num campo temporário selecionado e copiado à mão.
    _copiarTexto: async function (janela, texto) {
        try {
            if (janela.navigator && janela.navigator.clipboard) {
                await janela.navigator.clipboard.writeText(texto);
                return true;
            }
        } catch (e) { /* segue para o campo temporário */ }

        const doc = janela.document;
        const area = doc.createElement('textarea');
        area.value = texto;
        area.style.cssText = 'position: fixed; left: -9999px; top: 0;';
        doc.body.appendChild(area);
        area.select();
        let copiou = false;
        try { copiou = doc.execCommand('copy'); } catch (e) { copiou = false; }
        doc.body.removeChild(area);
        return copiou;
    },

    // Aviso "✓ Copiado" ao lado do botão, que some sozinho.
    _avisarCopia: function (janela, aviso, copiou) {
        if (!aviso) return;
        aviso.textContent = copiou ? '✓ Copiado' : 'Não foi possível copiar';
        aviso.style.color = copiou ? '#2E7D32' : '#E65100';
        aviso.style.visibility = 'visible';
        janela.setTimeout(() => { aviso.style.visibility = 'hidden'; }, 2500);
    },

    // ÓRFÃ PROPOSITAL — não remover.
    //
    // Desenha as orientações em tabela, uma coluna por campo, com os blocos de ano
    // recolhíveis. Foi a primeira versão da "Lista de Orientações"; o relatório hoje usa
    // a lista numerada, porque o destino dela é ser colada num documento e a tabela dava
    // mais trabalho de formatar do lado de lá. Fica aqui pronta, acompanhando o formato
    // de report_utils.orientacoesAgrupadas, para quando a tabela fizer falta.
    //
    // Usa as mesmas classes de bloco das duas listas vivas, entao quem a chamar liga o
    // recolher/expandir com _ligarBlocosRecolhiveis(container), como elas fazem.
    _orientacoesEmTabelaHTML: function (blocos) {
        const celula = 'padding: 5px 8px; border-bottom: 1px solid #eee; vertical-align: top;';
        let html = '';
        (Array.isArray(blocos) ? blocos : []).forEach(bloco => {
            html += `
            <div style="margin-bottom: 15px;">
                <div class="jcr-bloco-header" style="background: #e0e0e0; padding: 6px 12px; cursor: pointer; font-weight: bold; border-radius: 4px; display: flex; justify-content: space-between; border: 1px solid #ccc;">
                    <span>${this._esc(bloco.titulo)}</span>
                    <span><span style="font-weight: normal; color: #555; margin-right: 10px;">${bloco.total} orientação(ões)</span><span class="y-icon">[-]</span></span>
                </div>
                <div class="jcr-bloco-content" style="padding: 12px; border: 1px solid #ccc; border-top: none; background: #fff; display: block; border-radius: 0 0 4px 4px;">`;

            bloco.grupos.forEach(grupo => {
                html += `<div style="margin-bottom: 12px;">
                    <div style="font-weight: bold; color: #37474F; margin-bottom: 4px;">${this._esc(grupo.titulo)} <span style="font-weight: normal; color: #777;">(${grupo.itens.length})</span></div>
                    <table style="width: 100%; border-collapse: collapse; font-size: 0.9em;">
                        <tbody>`;
                grupo.itens.forEach(o => {
                    html += `<tr>
                        <td style="${celula} font-weight: 600; white-space: nowrap;">${this._esc(o.aluno)}</td>
                        <td style="${celula}">${this._esc(o.titulo)}</td>
                        <td style="${celula} color: #555;">${this._esc(o.instituicao)}</td>
                        <td style="${celula} text-align: center; white-space: nowrap;">${o.ano || ''}</td>
                        <td style="${celula} color: #555; white-space: nowrap;">${this._esc(o.tipo)}</td>
                        <td style="${celula} color: #555;">${this._esc(window.JCRReportUtils.textoDeOrientadores(o.orientadores))}</td>
                    </tr>`;
                });
                html += `</tbody></table></div>`;
            });

            html += `</div></div>`;
        });
        return html;
    },

    renderCVReport: function(cvData, newTab, sortedDb = null, parentGroupData = null) {
        const publications = cvData.publications || [];
        const rawPatents = cvData.rawPatents || [];
        const rawEvents = cvData.rawEvents || [];
        const supervisions = cvData.supervisions || {};
        // As orientações linha a linha, cada uma marcada com o dono do CV de onde veio —
        // é assim que a lista sabe quem orientou, inclusive nas que estão em andamento,
        // cujo texto diz só "(Orientador)." sem nome.
        //
        // Num relatório de equipe a fonte são os CVs dos membros, e não o array já
        // unificado de cvData.supervisions: é a mesma orientação aparecendo no CV do
        // orientador E no do coorientador que revela a coorientação, e a unificação
        // desmancharia esse par. Quem junta os dois numa linha só é orientacoesAgrupadas.
        //
        // A cópia é rasa e proposital: marcar o registro original gravaria `_orientador`
        // no banco no próximo save.
        const cvsDoRelatorio = (Array.isArray(cvData.groupMembers) && cvData.groupMembers.length > 0)
            ? cvData.groupMembers
            : [cvData];
        const rawSupervisions = [];
        cvsDoRelatorio.forEach(cv => {
            if (!cv) return;
            const sup = cv.supervisions || {};
            const raw = Array.isArray(sup.raw) ? sup.raw : (Array.isArray(sup) ? sup : []);
            raw.forEach(s => {
                if (s) rawSupervisions.push(Object.assign({}, s, { _orientador: cv.name || '' }));
            });
        });
        const declaredCitations = cvData.declaredCitations || null;

        // Process entry metadata if called from renderProcessReport
        let projectHeaderHtml = '';
        let reviewsHtml = '';
        let hasGroupCvs = true;
        if (parentGroupData && (parentGroupData.processId || parentGroupData.isProcesso)) {
            const proc = parentGroupData;
            const prop = proc.proponente || {};
            const proponenteName = prop.name || proc.name || 'Proponente';
            const safeProcessId = (proc.processId || 'projeto').replace(/[\/\\?%*:|"<>]/g, '-').trim();
            const folderPath = this._projectFolderPath(proc);
            const inst = prop.instituicao || '-';

            // Navigation buttons for projects
            // Anterior/Proxima percorrem a lista recebida em sortedDb: a ordem da tabela
            // de propostas ou, quando ha selecao por checkbox, apenas os selecionados.
            // A posicao vem da chave da proposta e nao do processId cru: propostas sem
            // processId casavam todas entre si (undefined === undefined).
            let procNavHTML = '';
            if (Array.isArray(sortedDb) && sortedDb.length > 1) {
                const chaveAtual = this._chaveProposta(proc);
                let curIdx = sortedDb.indexOf(proc);
                if (curIdx === -1 && chaveAtual) {
                    curIdx = sortedDb.findIndex(p => this._chaveProposta(p) === chaveAtual);
                }
                if (curIdx !== -1) {
                    const prevIdx = curIdx > 0 ? curIdx - 1 : sortedDb.length - 1;
                    const nextIdx = curIdx < sortedDb.length - 1 ? curIdx + 1 : 0;
                    const prevP = sortedDb[prevIdx];
                    const nextP = sortedDb[nextIdx];
                    const rotulo = (p) => (p && (p.name || p.processId)) || 'Proposta';
                    const ehSelecao = sortedDb.jcrSelecao === true;
                    const navStyle = 'padding: 8px 14px; background: #95a5a6; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;';
                    procNavHTML = `
                        <button id="btn-prev-proc" data-navidx="${prevIdx}" style="${navStyle}" title="Proposta anterior: ${this._esc(rotulo(prevP))}">⬅️ Anterior</button>
                        <span class="no-print" style="font-size: 0.85em; font-weight: bold; background: rgba(255,255,255,0.2); padding: 5px 10px; border-radius: 4px; white-space: nowrap;" title="${ehSelecao ? 'Navegando apenas pelas propostas selecionadas na tabela' : 'Navegando por todas as propostas da tabela'}">${curIdx + 1} / ${sortedDb.length}${ehSelecao ? ' ✔ seleção' : ''}</span>
                        <button id="btn-next-proc" data-navidx="${nextIdx}" style="${navStyle}" title="Próxima proposta: ${this._esc(rotulo(nextP))}">Próxima ➡️</button>
                    `;
                }
            }

            // Bloco "Pareceres Ad-Hoc": um recolhivel por parecer, com o resultado no
            // titulo e a justificativa no corpo. O botao de abrir apenas aciona o botao
            // ja existente no card de documentos, para nao duplicar a cadeia de decisao
            // on-line / copia no banco / pasta sincronizada / busca na origem.
            const pareceresAdHocHtml = (() => {
                const lista = Array.isArray(proc.reviews) ? proc.reviews : [];
                if (lista.length === 0) return '';

                const avaliacoes = lista.map(r => this._avaliacaoParecer(r));
                const nR = avaliacoes.filter(a => a.sigla === 'R').length;
                const nNR = avaliacoes.filter(a => a.sigla === 'NR').length;
                const nSem = avaliacoes.length - nR - nNR;
                const resumo = [
                    nR ? `${nR} recomendada${nR > 1 ? 's' : ''}` : '',
                    nNR ? `${nNR} não recomendada${nNR > 1 ? 's' : ''}` : '',
                    nSem ? `${nSem} sem resultado` : ''
                ].filter(Boolean).join(', ');

                const blocos = lista.map((rev, idx) => {
                    const av = avaliacoes[idx];
                    const titulo = av.resultado || 'sem resultado de ad hoc';
                    const justificativa = (rev && typeof rev === 'object' && rev.justificativa)
                        ? String(rev.justificativa).trim() : '';
                    const corpo = justificativa
                        ? `<div style="margin-top: 10px; font-size: 0.9em; line-height: 1.55; color: #333; white-space: pre-wrap; word-break: break-word;">${this._esc(justificativa)}</div>`
                        : `<div style="margin-top: 10px; font-size: 0.85em; color: #777; font-style: italic;">Sem justificativa registrada nesta leitura. Abra o parecer para ver o conteúdo completo.</div>`;
                    return `
                        <details data-collapse-key="parecer-ad-hoc-${idx + 1}" style="background: #fff; border: 1px solid ${av.corBorda}; border-left: 5px solid ${av.cor}; border-radius: 6px; padding: 10px 12px; margin-bottom: 8px;">
                            <summary style="cursor: pointer; font-weight: bold; color: ${av.corTexto}; list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
                                <span>Ad-Hoc #${idx + 1}: ${this._esc(titulo)}</span>
                                <button class="btn-abrir-parecer no-print" data-parecer-idx="${idx}" style="background: ${av.cor}; color: white; border: none; padding: 3px 10px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.8em;" title="Abrir o parecer completo">📄 abrir</button>
                            </summary>
                            ${corpo}
                        </details>`;
                }).join('');

                return `
                <details data-collapse-key="pareceres-ad-hoc" style="margin-bottom: 20px; background: #FFF8E1; border: 1px solid #FFE082; border-radius: 8px; padding: 15px;">
                    <summary style="cursor: pointer; font-weight: bold; color: #E65100; font-size: 1.1em; list-style: none;">
                        ⚖️ Pareceres Ad-Hoc <span style="font-weight: normal; font-size: 0.82em; color: #795548;">(${lista.length}${resumo ? ' — ' + resumo : ''})</span>
                    </summary>
                    <div style="margin-top: 12px;">${blocos}</div>
                </details>`;
            })();

            // Parecer tecnico lido da coluna homonima da planilha: vazio, "Pre-selecionado"
            // ou "Nao pre-selecionado". Etiqueta de fundo BRANCO, com texto e borda na cor
            // do estado. Texto vermelho direto sobre o azul #1565C0 do cabecalho nao serve
            // (1,02:1 de contraste, some), e fundo vermelho vivo tambem nao (1,15:1): as
            // duas cores tem luminancia parecida. O branco e o que salta do cabecalho
            // (5,75:1), e a borda vermelha da a leitura de alerta.
            const parecerTexto = String(proc.parecerTecnico || '').trim();
            const parecerNegativo = parecerTexto
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().startsWith('nao');
            const parecerEstilo = parecerNegativo
                ? 'background: #ffffff; color: #C62828; border: 2px solid #C62828;'
                : 'background: #ffffff; color: #1B5E20; border: 2px solid #2E7D32;';
            const parecerTecnicoHTML = parecerTexto
                ? `<div style="margin-top: 6px; font-size: 0.85em;">📋 <strong>Parecer técnico:</strong> <span style="${parecerEstilo} font-weight: bold; padding: 3px 10px; border-radius: 4px;">${parecerNegativo ? '⚠️ ' : ''}${this._esc(parecerTexto)}</span></div>`
                : '';

            // Prioridade editavel no proprio relatorio: mesmos valores e mesmo destino
            // da coluna Prioridade da tabela de propostas, para o revisor classificar
            // sem ter de voltar a tabela. Fica em linha propria (flex-basis 100%) no
            // rodape do bloco de acoes, abaixo de Imprimir / Voltar as Propostas.
            const prioridadeAtual = (proc.prioridade !== undefined && proc.prioridade !== null && String(proc.prioridade).trim() !== '')
                ? String(proc.prioridade).trim() : '-';
            const prioridadeOpcoes = ['-', '0', '1', '2', '3', '4']
                .map(o => `<option value="${o}"${o === prioridadeAtual ? ' selected' : ''}>${o}</option>`).join('');
            const prioridadeHTML = `
                <div style="flex: 1 0 100%; display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 2px;">
                    <label for="proc-priority-select" style="font-weight: bold; font-size: 0.9em;" title="Prioridade da Proposta (-, 0, 1, 2, 3, 4)">🎯 Prioridade:</label>
                    <select id="proc-priority-select" style="padding: 4px 10px; border: 1px solid #ccc; border-radius: 3px; font-weight: bold; background: white; cursor: pointer;">${prioridadeOpcoes}</select>
                    <span id="proc-priority-status" style="font-size: 0.8em; color: #1B5E20; font-weight: bold; display: none; background: #E8F5E9; padding: 2px 8px; border-radius: 10px; border: 1px solid #A5D6A7;">✓ Salvo</span>
                </div>`;

            // Documents Card
            let filesHtml = `
                <div style="background: #E8F5E9; border: 1px solid #C8E6C9; border-radius: 8px; padding: 15px; margin-bottom: 20px;">
                    <h3 style="margin-top: 0; color: #2E7D32; font-size: 1.1em; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;">
                        <span>📁 Documentos e Arquivos da Proposta</span>
                        <div style="display: flex; align-items: center; gap: 12px; flex-wrap: wrap;">
                            <div style="display: flex; align-items: center; gap: 8px; background: #ffffff; border: 1px solid #A5D6A7; padding: 4px 12px; border-radius: 20px; font-size: 0.85em; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                                <span style="font-weight: bold; color: #1B5E20;">Modo de Leitura:</span>
                                <label style="cursor: pointer; display: flex; align-items: center; gap: 4px; font-weight: bold; color: #2E7D32;" title="Abrir usando os links diretos da Web / CNPq">
                                    <input type="radio" name="doc-source-mode" value="online" checked style="cursor: pointer; accent-color: #2E7D32;"> 🌐 On-line
                                </label>
                                <label style="cursor: pointer; display: flex; align-items: center; gap: 4px; font-weight: bold; color: #1565C0;" title="Abrir usando as cópias salvas no backup local">
                                    <input type="radio" name="doc-source-mode" value="offline" style="cursor: pointer; accent-color: #1565C0;"> 📂 Backup Local
                                </label>
                                <button id="btn-pasta-local" class="no-print" style="display: none; background: #ECEFF1; border: 1px solid #B0BEC5; color: #37474F; padding: 3px 10px; border-radius: 12px; cursor: pointer; font-size: 0.95em; font-weight: bold; white-space: nowrap;" title="Aponte a pasta piccData sincronizada para ler daqui os pareceres e CVs em HTML">📁 Pasta…</button>
                            </div>
                            <span style="font-size: 0.85em; font-weight: normal; background: #C8E6C9; color: #1B5E20; padding: 4px 10px; border-radius: 4px;">
                                📂 Pasta Local: <button id="btn-open-project-folder" data-folder="${this._esc(folderPath)}" style="background: none; border: none; color: #1B5E20; font-weight: bold; text-decoration: underline; cursor: pointer; padding: 0; font-size: 1em;" title="Clique para abrir esta pasta no Gerenciador de Arquivos">Downloads/${this._esc(folderPath)}/</button>
                            </span>
                        </div>
                    </h3>
                    <div style="display: flex; gap: 10px; flex-wrap: wrap; margin-top: 12px;">
                        ${(() => {
                            const pdfOnlineUrl = proc.pdfLink || '';
                            const onlineLabel = '📄 Proposta';
                            const offlineLabel = `📄 proposta_${safeProcessId}.pdf`;
                            return `<button id="btn-doc-proposta" class="btn-doc-item" data-online-label="${this._esc(onlineLabel)}" data-offline-label="${this._esc(offlineLabel)}" data-online-url="${this._esc(pdfOnlineUrl)}" style="background: #37474F; color: white; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85em; display: inline-flex; align-items: center; gap: 5px;" title="${this._esc(onlineLabel)}">${this._esc(onlineLabel)}</button>`;
                        })()}

                        ${(() => {
                            const congeladoUrl = prop.cvCongelado || proc.cvCongelado || (prop.cvLink && !prop.cvLink.includes('lattes.cnpq.br') ? prop.cvLink : '');
                            const safeLattesId = (prop.lattesId || proc.lattesId || 'proponente');
                            if (proc.cvHtml || congeladoUrl) {
                                const onlineLabel = '❄️ CV Lattes (Congelado)';
                                const offlineLabel = `❄️ curriculo_${safeLattesId}.html`;
                                return `<button id="btn-doc-cv-congelado" class="btn-doc-item" data-online-label="${this._esc(onlineLabel)}" data-offline-label="${this._esc(offlineLabel)}" data-online-url="${this._esc(congeladoUrl)}" style="background: #1976D2; color: white; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85em; display: inline-flex; align-items: center; gap: 5px;" title="${this._esc(onlineLabel)}">${this._esc(onlineLabel)}</button>`;
                            }
                            return '';
                        })()}

                        ${(() => {
                            let html = '';
                            const reviewsList = Array.isArray(proc.reviews) ? proc.reviews : [];

                            if (reviewsList.length > 0) {
                                reviewsList.forEach((rev, idx) => {
                                    const onlineUrl = (typeof rev === 'string') ? rev : (rev.link || '');
                                    // A sigla entra no lugar do icone e a cor acompanha, para dar
                                    // para varrer os pareceres de relance. Vai no proprio texto do
                                    // rotulo (e nao como marcacao) porque updateDocButtonsUI troca
                                    // os rotulos por textContent ao alternar on-line/backup.
                                    const av = this._avaliacaoParecer(rev);
                                    const marca = av.sigla ? `[${av.sigla}] ` : '📝 ';
                                    const onlineLabel = reviewsList.length > 1 ? `${marca}Parecer Ad-Hoc #${idx + 1}` : `${marca}Parecer Ad-Hoc`;
                                    const offlineLabel = `${marca}parecer_${idx + 1}.html`;
                                    const titulo = av.resultado
                                        ? `${onlineLabel} — ${av.resultado}`
                                        : onlineLabel;
                                    html += `<button id="btn-doc-parecer-${idx + 1}" class="btn-doc-item btn-doc-parecer-item" data-idx="${idx}" data-online-label="${this._esc(onlineLabel)}" data-offline-label="${this._esc(offlineLabel)}" data-online-url="${this._esc(onlineUrl)}" style="background: ${av.cor}; color: white; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85em; display: inline-flex; align-items: center; gap: 5px;" title="${this._esc(titulo)}">${this._esc(onlineLabel)}</button>`;
                                });
                            }
                            return html;
                        })()}

                        ${(() => {
                            if (!proc.producoesLink && !proc.producoesHtml) return '';
                            const onlineLabel = '📚 Produções e Orientações';
                            const offlineLabel = `📚 producoes_${safeProcessId}.html`;
                            return `<button id="btn-doc-producoes" class="btn-doc-item" data-online-label="${this._esc(onlineLabel)}" data-offline-label="${this._esc(offlineLabel)}" data-online-url="${this._esc(proc.producoesLink || '')}" style="background: #00838F; color: white; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85em; display: inline-flex; align-items: center; gap: 5px;" title="${this._esc(onlineLabel)}">${this._esc(onlineLabel)}</button>`;
                        })()}

                        ${(() => {
                            let html = '';
                            const rawAttList = (Array.isArray(proc.attachments) && proc.attachments.length > 0)
                                ? proc.attachments
                                : (proc.supplementaryLink ? [{ type: 'Anexo', url: proc.supplementaryLink }] : []);

                            const attList = [...rawAttList].sort((a, b) => {
                                const aType = (a.type || a.name || '').toLowerCase();
                                const bType = (b.type || b.name || '').toLowerCase();
                                const aIsCv = aType.includes('currículo') || aType.includes('curriculo') || aType.includes('cv');
                                const bIsCv = bType.includes('currículo') || bType.includes('curriculo') || bType.includes('cv');
                                if (aIsCv && !bIsCv) return 1;
                                if (!aIsCv && bIsCv) return -1;
                                return 0;
                            });

                            if (attList.length > 0) {
                                attList.forEach((att, idx) => {
                                    let typeName = (att.type || 'Anexo')
                                        .replace(/Curr[íi]culo\s+Lattes/gi, 'CV Lattes')
                                        .replace(/Curr[íi]culo/gi, 'CV')
                                        .replace(/Curriculum\s+Vitae/gi, 'CV');
                                    const onlineLabel = `📦 ${typeName}`;
                                    const safeType = String(att.type || 'anexo').toLowerCase().replace(/[^\w]/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'anexo';
                                    const countSuffix = attList.length > 1 ? `_${idx + 1}` : '';
                                    let ext = 'pdf';
                                    if (att.url && att.url.toLowerCase().includes('.zip')) ext = 'zip';
                                    else if (att.url && att.url.toLowerCase().includes('.doc')) ext = 'doc';
                                    const offlineLabel = `📦 anexo_${safeType}${countSuffix}_${safeProcessId}.${ext}`;
                                    const onlineUrl = att.url || '';
                                    html += `<button id="btn-doc-anexo-${idx + 1}" class="btn-doc-item btn-doc-anexo-item" data-idx="${idx}" data-online-label="${this._esc(onlineLabel)}" data-offline-label="${this._esc(offlineLabel)}" data-online-url="${this._esc(onlineUrl)}" style="background: #7B1FA2; color: white; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; font-weight: bold; font-size: 0.85em; display: inline-flex; align-items: center; gap: 5px;" title="${this._esc(onlineLabel)}">${this._esc(onlineLabel)}</button>`;
                                });
                            }
                            return html;
                        })()}
                    </div>
                </div>
            `;

            // Team Members Structure
            // srcIdx liga cada linha da tabela ao dado de origem: -1 e o proponente
            // (proc.proponente), >= 0 e a posicao em proc.teamMembers. A tabela filtra
            // duplicatas, entao o indice da linha nao serve para editar/remover.
            let teamMembers = [];
            teamMembers.push({
                name: proponenteName,
                role: 'Proponente / Coordenador',
                formacao: prop.formacao || '',
                bolsa: prop.bolsa || '-',
                instituicao: inst,
                lattesId: proc.lattesId || prop.lattesId || '',
                cvLink: prop.cvLink || '',
                srcIdx: -1
            });

            if (Array.isArray(proc.teamMembers)) {
                proc.teamMembers.forEach((tm, srcIdx) => {
                    if (tm && tm.name && !teamMembers.some(m => this._mesmoMembro(m, tm))) {
                        teamMembers.push({
                            name: tm.name,
                            role: tm.categoria || tm.role || 'Membro da Equipe',
                            formacao: tm.formacao || '',
                            bolsa: tm.bolsa || '-',
                            instituicao: tm.instituicao || '-',
                            lattesId: tm.lattesId || '',
                            cvLink: tm.cvLink || '',
                            srcIdx: srcIdx
                        });
                    }
                });
            }

            const excludedCvKeys = Array.isArray(proc.excludedCvKeys) ? proc.excludedCvKeys : [];
            let teamRows = '';
            teamMembers.forEach((member, idx) => {
                const memberCv = this._acharPesquisador(cvData.allTeamCvs || cvData.groupMembers || [], member.name, member.lattesId);
                const hasFullCvData = !!(memberCv && this.isFullCv(memberCv));
                
                const memberKey = member.lattesId || member.name;
                const isExcluded = excludedCvKeys.includes(memberKey) || excludedCvKeys.includes(member.name);
                const isIncluded = !isExcluded;

                const memberLattes = this._esc(this._linkLattes(member) || window.JCRReportUtils.urlCurriculo(member.cvLink)) || '#';
                // No modo "Backup Local" o clique abre a cópia salva do CV em vez do site do Lattes
                const cvLinkAttrs = `class="cv-lattes-link" data-cv-key="${this._esc(this._memberCvBlobKey(member.lattesId, member.name))}" data-proc-id="${this._esc(proc.processId || '')}"`;
                const cvBolsa = memberCv ? (memberCv.fellowshipString || memberCv.bolsa) : '';
                const displayBolsa = (cvBolsa && cvBolsa !== '-') ? cvBolsa : (member.bolsa || '-');
                const roleAndFormacao = member.formacao ? `${member.role} - ${member.formacao}` : member.role;

                const cellStyle = hasFullCvData
                    ? (isIncluded
                        ? 'background: #E8F5E9; border: 1px solid #A5D6A7; color: #1B5E20; font-weight: bold; text-align: center;'
                        : 'background: #FFF3E0; border: 1px solid #FFE082; color: #E65100; font-weight: bold; text-align: center;')
                    : 'background: #FFEBEE; border: 1px solid #EF9A9A; color: #C62828; font-weight: bold; text-align: center;';

                const statusIconHtml = hasFullCvData
                    ? (memberLattes !== '#' ? `<a href="${memberLattes}" ${cvLinkAttrs} target="_blank" style="color: ${isIncluded ? '#2E7D32' : '#E65100'}; text-decoration: none; font-size: 1.1em; font-weight: bold;" title="CV Completo no Banco de Dados (Clique para abrir)">✔ <span class="cv-link-icon">🔗</span></a>` : '✔')
                    : (memberLattes !== '#' ? `<a href="${memberLattes}" ${cvLinkAttrs} target="_blank" style="color: #C62828; text-decoration: none; font-size: 1.1em; font-weight: bold;" title="CV Pendente na DB / Sem dados completos (Clique para abrir no Lattes)">✖ <span class="cv-link-icon">🔗</span></a>` : '✖');

                const cellStatusHtml = hasFullCvData
                    ? `<label style="cursor: pointer; display: inline-flex; align-items: center; gap: 6px;" title="${isIncluded ? 'Incluído no consolidado (Desmarque para desconsiderar do relatório)' : 'Desconsiderado do consolidado (Marque para incluir no relatório)'}">
                         <input type="checkbox" class="chk-include-cv" data-member-key="${this._esc(memberKey)}" data-member-name="${this._esc(member.name)}" ${isIncluded ? 'checked' : ''} style="cursor: pointer; width: 15px; height: 15px; accent-color: #2E7D32;">
                         <span>${statusIconHtml}</span>
                       </label>`
                    : statusIconHtml;

                // Editar/remover: os dados vao nos data-* do botao porque os handlers sao
                // ligados fora deste escopo (o relatorio e remontado a cada re-render).
                const isProponente = member.srcIdx === -1;
                const memberDataAttrs = `data-src-idx="${member.srcIdx}" data-name="${this._esc(member.name)}"`
                    + ` data-role="${this._esc(member.role || '')}" data-formacao="${this._esc(member.formacao || '')}"`
                    + ` data-bolsa="${this._esc(member.bolsa || '')}" data-inst="${this._esc(member.instituicao || '')}"`
                    + ` data-lattes="${this._esc(member.lattesId || '')}"`;
                const btnAcaoStyle = 'background: none; border: none; cursor: pointer; font-size: 1.05em; padding: 2px 4px; line-height: 1;';
                const acoesHtml = `
                    <button class="btn-edit-member" ${memberDataAttrs} style="${btnAcaoStyle}" title="Editar os dados deste membro">✏️</button>
                    ${isProponente
                        ? '<span style="opacity: 0.25; font-size: 1.05em; padding: 2px 4px;" title="O proponente não pode ser removido da proposta">🗑️</span>'
                        : `<button class="btn-del-member" ${memberDataAttrs} style="${btnAcaoStyle}" title="Remover este membro da equipe">🗑️</button>`}
                `;

                // Os data-* alimentam as acoes em lote do cabecalho da coluna DB/Usar.
                // Ficam na linha, e nao nos checkboxes, porque membros sem CV completo
                // no banco nao tem checkbox e ainda assim contam para as acoes.
                const linhaDataAttrs = `data-member-key="${this._esc(memberKey)}"`
                    + ` data-member-name="${this._esc(member.name)}"`
                    + ` data-coordenador="${isProponente ? '1' : '0'}"`
                    + ` data-tem-cv="${hasFullCvData ? '1' : '0'}"`
                    + ` data-doutor="${this._ehDoutorDaEquipe(member) ? '1' : '0'}"`
                    + ` data-lattes-url="${this._esc(memberLattes)}"`;

                teamRows += `
                    <tr class="linha-membro" ${linhaDataAttrs} style="border-bottom: 1px solid #eee;">
                        <td style="padding: 8px; text-align: center;">${idx + 1}</td>
                        <td style="padding: 8px; text-align: left; font-weight: bold;">
                            ${this._esc(member.name)}
                            <br><span style="font-size: 0.8em; color: #1565C0; font-weight: normal;">${this._esc(roleAndFormacao)}</span>
                        </td>
                        <td style="padding: 8px; text-align: center; white-space: nowrap;">
                            <span style="background: #E8F5E9; color: #2E7D32; border: 1px solid #A5D6A7; padding: 3px 8px; border-radius: 4px; font-size: 0.85em; font-weight: bold; display: inline-block;">${this._esc(displayBolsa)}</span>
                        </td>
                        <td style="padding: 8px; text-align: left;">${this._esc(member.instituicao)}</td>
                        <td style="padding: 8px; ${cellStyle}">
                            ${cellStatusHtml}
                        </td>
                        <td class="no-print" style="padding: 8px; text-align: center; white-space: nowrap;">${acoesHtml}</td>
                    </tr>
                `;
            });

            // Acoes em lote no lugar do titulo da coluna DB/Usar. Herdam a cor do
            // cabecalho para nao competir com os icones de cada linha.
            const btnCabecalhoStyle = 'background: none; border: none; cursor: pointer; font-size: 1.1em; padding: 1px 3px; line-height: 1; filter: saturate(0.85);';

            const teamTableHtml = `
                <details open data-collapse-key="equipe-da-proposta" style="margin-bottom: 25px; background: white; border: 1px solid #BBDEFB; border-radius: 8px; padding: 15px;">
                    <summary style="color: #1565C0; margin-top: 0; border-bottom: 2px solid #1565C0; padding-bottom: 8px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; font-weight: bold; font-size: 1.1em; list-style: none;">
                        <span>👥 Equipe da Proposta (${teamMembers.length} participante(s), ${(cvData.groupMembers || []).length} CV(s) incluído(s) no consolidado) <span style="font-size: 0.8em; color: #666; font-weight: normal;">(Clique para colapsar / expandir)</span></span>
                        <button id="btn-add-member" class="no-print" style="background: #2E7D32; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 0.8em; font-weight: bold; display: inline-flex; align-items: center; gap: 5px;" title="Adicionar um membro que não foi extraído do PDF">
                            ➕ Adicionar Membro
                        </button>
                        <button id="btn-refresh-proc-report" style="background: #1976D2; color: white; border: none; padding: 6px 12px; border-radius: 4px; cursor: pointer; font-size: 0.8em; font-weight: bold; display: inline-flex; align-items: center; gap: 5px;" title="Atualizar dados após abrir CVs no Lattes">
                            🔄 Atualizar Relatório
                        </button>
                    </summary>
                    <table style="width: 100%; border-collapse: collapse; margin-top: 15px; font-size: 0.9em;">
                        <thead>
                            <tr style="background: #E3F2FD; color: #0D47A1;">
                                <th style="padding: 8px; width: 40px; text-align: center;">#</th>
                                <th style="padding: 8px; text-align: left;">Nome / Categoria</th>
                                <th style="padding: 8px; width: 100px; min-width: 90px; text-align: center; white-space: nowrap;">Bolsa</th>
                                <th style="padding: 8px; text-align: left;">Instituição</th>
                                <th style="padding: 8px; width: 120px; text-align: center;" title="DB / Usar: marque para incluir o CV no relatório consolidado ou desmarque para desconsiderar">
                                    <div class="no-print" style="display: flex; gap: 2px; justify-content: center; align-items: center;">
                                        <button id="btn-sel-equipe-cv" style="${btnCabecalhoStyle}" title="Incluir toda a equipe no relatório consolidado">👥</button>
                                        <button id="btn-sel-coord-cv" style="${btnCabecalhoStyle}" title="Incluir apenas o coordenador no relatório consolidado">👤</button>
                                        <button id="btn-abrir-cvs-pendentes" style="${btnCabecalhoStyle}" title="Abrir em janelas separadas os CVs dos doutores que ainda não estão no banco, para atualizá-los no Lattes (alunos e técnicos ficam de fora)">🌐</button>
                                    </div>
                                    <span class="somente-impressao" style="display: none;">DB / Usar</span>
                                </th>
                                <th class="no-print" style="padding: 8px; width: 80px; text-align: center;" title="Editar ou remover um membro extraído de forma incorreta do PDF">Ações</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${teamRows}
                        </tbody>
                    </table>
                </details>

                <div id="member-editor-backdrop" class="no-print" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.45); z-index: 9999; align-items: center; justify-content: center;">
                    <div style="background: #fff; border-radius: 8px; padding: 22px; width: min(520px, 92vw); max-height: 90vh; overflow: auto; box-shadow: 0 8px 30px rgba(0,0,0,0.35);">
                        <h3 id="member-editor-title" style="margin: 0 0 4px 0; color: #1565C0;">Editar membro</h3>
                        <p id="member-editor-hint" style="margin: 0 0 16px 0; font-size: 0.8em; color: #666;">Campos como aparecem na tabela de equipe do PDF da proposta.</p>
                        <div style="display: flex; flex-direction: column; gap: 12px;">
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">Nome<input id="member-editor-name" type="text" placeholder="Nome completo do membro" style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">Categoria<input id="member-editor-role" type="text" placeholder="Pesquisador, Colaborador, Aluno..." list="member-editor-categorias" style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">Formação / Titulação<input id="member-editor-formacao" type="text" placeholder="Doutorado, Mestrado..." style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">Bolsa<input id="member-editor-bolsa" type="text" placeholder="PQ 1D, sem bolsa..." style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">Instituição / Departamento<input id="member-editor-inst" type="text" placeholder="Instituição do membro" style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                            <label style="display: block; font-size: 0.85em; font-weight: bold; color: #37474F;">ID Lattes<input id="member-editor-lattes" type="text" placeholder="16 dígitos (opcional)" style="width: 100%; box-sizing: border-box; margin-top: 4px; padding: 7px 9px; border: 1px solid #B0BEC5; border-radius: 4px; font-size: 1em; font-weight: normal;"></label>
                        </div>
                        <p id="member-editor-error" style="display: none; margin: 12px 0 0 0; color: #C62828; font-size: 0.85em; font-weight: bold;"></p>
                        <div style="display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px;">
                            <button id="member-editor-cancel" style="padding: 8px 16px; border: 1px solid #B0BEC5; background: #fff; border-radius: 4px; cursor: pointer; font-weight: bold;">Cancelar</button>
                            <button id="member-editor-save" style="padding: 8px 16px; border: none; background: #2E7D32; color: #fff; border-radius: 4px; cursor: pointer; font-weight: bold;">💾 Salvar</button>
                        </div>
                    </div>
                </div>

                <datalist id="member-editor-categorias">
                    <option value="Pesquisador"></option>
                    <option value="Pesquisador Estrangeiro"></option>
                    <option value="Colaborador"></option>
                    <option value="Técnico"></option>
                    <option value="Aluno"></option>
                </datalist>
            `;

            const foundCount = (cvData.groupMembers || []).length;
            const totalCount = teamMembers.length;
            hasGroupCvs = foundCount > 0 || cvData._fonte === 'producoes';

            // ---- Quadro Geral: totais por categoria ----
            // Usa o quadro do proprio PDF da proposta (contagem oficial do CNPq). Se ele
            // nao tiver sido capturado, calcula a partir das categorias dos membros extraidos.
            let quadroLinhas = Array.isArray(proc.quadroGeral) ? proc.quadroGeral.filter(q => q && q.categoria) : [];
            const quadro = this._quadroDaEquipe(quadroLinhas, teamMembers, proponenteName);
            const quadroOrigem = quadro.origem;
            const totalEquipe = quadro.totalEquipe;
            quadroLinhas = quadro.colunas;

            let quadroGeralHtml = '';
            if (quadroLinhas.length > 0) {
                const totalParticipantes = quadro.total;
                const colunas = quadroLinhas.map(q => `
                    <th style="padding: 8px 12px; text-align: center; border-left: 1px solid #BBDEFB; font-weight: bold; white-space: nowrap;">${this._esc(q.categoria)}</th>`).join('');
                const valores = quadroLinhas.map(q => `
                    <td style="padding: 10px 12px; text-align: center; border-left: 1px solid #E3F2FD; font-size: 1.25em; font-weight: bold; color: #0D47A1;">${this._esc(String(q.quantidade))}</td>`).join('');

                // A distribuicao por instituicao vem calculada de _quadroDaEquipe.
                const corpoInst = quadro.instituicoes.map((inst, pos) => {
                    const nome = inst.nome, reg = inst, ehExecutora = inst.ehExecutora;
                    // a primeira linha carrega o separador que a destaca dos totais
                    const separador = pos === 0 ? ' border-top: 3px double #90CAF9;' : '';
                    const celulas = reg.cols.map(n => `
                        <td style="padding: 6px 12px; text-align: center; border-left: 1px solid #E3F2FD; color: ${n ? '#0D47A1' : '#CFD8DC'};${separador}">${n || '–'}</td>`).join('');
                    return `
                        <tr style="border-bottom: 1px solid #f0f0f0;${ehExecutora ? ' background: #F1F8E9;' : ''}">
                            <td style="padding: 6px 12px; text-align: left; font-size: 0.95em;${separador}" title="${this._esc(nome)}">
                                ${ehExecutora ? '<span style="background: #C8E6C9; color: #1B5E20; border: 1px solid #A5D6A7; font-weight: bold; padding: 0 6px; border-radius: 10px; font-size: 0.75em; margin-right: 6px;" title="Instituição do coordenador — sede da proposta">🏛️ sede</span>' : ''}${this._esc(nome)}
                            </td>
                            ${celulas}
                            <td style="padding: 6px 12px; text-align: center; border-left: 2px solid #90CAF9; font-weight: bold; color: #1B5E20;${separador}">${reg.total}</td>
                        </tr>`;
                }).join('');

                quadroGeralHtml = `
                <details open data-collapse-key="quadro-geral-da-equipe" style="margin-bottom: 25px; background: white; border: 1px solid #BBDEFB; border-radius: 8px; padding: 15px;">
                    <summary style="color: #1565C0; font-weight: bold; font-size: 1.05em; cursor: pointer; list-style: none; user-select: none;">
                        👥 Quadro Geral da Equipe
                        <span style="font-size: 0.8em; color: #666; font-weight: normal;">(${this._esc(quadroOrigem)})</span>
                        ${(totalEquipe > 0 && totalParticipantes !== totalEquipe) ? `
                        <div style="margin-top: 6px; font-size: 0.8em; font-weight: normal; color: #E65100;" title="A extração do PDF pode ter perdido ou duplicado membros da equipe">
                            ⚠️ A soma (${totalParticipantes}) não confere com os ${totalEquipe} participantes listados na tabela de equipe.
                        </div>` : ''}
                    </summary>
                    <table style="width: 100%; border-collapse: collapse; font-size: 0.9em; margin-top: 10px;">
                        <thead>
                            <tr style="background: #E3F2FD; color: #0D47A1;">
                                <th style="padding: 8px 12px; text-align: left; white-space: nowrap;">Instituição</th>
                                ${colunas}
                                <th style="padding: 8px 12px; text-align: center; border-left: 2px solid #90CAF9; white-space: nowrap;">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            <tr style="background: #FAFCFF;">
                                <td style="padding: 10px 12px; text-align: left; color: #0D47A1; font-weight: bold;">Nº de participantes</td>
                                ${valores}
                                <td style="padding: 10px 12px; text-align: center; border-left: 2px solid #90CAF9; font-size: 1.25em; font-weight: bold; color: #1B5E20; background: #E8F5E9;">${totalParticipantes}</td>
                            </tr>
                            ${corpoInst}
                        </tbody>
                    </table>
                </details>`;
            }

            // ---- Cabecalho do relatorio consolidado + escolha da fonte ----
            const fonteProducoes = cvData._fonte === 'producoes';
            const temProducoes = cvData._temProducoes === true;
            const anosFonte = cvData._fonteAnos || {};
            const seletorFonte = temProducoes ? `
                <div class="no-print" style="display: flex; align-items: center; gap: 8px; background: #ffffff; border: 1px solid #90CAF9; padding: 5px 12px; border-radius: 20px; font-size: 0.85em; white-space: nowrap;">
                    <span style="font-weight: bold; color: #0D47A1;">Fonte:</span>
                    <label style="cursor: pointer; display: flex; align-items: center; gap: 4px; font-weight: bold; color: ${cvData._temCvs ? '#1565C0' : '#9e9e9e'};" title="${cvData._temCvs ? 'Usar os currículos Lattes da equipe salvos no banco' : 'Nenhum CV da equipe está salvo no banco'}">
                        <input type="radio" name="fonte-relatorio" value="cvs" ${fonteProducoes ? '' : 'checked'} ${cvData._temCvs ? '' : 'disabled'} style="cursor: pointer; accent-color: #1565C0;"> 👥 CVs da equipe
                    </label>
                    <label style="cursor: pointer; display: flex; align-items: center; gap: 4px; font-weight: bold; color: #00838F;" title="Usar a página &quot;Produções e Orientações&quot; do proponente (últimos 10 anos)">
                        <input type="radio" name="fonte-relatorio" value="producoes" ${fonteProducoes ? 'checked' : ''} style="cursor: pointer; accent-color: #00838F;"> 📚 Produções
                    </label>
                </div>` : '';

            let integratedReportTitleHtml;
            if (fonteProducoes) {
                const faixaAnos = (anosFonte.min && anosFonte.max) ? `${anosFonte.min}–${anosFonte.max}` : '';
                integratedReportTitleHtml = `
                <div style="background: #E0F7FA; border: 1px solid #80DEEA; border-radius: 8px; padding: 15px 20px; margin: 25px 0 20px 0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div>
                        <h2 style="margin: 0; color: #006064; font-size: 1.3em; display: flex; align-items: center; gap: 8px;">
                            <span>📚 Relatório de Produção do Proponente</span>
                        </h2>
                        <div style="margin-top: 5px; color: #00838F; font-size: 0.95em;">
                            Gerado a partir da página <strong>Produções e Orientações</strong> de
                            <strong>${this._esc(cvData._fonteNome || proponenteName)}</strong>${faixaAnos ? ` — produção de <strong>${faixaAnos}</strong>` : ''}.
                            ${cvData._temCvs ? '' : 'Nenhum integrante tem currículo no banco; para o consolidado da equipe, abra os CVs pelos links 🔗 da tabela acima.'}
                        </div>
                        <div style="margin-top: 4px; color: #00838F; font-size: 0.82em; opacity: 0.9;">
                            Esta fonte não traz citações por artigo, Scopus, orientações em andamento nem trabalhos em eventos.${cvData._fonteDuplicatas > 0 ? ` <span style="color: #c62828; font-weight: 700;">${cvData._fonteDuplicatas} linha(s) repetida(s) da página (mesmo artigo com o nome do periódico por extenso e abreviado) foram unificadas.</span>` : ''}
                        </div>
                    </div>
                    ${seletorFonte}
                </div>`;
            } else if (foundCount > 0) {
                integratedReportTitleHtml = `
                <div style="background: #E3F2FD; border: 1px solid #90CAF9; border-radius: 8px; padding: 15px 20px; margin: 25px 0 20px 0; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div>
                        <h2 style="margin: 0; color: #0D47A1; font-size: 1.3em; display: flex; align-items: center; gap: 8px;">
                            <span>📊 Relatório Integrado de Produção Científica da Equipe</span>
                        </h2>
                        <div style="margin-top: 5px; color: #1565C0; font-size: 0.95em;">
                            Estatísticas agregadas considerando <strong>${foundCount} de ${totalCount} membro(s)</strong> da equipe com Currículo Lattes cadastrado no Banco de Dados.
                        </div>
                    </div>
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        ${seletorFonte}
                        <span style="background: #1565C0; color: white; padding: 6px 14px; border-radius: 20px; font-weight: bold; font-size: 0.9em;">
                            ${foundCount} CV(s) na DB
                        </span>
                    </div>
                </div>`;
            } else {
                integratedReportTitleHtml = `
                <div style="background: #FFF3E0; border: 1px solid #FFE0B2; border-radius: 8px; padding: 18px 22px; margin: 25px 0 20px 0; display: flex; align-items: center; gap: 15px; flex-wrap: wrap;">
                    <div style="font-size: 2.2em; line-height: 1;">⚠️</div>
                    <div style="flex: 1 1 320px; min-width: 0;">
                        <h3 style="margin: 0; color: #E65100; font-size: 1.15em;">Nenhum Currículo Lattes Cadastrado no Banco de Dados</h3>
                        <div style="margin-top: 5px; color: #D84315; font-size: 0.95em;">
                            Nenhum dos <strong>${totalCount} integrante(s)</strong> da proposta possui currículo no Banco de Dados. Clique nos links 🔗 da tabela acima para abrir os CVs e salvar seus dados na DB.
                        </div>
                    </div>
                    ${seletorFonte}
                </div>`;
            }

            // Anotacoes vazias ficam SEMPRE recolhidas: sem data-collapse-key a memoria
            // de colapso nao se aplica nem grava nada, entao um "expandido" guardado de
            // quando havia texto nao volta a abrir um campo que nao tem o que mostrar.
            // Com texto, o bloco entra aberto e segue a memoria como os demais.
            const temAnotacoes = !!(proc.reviewerNotes || '').trim();
            const reviewerNotesHtml = `
                <details ${temAnotacoes ? 'open data-collapse-key="anotacoes-do-parecerista"' : ''} style="margin-bottom: 25px; background: #FFFDE7; border: 1px solid #FFE082; border-radius: 8px; padding: 15px; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <summary style="color: #F57F17; margin-top: 0; padding-bottom: 4px; cursor: pointer; display: flex; justify-content: space-between; align-items: center; font-weight: bold; font-size: 1.1em; list-style: none; user-select: none;">
                        <span>📝 Anotações do Revisor <span style="font-size: 0.8em; color: #795548; font-weight: normal;">(Campo de texto livre)</span></span>
                        <span id="reviewer-notes-status" style="font-size: 0.8em; color: #2E7D32; font-weight: bold; display: none; background: #E8F5E9; padding: 2px 8px; border-radius: 10px; border: 1px solid #A5D6A7;">✓ Salvo</span>
                    </summary>
                    <div style="margin-top: 12px;">
                        <textarea id="reviewer-notes-textarea" placeholder="Digite aqui suas anotações livres, parecer prévio, notas técnicas ou observações sobre este projeto..." style="width: 100%; height: 120px; padding: 10px; border: 1px solid #FFCA28; border-radius: 6px; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size: 14px; outline: none; resize: vertical; box-sizing: border-box; background: #ffffff; color: #333; line-height: 1.4;"></textarea>
                    </div>
                </details>
            `;

            // Titulo (em portugues) e Resumo do projeto, lidos do PDF da proposta.
            // O titulo e o cabecalho clicavel e o resumo abre embaixo dele. Ao contrario
            // dos outros blocos colapsaveis, este NAO leva data-collapse-key: o resumo e
            // longo e deve comecar sempre recolhido, entao o estado nao fica guardado.
            //
            // Propostas importadas antes desta versao nao tem os campos: o caminho e
            // reprocessar a proposta, que le o PDF on-line. O bloco aparece mesmo vazio,
            // com o aviso, para o revisor saber por que esta assim em vez de achar que a
            // proposta nao tem titulo.
            const tituloProjetoTxt = String(proc.tituloProjeto || '').trim();
            const resumoProjetoTxt = String(proc.resumoProjeto || '').trim();
            const avisoReprocessar = (!tituloProjetoTxt || !resumoProjetoTxt)
                ? `<div style="margin: 0 18px 14px 18px; padding: 8px 12px; background: #FFF8E1; border: 1px solid #FFE082; border-radius: 6px; color: #6D4C41; font-size: 0.85em;">⚠️ Para ${!tituloProjetoTxt && !resumoProjetoTxt ? 'título e resumo' : (!tituloProjetoTxt ? 'o título' : 'o resumo')}, reprocesse o PDF da proposta e atualize o relatório.</div>`
                : '';
            const cabecalhoProjeto = `<div style="padding: 14px 18px ${avisoReprocessar && !resumoProjetoTxt ? '10px' : '14px'} 18px; font-weight: bold; color: #0D47A1; font-size: 1.05em; line-height: 1.45;">📄 ${this._esc(tituloProjetoTxt || 'Resumo do projeto')}</div>`;
            const molduraProjeto = 'background: #E3F2FD; border: 1px solid #90CAF9; border-radius: 8px; margin-bottom: 20px;';
            const tituloProjetoHtml = resumoProjetoTxt
                ? `<details style="${molduraProjeto}">
                    <summary style="cursor: pointer; padding: 14px 18px; list-style: none; font-weight: bold; color: #0D47A1; font-size: 1.05em; line-height: 1.45;" title="Clique para ver o resumo do projeto">📄 ${this._esc(tituloProjetoTxt || 'Resumo do projeto')}</summary>
                    ${avisoReprocessar}
                    <div style="margin: 0 18px 16px 18px; padding: 14px 16px; background: #ffffff; border: 1px solid #BBDEFB; border-radius: 6px; color: #333; font-size: 0.95em; line-height: 1.55; text-align: justify;">${this._esc(resumoProjetoTxt)}</div>
                </details>`
                : `<div style="${molduraProjeto}">${cabecalhoProjeto}${avisoReprocessar}</div>`;

            projectHeaderHtml = `
                <div style="background: #1565C0; color: white; padding: 20px; border-radius: 8px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: nowrap; gap: 20px;">
                    <div style="flex: 1 1 auto; min-width: 0; overflow-wrap: break-word;">
                        <h1 style="margin: 0; font-size: 1.6em;">📁 Relatório da Proposta: ${this._esc(proc.processId || 'Proposta')}</h1>
                        <div style="margin-top: 8px; font-size: 1em; opacity: 0.95;">
                            <strong>Proponente:</strong> ${this._esc(proponenteName)} ${prop.bolsa && prop.bolsa !== '-' ? `<span style="background: #E8F5E9; color: #1B5E20; padding: 2px 6px; border-radius: 4px; font-size: 0.85em; font-weight: bold; margin-left: 4px;">🎖️ Bolsa: ${this._esc(prop.bolsa)}</span>` : ''} &nbsp;|&nbsp; <strong>Instituição:</strong> ${this._esc(inst)}
                        </div>
                        ${proc.instituicaoExecutora ? `<div style="margin-top: 4px; font-size: 0.9em; opacity: 0.95;">🏛️ <strong>Instituição Executora/Sede:</strong> ${this._esc(proc.instituicaoExecutora)}</div>` : ''}
                        ${(proc.edital || (proc.faixa && proc.faixa !== '-')) ? `<div style="margin-top: 4px; font-size: 0.85em; opacity: 0.85;">${proc.edital ? `📜 <strong>Edital:</strong> ${this._esc(proc.edital)}` : ''}${(proc.edital && proc.faixa && proc.faixa !== '-') ? ' &nbsp;|&nbsp; ' : ''}${(proc.faixa && proc.faixa !== '-') ? `🎯 <strong>Faixa:</strong> ${this._esc(proc.faixa)}` : ''}</div>` : ''}
                        ${parecerTecnicoHTML}
                    </div>
                    <div id="proc-header-actions" class="no-print" style="flex: 0 0 320px; width: 320px; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; justify-content: flex-end;">
                        ${procNavHTML}
                        ${hasGroupCvs ? `<button id="btn-report-opcoes" class="no-print" style="padding: 8px 12px; background: #ffffff; color: #1565C0; border: 1px solid #90CAF9; border-radius: 4px; cursor: pointer; font-weight: bold; " title="Opções: limiares de JCR, período customizado, rank do autor, cores e filtros (valem também no CV Lattes)">⚙️</button>` : ''}
                        <button id="btn-print-report" style="padding: 8px 15px; background: #7f8c8d; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">🖨️ Imprimir</button>
                        <button id="btn-back-proc-db" style="padding: 8px 15px; background: #ffffff; color: #1565C0; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">⬅️ Voltar às Propostas</button>
                        ${prioridadeHTML}
                    </div>
                </div>
                ${tituloProjetoHtml}
                ${filesHtml}
                ${pareceresAdHocHtml}
                ${reviewerNotesHtml}
                ${teamTableHtml}
                ${quadroGeralHtml}
                ${integratedReportTitleHtml}
            `;

            // Pareceres Ad-Hoc - accessed via top documents card buttons (${filesHtml})
            reviewsHtml = '';
        }

        const currentYear = new Date().getFullYear();
        // Limiares, periodo customizado, rank, cores e filtros sao as opcoes globais da
        // extensao (as mesmas do CV Lattes), e nao mais os limiares gravados em cada CV.
        const opcoesG = window.JCRReportUtils.opcoesEfetivas(this.opcoesGlobais);
        window.JCRReportUtils.aplicarCores(opcoesG.cores);
        if (!this.reportState) {
            this.reportState = {
                highJcr: opcoesG.highJcr,
                lowJcr: opcoesG.lowJcr,
                customYears: opcoesG.customYears,
                targetAuthorRank: opcoesG.targetAuthorRank,
                pubListYears: 5,
                pubListOrdem: 'ano',
                pubListNumerar: false,
                pubListReiniciar: false,
                supListYears: 5,
                supListOrdem: 'ano',
                supListNumerar: false,
                supListReiniciar: false,
                journalYears: 5,
                minJournalPapers: 1,
                showHighJcr: opcoesG.filtros.jcr.high,
                showMidJcr: opcoesG.filtros.jcr.mid,
                showLowJcr: opcoesG.filtros.jcr.low,
                showNoJcr: opcoesG.filtros.jcr.none,
                showAuthorFirst: opcoesG.filtros.author.first,
                showAuthorLast: opcoesG.filtros.author.last,
                showAuthorOthers: opcoesG.filtros.author.others,
                showAuthorGc: opcoesG.filtros.author.gc,
                showPubListJcr: true,
                showPubListDoi: true,
                showPubListCitations: true
            };
        }
        
        newTab.reportState = this.reportState;
        const state = newTab.reportState;

        // Os indicadores que dependem da lista inteira de autores valem neste
        // relatorio? Num consolidado basta um membro lido no Lattes novo para o total
        // perder o sentido. Fica fora do bloco de cima de proposito: nao e preferencia
        // do usuario, e propriedade do CV aberto, e o reportState e reaproveitado de um
        // relatorio para o outro.
        state.autoriaConfiavel = (Array.isArray(cvData.groupMembers) && cvData.groupMembers.length > 0)
            ? window.JCRReportUtils.autoriaConfiavelNoGrupo(cvData.groupMembers)
            : window.JCRReportUtils.autoriaConfiavel(cvData);

        // A pagina de producoes cobre uma janela curta (uns 10 anos). Os campos de
        // periodo das listas vem com 5 anos, o que esconderia metade dos dados: para
        // esta fonte eles passam a cobrir toda a extensao disponivel. Uma vez que o
        // usuario mexa no campo, a escolha dele e mantida.
        if (cvData._fonte === 'producoes' && !this._periodoProducoesAjustado) {
            const anos = cvData._fonteAnos || {};
            if (anos.min && anos.max && anos.max >= anos.min) {
                const extensao = anos.max - anos.min + 1;
                if (state.pubListYears === 5) state.pubListYears = extensao;
                if (state.supListYears === 5) state.supListYears = extensao;
                if (state.journalYears === 5) state.journalYears = extensao;
            }
            this._periodoProducoesAjustado = true;
        }
        const targetRank = window.JCRReportUtils.rankAlvoEfetivo(state.targetAuthorRank);
        const startYearRecent = currentYear - 5;
        const startYearLast10 = currentYear - 10;
        const startYearCustom = currentYear - state.customYears;

        const filteredPublications = this._filtrarPublicacoes(publications, state);

        // Recalculate stats for the report
        const stats = window.JCRReportUtils.calculateReportStats(
            filteredPublications, rawPatents, rawEvents, supervisions, declaredCitations,
            currentYear, state.customYears, startYearRecent, startYearLast10, startYearCustom, state.highJcr, state.lowJcr, targetRank
        );

        const COLORS = window.JCRReportUtils.COLORS;
        
        const minYear = stats.minYear;
        const maxYear = stats.maxYear;

        let navButtonsHTML = '';
        const ehRelatorioDeProposta = !!(parentGroupData && (parentGroupData.processId || parentGroupData.isProcesso));
        if (sortedDb && sortedDb.length > 1 && !cvData.name.startsWith('Grupo:') && !ehRelatorioDeProposta) {
            // o proprio objeto; senao o mesmo registro (nunca so o nome: homonimos)
            let currentIndex = sortedDb.indexOf(cvData);
            if (currentIndex === -1) currentIndex = sortedDb.findIndex(cv => this._mesmoRegistro(cv, cvData.name, cvData.lattesId, cvData.processId));
            if (currentIndex !== -1) {
                const prevIndex = currentIndex > 0 ? currentIndex - 1 : sortedDb.length - 1;
                const nextIndex = currentIndex < sortedDb.length - 1 ? currentIndex + 1 : 0;
                const prevCv = sortedDb[prevIndex];
                const nextCv = sortedDb[nextIndex];
                
                navButtonsHTML = `
                    <button id="btn-prev-cv" data-idx="${prevIndex}" style="padding: 8px 15px; background: #95a5a6; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; margin-right: 10px;" title="CV Anterior: ${this._esc(prevCv.name)}">⬅️ Anterior</button>
                    <button id="btn-next-cv" data-idx="${nextIndex}" style="padding: 8px 15px; background: #95a5a6; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; margin-right: 10px;" title="Próximo CV: ${this._esc(nextCv.name)}">Próximo ➡️</button>
                `;
            }
        }

        // Linha-resumo dos filtros, impressa no lugar do bloco interativo
        const jcrHidden = [];
        if (!state.showHighJcr) jcrHidden.push('Alto');
        if (!state.showMidJcr) jcrHidden.push('Médio');
        if (!state.showLowJcr) jcrHidden.push('Baixo');
        if (!state.showNoJcr) jcrHidden.push('Sem JCR');
        const authHidden = [];
        if (!state.showAuthorFirst) authHidden.push(`${targetRank}º Autor`);
        if (!state.showAuthorLast) authHidden.push('Último Autor');
        if (!state.showAuthorOthers) authHidden.push('Outros');
        if (!state.showAuthorGc) authHidden.push('GC (et al)');
        const printFiltersSummary =
            `Limiares: Alto ≥ ${state.highJcr} · Médio ≥ ${state.lowJcr}` +
            ` | JCR: ${jcrHidden.length === 0 ? 'todas as faixas' : 'oculto — ' + jcrHidden.join(', ')}` +
            ` | Autoria: ${authHidden.length === 0 ? 'todos' : 'oculto — ' + authHidden.join(', ')}`;

        // Linhas do cabecalho, embaixo do nome: a bolsa vigente; os identificadores
        // (ID Lattes · ORCID); a data da sincronizacao. Bolsa e identificadores so no
        // relatorio de um pesquisador, e cada um so quando existe. A bolsa sai por
        // extenso quando o curriculo a deu assim; senao, "Bolsa: <sigla>".
        const linhasDoCabecalho = [];
        if (!cvData.name.startsWith('Grupo:')) {
            const sigla = String(cvData.fellowshipString || '').trim();
            const temBolsa = !!sigla && sigla !== '-';
            const porExtenso = temBolsa ? String(cvData.fellowshipText || '').trim() : '';
            if (temBolsa) linhasDoCabecalho.push(`<span title="${this._esc(sigla)}">${this._esc(porExtenso || 'Bolsa: ' + sigla)}</span>`);
            const elo = 'target="_blank" rel="noopener" style="color: #1565C0; text-decoration: none;"';
            const ids = [];
            if (cvData.lattesId) ids.push(`ID Lattes: <a href="${this._esc(this._linkLattes(cvData) || '#')}" ${elo}>${this._esc(cvData.lattesId)}</a>`);
            const orcid = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(String(cvData.orcid || '')) ? cvData.orcid : '';
            if (orcid) ids.push(`ORCID: <a href="https://orcid.org/${orcid}" ${elo}>${orcid}</a>`);
            if (ids.length) linhasDoCabecalho.push(ids.join(' &nbsp;&middot;&nbsp; '));
        }
        linhasDoCabecalho.push(`Sincronizado em: ${new Date(cvData.dateAdded).toLocaleDateString()}`);

        const headerHTML = `
            <div style="background: ${COLORS.backgroundSubHeader}; padding: 15px; border-bottom: 1px solid ${COLORS.border}; margin-bottom: 15px; border-radius: 8px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <div>
                        <h2 style="margin: 0; color: ${COLORS.footerText};">Relatório: ${this._esc(cvData.name)}${cvData._periodoNoGrupo ? ` <span style="font-size: 0.6em; font-weight: normal; color: #666;" title="Aberto a partir do relatório do grupo: só a produção do período de participação">(no grupo: ${this._esc(this._textoPeriodoNoGrupo(cvData._periodoNoGrupo))})</span>` : ''}</h2>
                        <div style="margin-top: 4px; color: #666; font-size: 0.85em; line-height: 1.5;">
                            ${linhasDoCabecalho.map(l => `<div>${l}</div>`).join('')}
                        </div>
                    </div>
                    <div>
                        ${navButtonsHTML}
                        <button id="btn-report-opcoes" class="no-print" style="padding: 8px 12px; background: #ffffff; color: #1565C0; border: 1px solid #90CAF9; border-radius: 4px; cursor: pointer; font-weight: bold; margin-right: 10px;" title="Opções: limiares de JCR, período customizado, rank do autor, cores e filtros (valem também no CV Lattes)">⚙️</button>
                        <button id="btn-print-report" style="padding: 8px 15px; background: #7f8c8d; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold; margin-right: 10px;" title="Imprime as seções abertas, com tabelas e listas em toda a extensão">🖨️ Imprimir</button>
                        <button id="btn-back-db" style="padding: 8px 15px; background: #3498db; color: white; border: none; border-radius: 4px; cursor: pointer; font-weight: bold;">⬅️ Voltar</button>
                    </div>
                </div>
            </div>
        `;

        const reportFiltersHTML = `
            <div id="print-filters-summary" style="display: none; color: #555; font-size: 0.85em; margin: 8px 0; padding: 6px 10px; border: 1px solid #ddd; border-radius: 4px;">${printFiltersSummary}</div>

            ${window.JCRReportUtils.dialogoOpcoesHTML({ ids: this.IDS_OPCOES_RELATORIO, comPeriodo: false, autoriaConfiavel: state.autoriaConfiavel, o: {
                highJcr: state.highJcr, lowJcr: state.lowJcr, customYears: state.customYears, targetAuthorRank: targetRank,
                cores: opcoesG.cores, lembrarFiltros: opcoesG.lembrarFiltros,
                filtros: {
                    jcr: { high: state.showHighJcr, mid: state.showMidJcr, low: state.showLowJcr, none: state.showNoJcr },
                    author: { first: state.showAuthorFirst, last: state.showAuthorLast, others: state.showAuthorOthers, gc: state.showAuthorGc },
                    period: 'all'
                }
            } })}
        `;

        const getSoftColor = window.JCRReportUtils.getSoftColor.bind(window.JCRReportUtils);
        const bgTotal = '#f8f9fa';
        const bgHigh = getSoftColor(COLORS.highJcr, 0.85);
        const bgMid = getSoftColor(COLORS.midJcr, 0.85);
        const bgLow = getSoftColor(COLORS.lowJcr, 0.85);
        const bgNone = getSoftColor(COLORS.noJcr, 0.85);

        const tableHTML = `
            <table style="width: 100%; border-collapse: collapse; text-align: center; font-family: inherit; font-size: 0.9em; margin-bottom: 20px; border: 1px solid ${COLORS.border};">
                <thead>
                    <tr style="background-color: ${COLORS.backgroundHeader}; border-bottom: 2px solid ${COLORS.border};">
                        <th rowspan="2" style="padding: 8px; text-align: left;">Produção Bibliográfica</th>
                        <th rowspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgTotal};">Total</th>
                        <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center;">Impacto (Σ)</th>
                        <th colspan="3" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgTotal};">Autoria</th>
                        <th rowspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center;"${window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS && state.autoriaConfiavel ? '' : ` title="${window.JCRReportUtils._esc(window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS ? window.JCRReportUtils.TEXTO_GC_DESABILITADA : window.JCRReportUtils.TEXTO_DESABILITADO)}"`}>GC${window.JCRReportUtils.avisoSeNao(window.JCRReportUtils.GRANDES_COLABORACOES_ATIVAS && state.autoriaConfiavel)}</th>
                        <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgHigh};">Alto (≥${state.highJcr})</th>
                        <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgMid};">Médio</th>
                        <th colspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgLow};">Baixo (<${state.lowJcr})</th>
                        <th rowspan="2" style="padding: 8px; border-left: 1px solid #ccc; text-align: center; background-color: ${bgNone};">Sem JCR</th>
                    </tr>
                    <tr style="background-color: ${COLORS.backgroundSubHeader}; border-bottom: 1px solid ${COLORS.border}; font-size: 0.85em;">
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center;">Soma</th>
                        <th style="padding: 4px; text-align: center;">Média</th>
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};">${targetRank}o</th>
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};"${window.JCRReportUtils.ULTIMO_AUTOR_ATIVO && state.autoriaConfiavel ? '' : ` title="${window.JCRReportUtils._esc(window.JCRReportUtils.ULTIMO_AUTOR_ATIVO ? window.JCRReportUtils.TEXTO_SO_NO_ANTIGO : window.JCRReportUtils.TEXTO_DESABILITADO)}"`}>Últ.${window.JCRReportUtils.avisoSeNao(window.JCRReportUtils.ULTIMO_AUTOR_ATIVO && state.autoriaConfiavel)}</th>
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgTotal};"${window.JCRReportUtils.MEDIA_DE_AUTORES_ATIVA && state.autoriaConfiavel ? '' : ` title="${window.JCRReportUtils._esc(window.JCRReportUtils.MEDIA_DE_AUTORES_ATIVA ? window.JCRReportUtils.TEXTO_SO_NO_ANTIGO : window.JCRReportUtils.TEXTO_DESABILITADO)}"`}>N Aut${window.JCRReportUtils.avisoSeNao(window.JCRReportUtils.MEDIA_DE_AUTORES_ATIVA && state.autoriaConfiavel)}</th>
                        
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgHigh};">Qtd</th>
                        <th style="padding: 4px; text-align: center; background-color: ${bgHigh};">Média</th>
                        
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgMid};">Qtd</th>
                        <th style="padding: 4px; text-align: center; background-color: ${bgMid};">Média</th>
                        
                        <th style="padding: 4px; border-left: 1px solid #eee; text-align: center; background-color: ${bgLow};">Qtd</th>
                        <th style="padding: 4px; text-align: center; background-color: ${bgLow};">Média</th>
                    </tr>
                </thead>
                <tbody>
                    ${window.JCRReportUtils.corpoTabelaPublicacoes(stats,
                      { min: minYear, max: maxYear, last10: startYearLast10, recent: startYearRecent },
                      `${state.customYears} ${state.customYears == 1 ? 'ano' : 'anos'} (${startYearCustom} - ${maxYear})`,
                      state.autoriaConfiavel)}
                </tbody>
            </table>
        `;

        const isGroup = cvData.name.startsWith('Grupo:');
        const citationTableHTML = window.JCRReportUtils.generateCitationTableHTML(stats);
        const ridTableHTML = (cvData.ridStats && cvData.researcherIdLink && !isGroup) ? 
            window.JCRReportUtils.generateRidTableHTML(cvData.ridStats, cvData.researcherIdLink, this.isUnlocked, cvData.ridUpdatedAt) : '';
        const scholarTableHTML = (cvData.scholarStats && cvData.scholarStats.hIndex != null && cvData.googleScholarLink && !isGroup)
            ? window.JCRReportUtils.generateScholarTableHTML(cvData.scholarStats, cvData.googleScholarLink, cvData.scholarUpdatedAt) : '';
        const scopusTableHTML = (cvData.scopusStats && cvData.scopusStats.hIndex != null && cvData.scopusAuthorId && !isGroup)
            ? window.JCRReportUtils.generateScopusTableHTML(cvData.scopusStats, cvData.scopusAuthorId, cvData.scopusUpdatedAt) : '';
        const supervisionTableHTML = window.JCRReportUtils.generateSupervisionTableHTML(stats, state.customYears);
        const patentTableHTML = window.JCRReportUtils.generatePatentTableHTML(stats, state.customYears);
        const eventTableHTML = window.JCRReportUtils.generateEventTableHTML(stats, state.customYears);

        const histogramHTML = window.JCRReportUtils.generateHistogramHTML(filteredPublications, state.highJcr, state.lowJcr);
        const papersPerYearHTML = window.JCRReportUtils.generatePapersPerYearGraphHTML(filteredPublications, state.highJcr, state.lowJcr);
        const authorRankHistogramHTML = window.JCRReportUtils.generateAuthorRankHistogramHTML(filteredPublications, state.highJcr, state.lowJcr, state.showAuthorLast && state.autoriaConfiavel, state.showAuthorGc, state.autoriaConfiavel);
        const supervisionsPerYearHTML = window.JCRReportUtils.generateSupervisionsPerYearGraphHTML(supervisions);

        // ---- Membros do Grupo ----
        // Aqui vai so o esqueleto: o corpo e montado pelo listener (_tabelaMembrosHTML),
        // como a Matriz de Coautoria, para o filtro de anos refazer a conta sem remontar
        // o relatorio inteiro.
        let membersTableHTML = '';
        if (cvData.groupMembers && cvData.groupMembers.length > 0) {
            membersTableHTML = `
                <div class="collapsible-section" id="sec-members">
                    <div class="collapsible-header">
                        <div style="display: flex; align-items: center; gap: 15px;">
                            <h3 style="margin: 0; white-space: nowrap;">Membros do Grupo</h3>
                            <div class="jcr-stop-propagation" style="font-size: 0.8em; font-weight: normal; margin-top: 2px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                ${this._seletorPeriodoHTML('inp-membros-anos', state.membrosAnos !== undefined ? state.membrosAnos : 5, state.membrosCarreira === true, currentYear)}
                                <button id="btn-membros-xlsx" class="no-print" title="Exportar a tabela para Excel (.xlsx)" style="padding: 2px 8px; cursor: pointer; border-radius: 3px; border: 1px solid #A5D6A7; background: #E8F5E9; color: #1B5E20;">📥 Excel</button>
                            </div>
                        </div>
                        <span class="toggle-icon">[-]</span>
                    </div>
                    <div class="collapsible-content" style="padding: 0;">
                        <div id="membros-container" class="jcr-redimensionavel" style="overflow: auto; max-height: 500px; resize: vertical;">
                            <div style="color: #777; text-align: center; padding: 10px;">Carregando...</div>
                        </div>
                    </div>
                </div>
            `;
        }

        // ---- Matriz de coautoria ----
        // Aqui vai so o esqueleto da secao: a tabela e montada sob demanda pelo listener,
        // como a Lista de Publicacoes, para o filtro de anos refazer a conta sem remontar
        // o relatorio inteiro. O calculo mora em _matrizCoautoria.
        const temEquipeParaCoautoria = Array.isArray(cvData.groupMembers) && cvData.groupMembers.length > 1;
        const matrizCoautoriaHTML = !temEquipeParaCoautoria ? '' : `
                    <div class="collapsible-section" id="sec-coautoria">
                        <div class="collapsible-header" id="header-coautoria" data-collapse-key="matriz-de-coautoria">
                            <div style="display: flex; align-items: center; gap: 15px;">
                                <h3 style="margin: 0; white-space: nowrap;">Matriz de Coautoria</h3>
                                <div class="jcr-stop-propagation" style="font-size: 0.8em; font-weight: normal; margin-top: 2px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                    ${this._seletorPeriodoHTML('inp-coautoria-anos', state.coautoriaAnos !== undefined ? state.coautoriaAnos : 5, state.coautoriaCarreira !== false, currentYear)}
                                </div>
                            </div>
                            <span class="toggle-icon">[+]</span>
                        </div>
                        <div class="collapsible-content" style="display: none;" id="content-coautoria">
                            <div id="coautoria-container" style="padding: 15px; border: 1px solid #eee; background: #fafafa; border-radius: 4px; overflow-x: auto;">
                                <div style="color: #777; text-align: center;">Carregando...</div>
                            </div>
                        </div>
                    </div>`;

        // Procedencia quando o relatorio vem direto da pagina "Producoes e Orientacoes",
        // sem proposta associada. O relatorio da proposta ja diz isso no seu proprio
        // cabecalho; aqui nao havia onde dizer, e o revisor precisa saber de onde saiu o
        // numero, que periodo a pagina cobre, o que essa fonte nao traz e — em vermelho —
        // quantas linhas repetidas foram unificadas.
        let fonteProducoesHtml = '';
        if (!projectHeaderHtml && cvData._fonte === 'producoes') {
            const anosF = cvData._fonteAnos || {};
            const faixaF = (anosF.min && anosF.max) ? `${anosF.min}–${anosF.max}` : '';
            const dupF = cvData._fonteDuplicatas || 0;
            fonteProducoesHtml = `
                <div style="background: #E0F7FA; border: 1px solid #80DEEA; border-radius: 8px; padding: 15px 20px; margin: 0 0 20px 0;">
                    <h2 style="margin: 0; color: #006064; font-size: 1.2em;">📚 Relatório de Produção</h2>
                    <div style="margin-top: 5px; color: #00838F; font-size: 0.95em;">
                        Gerado a partir da página <strong>Produções e Orientações</strong> de
                        <strong>${this._esc(cvData._fonteNome || cvData.name || '')}</strong>${faixaF ? ` — produção de <strong>${faixaF}</strong>` : ''}.
                        Nada foi salvo no banco de dados.
                    </div>
                    <div style="margin-top: 4px; color: #00838F; font-size: 0.82em; opacity: 0.9;">
                        Esta fonte não traz citações por artigo, Scopus, orientações em andamento nem trabalhos em eventos.${dupF > 0 ? ` <span style="color: #c62828; font-weight: 700;">${dupF} linha(s) repetida(s) da página (mesmo artigo com o nome do periódico por extenso e abreviado) foram unificadas.</span>` : ''}
                    </div>
                </div>`;
        }

        const fullHTML = `
            <!DOCTYPE html>
            <html lang="pt-BR">
            <head>
                <meta charset="UTF-8">
                <title>Relatório: ${this._esc(cvData.name)}</title>
                <style>
                    body { font-family: Arial, sans-serif; background-color: #f4f4f9; margin: 0; padding: 20px; color: #333; line-height: 1.4; }
                    .container { max-width: 1200px; margin: auto; background: white; padding: 25px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.1); }
                    .rodape-cv { margin-top: 15px; border: 1px solid #ddd; border-radius: 4px; overflow: hidden; }
                    input[type="number"] { padding: 4px; border: 1px solid #ccc; border-radius: 4px; }
                    input[type="checkbox"] { vertical-align: middle; }
                    
                    .collapsible-header { 
                        display: flex; 
                        justify-content: space-between; 
                        align-items: center; 
                        background: #f8f9fa; 
                        padding: 10px 15px; 
                        border-left: 4px solid #3498db; 
                        margin: 20px 0 0 0; 
                        cursor: pointer; 
                        user-select: none;
                        border-radius: 4px 4px 0 0;
                        transition: background 0.2s;
                    }
                    .collapsible-header:hover { background: #eef1f4; }
                    .collapsible-header h3 { margin: 0; font-size: 1.1em; color: #2c3e50; }
                    .collapsible-content { 
                        border: 1px solid #eee; 
                        border-top: none; 
                        padding: 15px; 
                        border-radius: 0 0 4px 4px;
                        margin-bottom: 20px;
                    }
                    .toggle-icon { font-weight: bold; color: #3498db; font-family: monospace; }

                    @media print {
                        /* Preserva cores de fundo (barras dos gráficos, faixas JCR) */
                        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }

                        body { background: #fff !important; padding: 0 !important; }
                        .container { max-width: none !important; box-shadow: none !important; padding: 0 !important; }

                        /* Oculta controles interativos (botoes, engrenagem, dialogo de opcoes) */
                        #btn-back-db, #btn-prev-cv, #btn-next-cv, #btn-print-report,
                        #btn-back-proc-db, #btn-prev-proc, #btn-next-proc, #proc-header-actions,
                        .toggle-icon, .y-icon,
                        .no-print,
                        .btn-view-member-report { display: none !important; }

                        /* Mantém "Período (anos)" e "Mín. artigos" legíveis, só remove o estilo de campo */
                        #header-pub-list input, #header-sup-list input, #header-journal-list input {
                            border: none !important; background: transparent !important; padding: 0 !important;
                            -webkit-appearance: none; appearance: textfield;
                        }

                        /* Linha-resumo dos filtros: aparece somente na impressão */
                        #print-filters-summary { display: block !important; }

                        /* Rótulos que substituem, no papel, controles só de tela
                           (o título da coluna DB / Usar, que virou botões de ação) */
                        .somente-impressao { display: inline !important; }
                        /* Período: com "toda a carreira" marcado, o número não vale */
                        .jcr-periodo.carreira input[type=number] { display: none !important; }
                        .jcr-periodo:not(.carreira) .jcr-periodo-carreira-txt { display: none !important; }

                        /* Libera contêineres com scroll: imprime o conteúdo completo */
                        .collapsible-content div { max-height: none !important; overflow: visible !important; }
                        .jcr-redimensionavel { height: auto !important; resize: none !important; }

                        /* Quebras de página: não parte linhas nem deixa títulos órfãos */
                        tr, .collapsible-header { break-inside: avoid; page-break-inside: avoid; }
                        thead { display: table-header-group; }

                        /* Tabelas largas: fonte reduzida para caber na página */
                        table { font-size: 8.5pt; }
                        .collapsible-header { cursor: default; }
                    }
                </style>
            </head>
            <body>
                <div class="container">
                    ${projectHeaderHtml ? projectHeaderHtml : headerHTML}
                    ${fonteProducoesHtml}
                    ${(!projectHeaderHtml || hasGroupCvs) ? reportFiltersHTML : ''}
                    
                    ${filteredPublications.length > 0 ? `
                    <div class="collapsible-section" id="sec-publications">
                        <div class="collapsible-header">
                            <h3>Estatísticas de Publicações</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            ${tableHTML}
                        </div>
                    </div>` : ''}
                    
                    ${(hasGroupCvs && (ridTableHTML !== '' || citationTableHTML !== '')) ? `
                    <div class="collapsible-section" id="sec-citations">
                        <div class="collapsible-header">
                            <h3>Citações e Índices</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            ${ridTableHTML}
                            ${scholarTableHTML}
                            ${scopusTableHTML}
                            ${citationTableHTML}
                        </div>
                    </div>` : ''}
                    
                    ${(hasGroupCvs && supervisionTableHTML !== '') ? `
                    <div class="collapsible-section" id="sec-supervisions">
                        <div class="collapsible-header">
                            <h3>Orientações</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            ${supervisionTableHTML}
                        </div>
                    </div>` : ''}
                    
                    ${(hasGroupCvs && patentTableHTML !== '') ? `
                    <div class="collapsible-section" id="sec-patents">
                        <div class="collapsible-header">
                            <h3>Patentes</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            ${patentTableHTML}
                        </div>
                    </div>` : ''}

                    ${(hasGroupCvs && eventTableHTML !== '') ? `
                    <div class="collapsible-section" id="sec-events">
                        <div class="collapsible-header">
                            <h3>Participação em Eventos</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            ${eventTableHTML}
                        </div>
                    </div>` : ''}

                    ${reviewsHtml}

                    ${filteredPublications.length > 0 ? `
                    <div class="collapsible-section" id="sec-graphs">
                        <div class="collapsible-header">
                            <h3>Gráficos e Distribuição</h3>
                            <span class="toggle-icon">[-]</span>
                        </div>
                        <div class="collapsible-content">
                            <div style="display: flex; flex-direction: column; gap: 20px;">
                                <div style="display: flex; gap: 20px; flex-wrap: wrap;">
                                    <div style="flex: 1; min-width: 400px; border: 1px solid #ddd; border-radius: 8px; overflow: hidden; background: #fff;">
                                        ${histogramHTML}
                                    </div>
                                    <div style="flex: 1; min-width: 400px; border: 1px solid #ddd; border-radius: 8px; overflow: hidden; background: #fff;">
                                        ${papersPerYearHTML}
                                    </div>
                                </div>
                                <div style="display: flex; gap: 20px; flex-wrap: wrap;">
                                    <div style="flex: 1; min-width: 400px; border: 1px solid #ddd; border-radius: 8px; overflow: hidden; background: #fff;">
                                        ${authorRankHistogramHTML}
                                    </div>
                                    <div style="flex: 1; min-width: 400px; border: 1px solid #ddd; border-radius: 8px; overflow: hidden; background: #fff;">
                                        ${supervisionsPerYearHTML}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>` : ''}

                    ${membersTableHTML}

                    ${filteredPublications.length > 0 ? `
                    <div class="collapsible-section" id="sec-pub-list">
                        <div class="collapsible-header" id="header-pub-list">
                            <div style="display: flex; align-items: center; gap: 15px;">
                                <h3 style="margin: 0; white-space: nowrap;">Lista de Publicações</h3>
                                <div class="jcr-stop-propagation" style="font-size: 0.8em; font-weight: normal; margin-top: 2px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                    ${this._seletorPeriodoHTML('inp-pub-list-years', state.pubListYears !== undefined ? state.pubListYears : 5, state.pubListCarreira === true, currentYear)}
                                    <span class="no-print">Ordem: <select id="sel-pub-list-ordem" style="padding: 2px;" title="Sempre do maior para o menor">
                                        <option value="ano" ${state.pubListOrdem !== 'jcr' && state.pubListOrdem !== 'citacoes' ? 'selected' : ''}>Ano</option>
                                        <option value="jcr" ${state.pubListOrdem === 'jcr' ? 'selected' : ''}>JCR</option>
                                        <option value="citacoes" ${state.pubListOrdem === 'citacoes' ? 'selected' : ''}>Citações</option>
                                    </select></span>
                                    <span class="no-print" style="display: flex; align-items: center; gap: 10px; color: #555;">
                                        <label style="cursor: pointer;"><input type="checkbox" id="chk-pub-show-jcr" ${state.showPubListJcr !== false ? 'checked' : ''}> JCR</label>
                                        <label style="cursor: pointer;"><input type="checkbox" id="chk-pub-show-doi" ${state.showPubListDoi !== false ? 'checked' : ''}> DOI</label>
                                        <label style="cursor: pointer;"><input type="checkbox" id="chk-pub-show-cit" ${state.showPubListCitations !== false ? 'checked' : ''}> Citações</label>
                                    </span>
                                    ${this._opcoesDeCopiaHTML('pub', state.pubListNumerar === true, state.pubListReiniciar === true)}
                                </div>
                            </div>
                            <span class="toggle-icon">[+]</span>
                        </div>
                        <div class="collapsible-content" style="display: none;" id="content-pub-list">
                            <div id="pub-list-container" class="jcr-redimensionavel" style="max-height: 500px; overflow-y: auto; resize: vertical; padding: 15px; border: 1px solid #eee; background: #fafafa; border-radius: 4px;">
                                <div style="color: #777; text-align: center;">Carregando...</div>
                            </div>
                        </div>
                    </div>` : ''}

                    ${rawSupervisions.length > 0 ? `
                    <div class="collapsible-section" id="sec-sup-list">
                        <div class="collapsible-header" id="header-sup-list">
                            <div style="display: flex; align-items: center; gap: 15px;">
                                <h3 style="margin: 0; white-space: nowrap;">Lista de Orientações</h3>
                                <div class="jcr-stop-propagation" style="font-size: 0.8em; font-weight: normal; margin-top: 2px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                    ${this._seletorPeriodoHTML('inp-sup-list-years', state.supListYears !== undefined ? state.supListYears : 5, state.supListCarreira === true, currentYear)}
                                    <span class="no-print">Ordem: <select id="sel-sup-list-ordem" style="padding: 2px;">
                                        <option value="ano" ${state.supListOrdem !== 'categoria' ? 'selected' : ''}>Ano / Categoria</option>
                                        <option value="categoria" ${state.supListOrdem === 'categoria' ? 'selected' : ''}>Categoria / Ano</option>
                                    </select></span>
                                    ${this._opcoesDeCopiaHTML('sup', state.supListNumerar === true, state.supListReiniciar === true)}
                                </div>
                            </div>
                            <span class="toggle-icon">[+]</span>
                        </div>
                        <div class="collapsible-content" style="display: none;" id="content-sup-list">
                            <div id="sup-list-container" class="jcr-redimensionavel" style="max-height: 500px; overflow-y: auto; resize: vertical; padding: 15px; border: 1px solid #eee; background: #fafafa; border-radius: 4px;">
                                <div style="color: #777; text-align: center;">Carregando...</div>
                            </div>
                        </div>
                    </div>` : ''}

                    ${filteredPublications.length > 0 ? `
                    <div class="collapsible-section" id="sec-journals">
                        <div class="collapsible-header" id="header-journal-list">
                            <div style="display: flex; align-items: center; gap: 15px;">
                                <h3 style="margin: 0; white-space: nowrap;">Publicações por Periódico</h3>
                                <div class="jcr-stop-propagation" style="font-size: 0.8em; font-weight: normal; margin-top: 2px;">
                                    ${this._seletorPeriodoHTML('inp-journal-years', state.journalYears !== undefined ? state.journalYears : 5, state.journalCarreira === true, currentYear)}
                                    &nbsp;Mín. artigos: <input type="number" id="inp-journal-min-papers" value="${state.minJournalPapers !== undefined ? state.minJournalPapers : 1}" min="1" style="width: 40px; padding: 2px;">
                                </div>
                            </div>
                            <span class="toggle-icon">[+]</span>
                        </div>
                        <div class="collapsible-content" style="display: none;" id="content-journal-list">
                            <div id="journal-list-container" style="padding: 5px;">
                                <div style="color: #777; text-align: center; padding: 20px;">Abra a seção para gerar a lista.</div>
                            </div>
                        </div>
                    </div>` : ''}

                    ${matrizCoautoriaHTML}

                    <div style="margin-top: 40px; text-align: center; color: #999; font-size: 0.85em; border-top: 1px solid #eee; padding-top: 15px;">
                        Gerado por JCR Lattes em ${new Date().toLocaleString()}
                    </div>
                </div>
            </body>
            </html>
        `;

        newTab.document.open();
        newTab.document.write(fullHTML);
        newTab.document.close();

        // Re-attach all event listeners
        const doc = newTab.document;
        
        const btnPrint = doc.getElementById('btn-print-report');
        if (btnPrint) {
            btnPrint.addEventListener('click', () => newTab.print());
        }

        const btnBackProc = doc.getElementById('btn-back-proc-db');
        if (btnBackProc) {
            btnBackProc.addEventListener('click', () => {
                this.viewDB(newTab, { processOnly: true });
            });
        }

        const btnOpenFolder = doc.getElementById('btn-open-project-folder');
        if (btnOpenFolder) {
            btnOpenFolder.addEventListener('click', (e) => {
                e.preventDefault();
                const folder = btnOpenFolder.getAttribute('data-folder');
                if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                    chrome.runtime.sendMessage({ action: 'open_folder', folder });
                }
            });
        }

        const refreshProcBtn = doc.getElementById('btn-refresh-proc-report');
        if (refreshProcBtn && parentGroupData) {
            refreshProcBtn.addEventListener('click', async () => {
                const freshDb = await this.getDB(true);
                const freshProc = freshDb.find(p => p.processId === parentGroupData.processId) || parentGroupData;
                this.renderProcessReport(freshProc, newTab, sortedDb);
            });
        }

        const notesTextarea = doc.getElementById('reviewer-notes-textarea');
        const notesStatus = doc.getElementById('reviewer-notes-status');
        if (notesTextarea && parentGroupData) {
            notesTextarea.value = parentGroupData.reviewerNotes || '';
            
            let saveTimeout = null;
            notesTextarea.addEventListener('input', () => {
                if (saveTimeout) clearTimeout(saveTimeout);
                saveTimeout = setTimeout(async () => {
                    parentGroupData.reviewerNotes = notesTextarea.value;
                    if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                        await window.JCRDBTools.saveCVs([parentGroupData]);
                    }
                    if (notesStatus) {
                        notesStatus.style.display = 'inline-block';
                        setTimeout(() => { notesStatus.style.display = 'none'; }, 2000);
                    }
                }, 400);
            });
        }

        // Reading Mode helper (Online vs Backup Local)
        const getDocSourceMode = () => {
            const checkedRadio = doc.querySelector('input[name="doc-source-mode"]:checked');
            return checkedRadio ? checkedRadio.value : 'online';
        };

        // Dynamic Mode Switcher for Document Buttons Labels
        const modeRadios = doc.querySelectorAll('input[name="doc-source-mode"]');
        const updateDocButtonsUI = () => {
            const currentMode = getDocSourceMode();
            const docButtons = doc.querySelectorAll('.btn-doc-item');
            docButtons.forEach(btn => {
                const onlineLabel = btn.getAttribute('data-online-label');
                const offlineLabel = btn.getAttribute('data-offline-label');
                if (currentMode === 'offline' && offlineLabel) {
                    btn.textContent = offlineLabel;
                    btn.style.opacity = '0.95';
                    btn.setAttribute('title', `Modo Backup Local: Lendo cópia local (${offlineLabel.replace(/^[^\s]+\s*/, '')})`);
                } else if (onlineLabel) {
                    btn.textContent = onlineLabel;
                    btn.style.opacity = '1';
                    btn.setAttribute('title', 'Modo On-line: Abrindo link direto da Web');
                }
            });
        };

        modeRadios.forEach(radio => {
            radio.addEventListener('change', updateDocButtonsUI);
        });

        // Modo "Backup Local": se houver cópia salva do CV, o link abre a cópia local;
        // se não houver, o link segue normalmente para o site do Lattes — apenas o ícone
        // avisa que não existe cópia local. As cópias são pré-carregadas aqui para que o
        // clique seja síncrono (abrir uma aba depois de um await pode ser bloqueado).
        const cvLinks = Array.from(doc.querySelectorAll('.cv-lattes-link'));
        const localCvs = new Map();   // data-cv-key -> HTML salvo
        const DBSelf = this;

        // Mesmo nome gerado em saveCvToMatchingProposals: curriculo_lattes_<id ou nome>.html
        const nomeArquivoCvMembro = (link) => {
            const chave = link.getAttribute('data-cv-key') || '';
            const bruto = chave.indexOf('memberCv_id:') === 0
                ? chave.slice('memberCv_id:'.length)
                : chave.slice('memberCv_nm:'.length);
            const safeId = String(bruto || 'cv').replace(/[\/\?%*:|"<>\s]/g, '_');
            return `curriculo_lattes_${safeId}.html`;
        };

        const updateCvLinkIcons = () => {
            const offline = getDocSourceMode() === 'offline';
            cvLinks.forEach(link => {
                const icon = link.querySelector('.cv-link-icon');
                if (!icon) return;
                const temCopia = localCvs.has(link.getAttribute('data-cv-key'));
                if (!offline) {
                    icon.textContent = '🔗';
                    link.setAttribute('title', 'Abrir o currículo no Lattes');
                } else if (temCopia) {
                    icon.textContent = '💾';
                    link.setAttribute('title', 'Abrir a cópia local do CV salva na pasta desta proposta');
                } else {
                    icon.textContent = '⚠';
                    link.setAttribute('title', 'Sem cópia local deste CV — o link abrirá o currículo on-line. Abra o CV uma vez na Plataforma Lattes para guardar uma cópia.');
                }
            });
        };

        if (cvLinks.length > 0) {
            const procIdCv = cvLinks[0].getAttribute('data-proc-id');
            if (procIdCv) {
                this.getProcBlobs(procIdCv).then(blobs => {
                    Object.keys(blobs || {}).forEach(k => {
                        if (k.indexOf('memberCv_') === 0) localCvs.set(k, blobs[k]);
                    });
                    updateCvLinkIcons();
                }).catch(() => {});
            }

            cvLinks.forEach(link => {
                link.addEventListener('click', async (e) => {
                    if (getDocSourceMode() !== 'offline') return;   // on-line: segue para o Lattes
                    const html = localCvs.get(link.getAttribute('data-cv-key'));
                    if (html) {
                        e.preventDefault();
                        try {
                            const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                            const url = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                            newTab.open(url, '_blank');
                        } catch (err) {
                            console.warn('[dbTools] Erro ao abrir a cópia local do CV:', err);
                        }
                        return;
                    }
                    // Sem cópia no banco: procura o arquivo na pasta sincronizada e, não
                    // achando, segue para o Lattes como antes.
                    if (!DBSelf.pastaLocalDisponivel()) return;
                    e.preventDefault();
                    const destino = link.getAttribute('href');
                    const arq = await lerDaPasta(nomeArquivoCvMembro(link));
                    if (arq) {
                        pintarBotaoPasta(true);
                        try {
                            localCvs.set(link.getAttribute('data-cv-key'), await arq.text());
                            updateCvLinkIcons();
                        } catch (err) { /* abrir o arquivo nao depende disto */ }
                        abrirArquivoLocal(arq);
                    } else if (destino && destino !== '#') {
                        newTab.open(destino, '_blank');
                    }
                });
            });

            modeRadios.forEach(radio => radio.addEventListener('change', updateCvLinkIcons));
            updateCvLinkIcons();
        }

        updateDocButtonsUI();

        // ---- Pasta sincronizada (piccData) -------------------------------------
        // Passo 2 da cascata do modo "Backup Local": banco -> pasta -> origem on-line.
        // A leitura pede permissao ao Chrome, que so a concede dentro de um clique: por
        // isso lerDaPasta e chamada de dentro dos handlers dos botoes.
        const btnPasta = doc.getElementById('btn-pasta-local');
        const pintarBotaoPasta = (ligada) => {
            if (!btnPasta) return;
            btnPasta.textContent = ligada ? '📁 Pasta ligada' : '📁 Apontar pasta…';
            btnPasta.title = ligada
                ? 'Pareceres e CVs em HTML são lidos da pasta piccData sincronizada. Clique para trocar a pasta.'
                : 'Aponte a pasta piccData sincronizada para ler daqui os pareceres e CVs em HTML';
            btnPasta.style.background = ligada ? '#E8F5E9' : '#ECEFF1';
            btnPasta.style.borderColor = ligada ? '#A5D6A7' : '#B0BEC5';
            btnPasta.style.color = ligada ? '#1B5E20' : '#37474F';
        };
        if (btnPasta && this.pastaLocalDisponivel()) {
            btnPasta.style.display = '';
            this.pastaLocalHandle(false).then(h => pintarBotaoPasta(!!h)).catch(() => pintarBotaoPasta(false));
            btnPasta.addEventListener('click', async (e) => {
                e.preventDefault();
                const h = await this.escolherPastaLocal();
                pintarBotaoPasta(!!h);
                if (h) this.showToast('Pasta local conectada. Os documentos em HTML serão lidos dela.');
            });
        }

        const lerDaPasta = async (arquivo) => {
            if (!parentGroupData || !arquivo) return null;
            try {
                const f = await this.lerArquivoDaProposta(parentGroupData, arquivo, true);
                if (f) pintarBotaoPasta(true);
                return f;
            } catch (err) {
                console.warn('[dbTools] Falha ao ler da pasta sincronizada:', err);
                return null;
            }
        };

        const abrirArquivoLocal = (file) => {
            const url = newTab.URL ? newTab.URL.createObjectURL(file) : URL.createObjectURL(file);
            newTab.open(url, '_blank');
        };

        const safeProcId = parentGroupData ? String(parentGroupData.processId || 'projeto').replace(/[\/\\?%*:|"<>]/g, '-').trim() : 'projeto';
        // Mesma funcao usada na gravacao, para a mensagem apontar a pasta correta
        const localFolder = parentGroupData ? this._projectFolderPath(parentGroupData) : 'piccData/projeto';

        const base64ToBlob = (base64, mimeType = 'application/pdf') => {
            const binaryString = atob(base64);
            const len = binaryString.length;
            const bytes = new Uint8Array(len);
            for (let i = 0; i < len; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            return new Blob([bytes], { type: mimeType });
        };

        // Hidrata sob demanda os conteúdos pesados guardados em jcr_proc_blob:<processId>.
        // Só preenche o que estiver faltando: o relatório é remontado a cada filtro e o
        // objeto da proposta sobrevive entre renders já hidratado.
        let blobsHydrated = false;
        const hydrateProcBlobs = async () => {
            if (blobsHydrated || !parentGroupData || !parentGroupData.processId) return;
            blobsHydrated = true;
            try {
                const blobs = await this.getProcBlobs(parentGroupData.processId);
                if (!blobs || Object.keys(blobs).length === 0) return;
                if (blobs.pdfData && !parentGroupData.pdfData) parentGroupData.pdfData = blobs.pdfData;
                if (blobs.cvHtml && !parentGroupData.cvHtml) parentGroupData.cvHtml = blobs.cvHtml;
                if (blobs.producoes && !parentGroupData.producoesHtml) parentGroupData.producoesHtml = blobs.producoes;
                if (Array.isArray(parentGroupData.reviews)) {
                    parentGroupData.reviews.forEach((rev, i) => {
                        if (rev && typeof rev === 'object' && !rev.html && blobs['review_' + i]) {
                            rev.html = blobs['review_' + i];
                        }
                    });
                }
                if (Array.isArray(parentGroupData.attachments)) {
                    parentGroupData.attachments.forEach((att, i) => {
                        if (att && !att.data && blobs['att_' + i]) att.data = blobs['att_' + i];
                    });
                }
            } catch (e) {
                console.warn('[dbTools] Falha ao carregar conteúdos salvos da proposta:', e);
            }
        };

        // 1. Proposta PDF Button
        const btnDocProposta = doc.getElementById('btn-doc-proposta');
        if (btnDocProposta && parentGroupData) {
            btnDocProposta.addEventListener('click', async (e) => {
                e.preventDefault();
                await hydrateProcBlobs();
                const mode = getDocSourceMode();
                const onlineUrl = btnDocProposta.getAttribute('data-online-url');
                const offlineFilename = btnDocProposta.getAttribute('data-offline-label')?.replace(/^[^\s]+\s*/, '') || `proposta_${safeProcId}.pdf`;

                if (mode === 'online' && onlineUrl) {
                    newTab.open(onlineUrl, '_blank');
                } else {
                    // Backup local mode: 1. Try saved base64 pdfData in IndexedDB
                    if (parentGroupData.pdfData) {
                        try {
                            const blob = base64ToBlob(parentGroupData.pdfData, 'application/pdf');
                            const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                            newTab.open(blobUrl, '_blank');
                            return;
                        } catch (err) {
                            console.warn("[dbTools] Erro ao abrir pdfData:", err);
                        }
                    }

                    // 2. Pasta piccData sincronizada
                    const arqPdf = await lerDaPasta(offlineFilename);
                    if (arqPdf) { abrirArquivoLocal(arqPdf); return; }

                    // 3. Try fetching ArrayBuffer on-the-fly via background worker
                    if (onlineUrl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                        try {
                            btnDocProposta.textContent = '⏳ Carregando PDF...';
                            const res = await new Promise((resolve) => {
                                chrome.runtime.sendMessage({ action: 'fetch_arraybuffer', url: onlineUrl }, (r) => resolve(r));
                            });
                            btnDocProposta.textContent = (mode === 'offline') ? btnDocProposta.getAttribute('data-offline-label') : btnDocProposta.getAttribute('data-online-label');

                            if (res && res.success && res.base64) {
                                parentGroupData.pdfData = res.base64;
                                if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                                    await window.JCRDBTools.saveCVs([parentGroupData]);
                                }
                                const blob = base64ToBlob(res.base64, 'application/pdf');
                                const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                                newTab.open(blobUrl, '_blank');
                                return;
                            }
                        } catch (fetchErr) {
                            console.warn("[dbTools] Falha no fetch on-the-fly do PDF:", fetchErr);
                        }
                    }

                    // 3. Fallback: Display complete local folder path notice
                    this.showAlert(`📂 O arquivo PDF local desta proposta está salvo na sua pasta de Downloads:\n\nDownloads/${localFolder}/${offlineFilename}`, newTab);
                }
            });
        }

        // 2. CV Congelado Button
        const btnDocCvCongelado = doc.getElementById('btn-doc-cv-congelado');
        if (btnDocCvCongelado && parentGroupData) {
            btnDocCvCongelado.addEventListener('click', async (e) => {
                e.preventDefault();
                await hydrateProcBlobs();
                const mode = getDocSourceMode();
                const onlineUrl = btnDocCvCongelado.getAttribute('data-online-url');
                const safeLattesId = (parentGroupData.proponente && parentGroupData.proponente.lattesId) ? parentGroupData.proponente.lattesId : (parentGroupData.lattesId || 'proponente');
                const offlineFilename = `curriculo_${safeLattesId}.html`;

                if (mode === 'online' && onlineUrl) {
                    newTab.open(onlineUrl, '_blank');
                } else {
                    // Backup local mode
                    let cvHtmlText = parentGroupData.cvHtml || parentGroupData.cvContent || (parentGroupData.proponente && (parentGroupData.proponente.cvHtml || parentGroupData.proponente.cvContent));

                    // 1. If not directly in parentGroupData, check dedicated piccTools CV storage
                    if (!cvHtmlText && safeLattesId && typeof chrome !== 'undefined' && chrome.storage?.local) {
                        try {
                            const keys = [`jcr_picc_cv:id:${safeLattesId}`, `jcr_cv:${safeLattesId}`, `jcr_cv:proc:${safeLattesId}`];
                            const storageRes = await new Promise(resolve => chrome.storage.local.get(keys, resolve));
                            for (const k of keys) {
                                if (storageRes && storageRes[k]) {
                                    const entry = storageRes[k];
                                    cvHtmlText = entry.cvHtml || entry.cvContent || entry.htmlContent;
                                    if (cvHtmlText) break;
                                }
                            }
                        } catch (stErr) {
                            console.warn("[dbTools] Erro ao buscar CV no storage:", stErr);
                        }
                    }

                    // 2. Open Blob URL if HTML is available
                    if (cvHtmlText) {
                        const fnFormat = window.JCRReportUtils?.makeSelfContainedHtml || window.makeSelfContainedHtml;
                        const formattedHtml = fnFormat ? fnFormat(cvHtmlText, onlineUrl || 'http://plsql1.cnpq.br/curriculostg/') : cvHtmlText;
                        const blob = new Blob([formattedHtml], { type: 'text/html;charset=utf-8' });
                        const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                        newTab.open(blobUrl, '_blank');
                        return;
                    }

                    // 3. Pasta piccData sincronizada
                    const arqCv = await lerDaPasta(offlineFilename);
                    if (arqCv) { abrirArquivoLocal(arqCv); return; }

                    // 4. Try fetching on-the-fly via background worker
                    if (onlineUrl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                        try {
                            btnDocCvCongelado.textContent = '⏳ Carregando CV...';
                            const res = await new Promise((resolve) => {
                                chrome.runtime.sendMessage({ action: 'fetch_url', url: onlineUrl }, (r) => resolve(r));
                            });
                            btnDocCvCongelado.textContent = (mode === 'offline') ? btnDocCvCongelado.getAttribute('data-offline-label') : btnDocCvCongelado.getAttribute('data-online-label');

                            if (res && res.success && res.text) {
                                const fnFormat = window.JCRReportUtils?.makeSelfContainedHtml || window.makeSelfContainedHtml;
                                const formattedHtml = fnFormat ? fnFormat(res.text, onlineUrl) : res.text;
                                parentGroupData.cvHtml = formattedHtml;
                                if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                                    await window.JCRDBTools.saveCVs([parentGroupData]);
                                }
                                const blob = new Blob([formattedHtml], { type: 'text/html;charset=utf-8' });
                                const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                                newTab.open(blobUrl, '_blank');
                                return;
                            }
                        } catch (fetchErr) {
                            console.warn("[dbTools] Falha no fetch on-the-fly do CV:", fetchErr);
                        }
                    }

                    // 4. Fallback: Display complete local folder path notice
                    this.showAlert(`📂 Cópia do CV Lattes Congelado salva na pasta de backup local:\n\nDownloads/${localFolder}/${offlineFilename}`, newTab);
                }
            });
        }

        // Troca da fonte do relatorio consolidado (CVs da equipe x pagina de producoes).
        // A escolha fica na propria proposta: cada uma pode ter a sua.
        const radiosFonte = doc.querySelectorAll('input[name="fonte-relatorio"]');
        if (radiosFonte.length > 0 && parentGroupData) {
            radiosFonte.forEach(radio => {
                radio.addEventListener('change', async () => {
                    if (!radio.checked) return;
                    parentGroupData.fonteRelatorio = radio.value;
                    if (typeof window !== 'undefined' && window.JCRDBTools
                        && typeof window.JCRDBTools.saveCVs === 'function') {
                        await window.JCRDBTools.saveCVs([parentGroupData]);
                    }
                    this.renderProcessReport(parentGroupData, newTab, sortedDb);
                });
            });
        }

        // 2b. Produções e Orientações
        const btnDocProducoes = doc.getElementById('btn-doc-producoes');
        if (btnDocProducoes && parentGroupData) {
            btnDocProducoes.addEventListener('click', async (e) => {
                e.preventDefault();
                await hydrateProcBlobs();
                const mode = getDocSourceMode();
                const onlineUrl = btnDocProducoes.getAttribute('data-online-url');
                const offlineFilename = `producoes_${safeProcId}.html`;

                const abrirHtml = (htmlText) => {
                    const fnFormat = window.JCRReportUtils?.makeSelfContainedHtml || window.makeSelfContainedHtml;
                    const formatado = fnFormat ? fnFormat(htmlText, onlineUrl || 'http://efomento.cnpq.br/efomento/') : htmlText;
                    const blob = new Blob([formatado], { type: 'text/html;charset=utf-8' });
                    const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                    newTab.open(blobUrl, '_blank');
                };

                if (mode === 'online' && onlineUrl) {
                    newTab.open(onlineUrl, '_blank');
                    return;
                }

                // 1. cópia no banco
                if (parentGroupData.producoesHtml) { abrirHtml(parentGroupData.producoesHtml); return; }

                // 2. pasta piccData sincronizada
                const arq = await lerDaPasta(offlineFilename);
                if (arq) { abrirArquivoLocal(arq); return; }

                // 3. origem no efomento, guardando para as próximas aberturas
                if (onlineUrl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                    const rotulo = btnDocProducoes.textContent;
                    btnDocProducoes.textContent = '⏳ Carregando produções...';
                    let res = null;
                    try {
                        res = await new Promise((resolve) => {
                            chrome.runtime.sendMessage({ action: 'fetch_url', url: onlineUrl }, (r) => resolve(r));
                        });
                    } catch (err) {
                        console.warn('[dbTools] Falha no fetch on-the-fly das produções:', err);
                    }
                    btnDocProducoes.textContent = rotulo;

                    if (res && res.success && res.text) {
                        const fnFormat = window.JCRReportUtils?.makeSelfContainedHtml || window.makeSelfContainedHtml;
                        const formatado = fnFormat ? fnFormat(res.text, onlineUrl) : res.text;
                        parentGroupData.producoesHtml = formatado;
                        try {
                            await this.saveProcBlobs(parentGroupData.processId, { producoes: formatado });
                        } catch (saveErr) {
                            console.warn('[dbTools] Falha ao guardar as produções:', saveErr);
                        }
                        abrirHtml(formatado);
                        return;
                    }
                }

                this.showAlert(`📂 Não há cópia das Produções e Orientações no banco e não foi possível buscá-las na origem.\n\nO arquivo salvo está em:\nDownloads/${localFolder}/${offlineFilename}`, newTab);
            });
        }

        // 3. Pareceres Ad-Hoc Buttons
        if (parentGroupData && Array.isArray(parentGroupData.reviews)) {
            parentGroupData.reviews.forEach((rev, idx) => {
                const btn = doc.getElementById(`btn-doc-parecer-${idx + 1}`);
                if (btn) {
                    btn.addEventListener('click', async (e) => {
                        e.preventDefault();
                        await hydrateProcBlobs();
                        const mode = getDocSourceMode();
                        const onlineUrl = (typeof rev === 'string') ? rev : (rev.link || '');
                        const offlineFilename = `parecer_${idx + 1}.html`;

                        const abrirHtml = (htmlText) => {
                            const fnFormat = window.JCRReportUtils?.makeSelfContainedHtml || window.makeSelfContainedHtml;
                            const formattedHtml = fnFormat ? fnFormat(htmlText, onlineUrl || 'https://chagas.cnpq.br/chagas/') : htmlText;
                            const blob = new Blob([formattedHtml], { type: 'text/html;charset=utf-8' });
                            const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                            newTab.open(blobUrl, '_blank');
                        };

                        // pasta sincronizada: uma leitura so, antes da cadeia de decisao
                        const arqParecer = (mode !== 'online' && !(rev.html || rev.htmlContent))
                            ? await lerDaPasta(offlineFilename) : null;

                        if (mode === 'online' && onlineUrl) {
                            newTab.open(onlineUrl, '_blank');
                        } else if (rev.html || rev.htmlContent) {
                            abrirHtml(rev.html || rev.htmlContent);
                        } else if (arqParecer) {
                            abrirArquivoLocal(arqParecer);
                        } else if (onlineUrl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                            // Mesmo plano B do CV congelado: sem cópia local, busca na origem
                            // e guarda, para as próximas aberturas funcionarem offline.
                            const rotulo = btn.textContent;
                            btn.textContent = '⏳ Carregando parecer...';
                            let res = null;
                            try {
                                res = await new Promise((resolve) => {
                                    chrome.runtime.sendMessage({ action: 'fetch_url', url: onlineUrl }, (r) => resolve(r));
                                });
                            } catch (fetchErr) {
                                console.warn('[dbTools] Falha no fetch on-the-fly do parecer:', fetchErr);
                            }
                            btn.textContent = rotulo;

                            if (res && res.success && res.text) {
                                rev.html = res.text;
                                try {
                                    await this.saveProcBlobs(parentGroupData.processId, { ['review_' + idx]: res.text });
                                } catch (saveErr) {
                                    console.warn('[dbTools] Falha ao guardar o parecer:', saveErr);
                                }
                                abrirHtml(res.text);
                            } else {
                                this.showAlert(`📂 Não há cópia deste Parecer Ad-Hoc no banco e não foi possível buscá-lo na origem.\n\nO arquivo salvo está em:\nDownloads/${localFolder}/${offlineFilename}`, newTab);
                            }
                        } else {
                            this.showAlert(`📂 Cópia do Parecer Ad-Hoc salvo na pasta de backup local:\nDownloads/${localFolder}/${offlineFilename}`, newTab);
                        }
                    });
                }
            });
        }

        // 4. Attachments Buttons
        if (parentGroupData && Array.isArray(parentGroupData.attachments)) {
            parentGroupData.attachments.forEach((att, idx) => {
                const btn = doc.getElementById(`btn-doc-anexo-${idx + 1}`);
                if (btn) {
                    btn.addEventListener('click', async (e) => {
                        e.preventDefault();
                        await hydrateProcBlobs();
                        const mode = getDocSourceMode();
                        const onlineUrl = att.url || '';
                        const offlineFilename = btn.getAttribute('data-offline-label')?.replace(/^[^\s]+\s*/, '') || `anexo_${idx + 1}.pdf`;

                        if (mode === 'online' && onlineUrl) {
                            newTab.open(onlineUrl, '_blank');
                        } else {
                            // Backup local mode
                            let mimeType = 'application/pdf';
                            const lowerUrl = (onlineUrl || offlineFilename).toLowerCase();
                            if (lowerUrl.includes('.zip')) mimeType = 'application/zip';
                            else if (lowerUrl.includes('.doc')) mimeType = 'application/msword';
                            else if (lowerUrl.includes('.docx')) mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
                            else if (lowerUrl.includes('.png')) mimeType = 'image/png';
                            else if (lowerUrl.includes('.jpg') || lowerUrl.includes('.jpeg')) mimeType = 'image/jpeg';

                            // 1. Try saved base64 in att.data or att.base64
                            const b64Data = att.data || att.base64;
                            if (b64Data) {
                                try {
                                    const blob = base64ToBlob(b64Data, mimeType);
                                    const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                                    newTab.open(blobUrl, '_blank');
                                    return;
                                } catch (err) {
                                    console.warn("[dbTools] Erro ao abrir anexo base64:", err);
                                }
                            }

                            // 2. Try saved HTML content if att is HTML
                            if (att.htmlContent || att.content) {
                                const htmlText = att.htmlContent || att.content;
                                const blob = new Blob([htmlText], { type: 'text/html;charset=utf-8' });
                                const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                                newTab.open(blobUrl, '_blank');
                                return;
                            }

                            // 3. Pasta piccData sincronizada
                            const arqAnexo = await lerDaPasta(offlineFilename);
                            if (arqAnexo) { abrirArquivoLocal(arqAnexo); return; }

                            // 4. Try fetching ArrayBuffer on-the-fly via background worker
                            if (onlineUrl && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
                                try {
                                    btn.textContent = '⏳ Carregando Anexo...';
                                    const res = await new Promise((resolve) => {
                                        chrome.runtime.sendMessage({ action: 'fetch_arraybuffer', url: onlineUrl }, (r) => resolve(r));
                                    });
                                    btn.textContent = (mode === 'offline') ? btn.getAttribute('data-offline-label') : btn.getAttribute('data-online-label');

                                    if (res && res.success && res.base64) {
                                        att.data = res.base64;
                                        if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                                            await window.JCRDBTools.saveCVs([parentGroupData]);
                                        }
                                        const blob = base64ToBlob(res.base64, mimeType);
                                        const blobUrl = newTab.URL ? newTab.URL.createObjectURL(blob) : URL.createObjectURL(blob);
                                        newTab.open(blobUrl, '_blank');
                                        return;
                                    }
                                } catch (fetchErr) {
                                    console.warn("[dbTools] Falha no fetch on-the-fly do anexo:", fetchErr);
                                }
                            }

                            // 4. Fallback: Display complete local folder path notice
                            this.showAlert(`📂 O arquivo de anexo local está salvo na sua pasta de Downloads:\n\nDownloads/${localFolder}/${offlineFilename}`, newTab);
                        }
                    });
                }
            });
        }

        const btnBack = doc.getElementById('btn-back-db');
        if (btnBack) {
            btnBack.addEventListener('click', () => {
                if (parentGroupData && (parentGroupData.processId || parentGroupData.isProcesso)) {
                    this.renderProcessReport(parentGroupData, newTab, sortedDb);
                } else if (parentGroupData) {
                    this.renderCVReport(parentGroupData, newTab);
                } else {
                    this.viewDB(newTab);
                }
            });
        }

        // Anterior/Proxima do relatorio de proposta. Navega pela mesma lista que gerou
        // os botoes (tabela completa ou selecao), preservando-a nas telas seguintes.
        const navegarProposta = (btn) => {
            if (!btn || !Array.isArray(sortedDb)) return;
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.getAttribute('data-navidx'), 10);
                const destino = isNaN(idx) ? null : sortedDb[idx];
                if (destino) this.renderProcessReport(destino, newTab, sortedDb);
            });
        };
        navegarProposta(doc.getElementById('btn-prev-proc'));
        navegarProposta(doc.getElementById('btn-next-proc'));

        // Prioridade escolhida no cabecalho do relatorio. Grava no mesmo campo que a
        // coluna Prioridade da tabela; como parentGroupData e o proprio objeto da
        // lista, a tabela ja volta com o valor novo sem precisar reler o banco.
        // Botao "abrir" dentro do bloco Pareceres Ad-Hoc: aciona o botao correspondente
        // do card de documentos, herdando dele toda a cadeia de decisao (on-line, copia
        // no banco, pasta sincronizada, busca na origem). preventDefault/stopPropagation
        // porque o botao mora dentro do <summary> e o clique colapsaria a secao.
        doc.querySelectorAll('.btn-abrir-parecer').forEach(btnAbrir => {
            btnAbrir.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const i = parseInt(btnAbrir.getAttribute('data-parecer-idx'), 10);
                const alvo = isNaN(i) ? null : doc.getElementById('btn-doc-parecer-' + (i + 1));
                if (alvo) alvo.click();
            });
        });




        const prioSelect = doc.getElementById('proc-priority-select');
        const prioStatus = doc.getElementById('proc-priority-status');
        if (prioSelect && parentGroupData) {
            prioSelect.addEventListener('change', async () => {
                parentGroupData.prioridade = prioSelect.value;
                if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                    await window.JCRDBTools.saveCVs([parentGroupData]);
                }
                if (prioStatus) {
                    prioStatus.style.display = 'inline-block';
                    setTimeout(() => { prioStatus.style.display = 'none'; }, 2000);
                }
            });
        }

        const btnPrev = doc.getElementById('btn-prev-cv');
        if (btnPrev) {
            btnPrev.addEventListener('click', () => {
                const nextCvData = sortedDb[parseInt(btnPrev.getAttribute('data-idx'), 10)];
                if (nextCvData) this.renderCVReport(nextCvData, newTab, sortedDb, parentGroupData);
            });
        }

        const btnNext = doc.getElementById('btn-next-cv');
        if (btnNext) {
            btnNext.addEventListener('click', () => {
                const nextCvData = sortedDb[parseInt(btnNext.getAttribute('data-idx'), 10)];
                if (nextCvData) this.renderCVReport(nextCvData, newTab, sortedDb, parentGroupData);
            });
        }

        // Membros do Grupo: o corpo da tabela e refeito ao mudar o periodo, sem
        // remontar o relatorio. O clique no 📊 e delegado ao container porque os
        // botoes sao recriados a cada atualizacao.
        const membrosContainer = doc.getElementById('membros-container');
        if (membrosContainer && cvData.groupMembers) {
            const periodoMembros = this._ligarSeletorPeriodo(doc, 'inp-membros-anos', currentYear, () => gerarTabelaMembros());
            const anosMembros = () => periodoMembros().valor;
            const gerarTabelaMembros = () => {
                const p = periodoMembros();
                state.membrosAnos = p.anos;
                state.membrosCarreira = p.carreira;
                membrosContainer.innerHTML = this._tabelaMembrosHTML(
                    cvData.groupMembers, p.valor, currentYear, state.highJcr, state.lowJcr, state.membrosOrdem);
            };
            gerarTabelaMembros();


            const btnMembrosXlsx = doc.getElementById('btn-membros-xlsx');
            if (btnMembrosXlsx) btnMembrosXlsx.addEventListener('click', () => {
                const anos = anosMembros();
                const linhas = this._planilhaMembros(cvData.groupMembers, anos, currentYear, state.highJcr, state.lowJcr, state.membrosOrdem);
                const cols = this._colunasMembros(state.highJcr, state.lowJcr);
                const col = (i) => String.fromCharCode(65 + i); // a tabela tem menos de 26 colunas
                const bytes = window.JCRReportUtils.planilhaXlsx(linhas, {
                    nomeAba: 'Membros',
                    cabecalho: 2,
                    larguras: cols.map(c => c.chave === 'nome' ? 40 : 12).concat([32]),
                    mesclas: this._gruposColunasMembros(cols, anos, currentYear)
                        .filter(g => g.span > 1 && g.rotulo)
                        .map(g => `${col(g.inicio)}1:${col(g.inicio + g.span - 1)}1`)
                });
                const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                const url = URL.createObjectURL(blob);
                const nomeGrupo = String(cvData.name || 'grupo')
                    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
                const a = doc.createElement('a');
                a.href = url;
                a.download = `membros_${nomeGrupo || 'grupo'}_${anos > 0 ? anos + 'anos' : 'carreira'}.xlsx`;
                doc.body.appendChild(a);
                a.click();
                doc.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            });

            const sortedGroupMembers = [...cvData.groupMembers].sort((a, b) => (a.name || '').localeCompare(b.name || ''));
            membrosContainer.addEventListener('click', (e) => {
                // clique num cabecalho: mesma coluna inverte, coluna nova usa a ordem padrao
                const cab = e.target.closest && e.target.closest('th[data-membros-ordem]');
                if (cab) {
                    const chave = cab.getAttribute('data-membros-ordem');
                    const atual = state.membrosOrdem || { chave: 'nome', dir: 1 };
                    if (atual.chave === chave) {
                        state.membrosOrdem = { chave, dir: -atual.dir };
                    } else {
                        const c = this._colunasMembros(state.highJcr, state.lowJcr).find(x => x.chave === chave);
                        state.membrosOrdem = { chave, dir: this._direcaoPadraoMembros(c && c.tipo) };
                    }
                    gerarTabelaMembros();
                    return;
                }
                const btn = e.target.closest && e.target.closest('.btn-view-member-report');
                if (!btn) return;
                const name = btn.getAttribute('data-name');
                if (!name) return;
                const memberData = sortedGroupMembers.find(cv =>
                    this._mesmoRegistro(cv, name, btn.getAttribute('data-lattesid'), ''));
                if (memberData) {
                    this.renderCVReport(memberData, newTab, sortedGroupMembers, cvData);
                }
            });
        }

        // Checkboxes to include/exclude CVs from consolidated proposal report
        const chkIncludeCvs = doc.querySelectorAll('.chk-include-cv');
        if (chkIncludeCvs.length > 0 && parentGroupData) {
            chkIncludeCvs.forEach(chk => {
                chk.addEventListener('change', async (e) => {
                    const memberKey = e.target.getAttribute('data-member-key');
                    const memberName = e.target.getAttribute('data-member-name');

                    if (!Array.isArray(parentGroupData.excludedCvKeys)) {
                        parentGroupData.excludedCvKeys = [];
                    }

                    if (!e.target.checked) {
                        if (memberKey && !parentGroupData.excludedCvKeys.includes(memberKey)) {
                            parentGroupData.excludedCvKeys.push(memberKey);
                        }
                        if (memberName && !parentGroupData.excludedCvKeys.includes(memberName)) {
                            parentGroupData.excludedCvKeys.push(memberName);
                        }
                    } else {
                        parentGroupData.excludedCvKeys = parentGroupData.excludedCvKeys.filter(k => k !== memberKey && k !== memberName);
                    }

                    if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                        await window.JCRDBTools.saveCVs([parentGroupData]);
                    }

                    this.renderProcessReport(parentGroupData, newTab, sortedDb);
                });
            });
        }


        // ---- Acoes em lote do cabecalho da coluna DB/Usar --------------------------
        // Marcar/desmarcar a equipe inteira uma linha de cada vez remontava o relatorio
        // a cada clique. Estas tres acoes trabalham sobre as linhas da tabela, que
        // carregam nos data-* tudo o que e preciso saber (chave, coordenador, se o CV
        // ja esta no banco e o endereco no Lattes).
        if (parentGroupData) {
            const linhasMembro = () => Array.from(doc.querySelectorAll('tr.linha-membro'));

            // manterNoConsolidado: recebe a linha e diz se o membro fica incluido.
            const aplicarSelecaoCvs = async (manterNoConsolidado) => {
                const excluidas = [];
                linhasMembro().forEach(tr => {
                    if (manterNoConsolidado(tr)) return;
                    const chave = tr.getAttribute('data-member-key');
                    const nome = tr.getAttribute('data-member-name');
                    if (chave) excluidas.push(chave);
                    if (nome && nome !== chave) excluidas.push(nome);
                });
                parentGroupData.excludedCvKeys = excluidas;
                try {
                    await this.saveCVs([parentGroupData]);
                } catch (e) {
                    console.warn('[dbTools] Falha ao guardar a seleção de CVs:', e);
                }
                this.renderProcessReport(parentGroupData, newTab, sortedDb);
            };

            const btnSelEquipe = doc.getElementById('btn-sel-equipe-cv');
            if (btnSelEquipe) {
                btnSelEquipe.addEventListener('click', () => aplicarSelecaoCvs(() => true));
            }

            const btnSelCoord = doc.getElementById('btn-sel-coord-cv');
            if (btnSelCoord) {
                btnSelCoord.addEventListener('click', () =>
                    aplicarSelecaoCvs(tr => tr.getAttribute('data-coordenador') === '1'));
            }

            // Abre os CVs que faltam no banco para o usuario passar por eles no Lattes e
            // depois usar "Atualizar Relatorio". So doutores: o consolidado nao usa CV de
            // aluno nem de tecnico, entao abri-los seria trabalho jogado fora. Abrir
            // varias janelas de uma vez so passa pelo bloqueador porque parte de um
            // clique; ainda assim confirmamos quando sao muitas.
            const btnAbrirCvs = doc.getElementById('btn-abrir-cvs-pendentes');
            if (btnAbrirCvs) {
                btnAbrirCvs.addEventListener('click', () => {
                    const faltantes = linhasMembro().filter(tr =>
                        tr.getAttribute('data-tem-cv') !== '1' && tr.getAttribute('data-doutor') === '1');
                    const pendentes = faltantes
                        .map(tr => ({
                            nome: tr.getAttribute('data-member-name') || '',
                            url: tr.getAttribute('data-lattes-url') || ''
                        }))
                        .filter(m => m.url && m.url !== '#');

                    const avisar = (msg) => {
                        if (newTab && typeof newTab.alert === 'function') newTab.alert(msg);
                        else console.info('[dbTools]', msg);
                    };

                    // Doutor sem link do Lattes e comum entre visitantes: avisamos em vez
                    // de simplesmente nao abrir nada.
                    const semLink = faltantes.length - pendentes.length;

                    if (pendentes.length === 0) {
                        avisar(semLink > 0
                            ? `Os ${semLink} doutor(es) fora do banco não têm link do Lattes cadastrado. Edite o membro (✏️) para informar o ID.`
                            : 'Todos os CVs dos doutores da equipe já estão no banco de dados.');
                        return;
                    }

                    if (pendentes.length > 5) {
                        const confirmar = (newTab && typeof newTab.confirm === 'function') ? newTab.confirm : null;
                        if (confirmar && !confirmar.call(newTab, `Abrir ${pendentes.length} currículos em janelas separadas?`)) return;
                    }

                    pendentes.forEach(m => {
                        try {
                            newTab.open(m.url, '_blank');
                        } catch (e) {
                            console.warn('[dbTools] Falha ao abrir o CV de', m.nome, e);
                        }
                    });

                    if (semLink > 0) {
                        avisar(`${pendentes.length} currículo(s) aberto(s). Outro(s) ${semLink} doutor(es) fora do banco não têm link do Lattes cadastrado.`);
                    }
                });
            }
        }

        // ---- Edicao manual da equipe da proposta -----------------------------------
        // O PDF vem em formatos diferentes e a extracao as vezes junta, perde ou inventa
        // membros. Estes controles corrigem a lista sem precisar reprocessar a proposta.
        const memberEditor = doc.getElementById('member-editor-backdrop');
        if (memberEditor && parentGroupData) {
            const campo = (nome) => doc.getElementById('member-editor-' + nome);
            const tituloEl = doc.getElementById('member-editor-title');
            const dicaEl = doc.getElementById('member-editor-hint');
            const erroEl = doc.getElementById('member-editor-error');

            // srcIdx: -1 proponente, >= 0 posicao em teamMembers, null inclusao
            let srcIdxAtual = null;

            const fecharEditor = () => {
                memberEditor.style.display = 'none';
                srcIdxAtual = null;
            };

            const abrirEditor = (dados, srcIdx) => {
                srcIdxAtual = srcIdx;
                const ehProponente = srcIdx === -1;
                tituloEl.textContent = srcIdx === null ? 'Adicionar membro' : 'Editar membro';
                dicaEl.textContent = ehProponente
                    ? 'Este é o proponente: mudar o nome também muda o nome da pasta local da proposta.'
                    : 'Os campos correspondem às colunas da tabela de equipe do PDF da proposta.';
                campo('name').value = dados.name || '';
                campo('role').value = ehProponente ? 'Proponente / Coordenador' : (dados.role || '');
                campo('role').disabled = ehProponente;
                campo('formacao').value = dados.formacao || '';
                campo('bolsa').value = (dados.bolsa && dados.bolsa !== '-') ? dados.bolsa : '';
                campo('inst').value = (dados.inst && dados.inst !== '-') ? dados.inst : '';
                campo('lattes').value = dados.lattes || '';
                erroEl.style.display = 'none';
                memberEditor.style.display = 'flex';
                campo('name').focus();
            };

            const persistir = async () => {
                if (typeof window !== 'undefined' && window.JCRDBTools && typeof window.JCRDBTools.saveCVs === 'function') {
                    await window.JCRDBTools.saveCVs([parentGroupData]);
                }
                fecharEditor();
                this.renderProcessReport(parentGroupData, newTab, sortedDb);
            };

            const salvar = async () => {
                const nome = campo('name').value.trim();
                if (!nome) {
                    erroEl.textContent = 'Informe o nome do membro.';
                    erroEl.style.display = 'block';
                    return;
                }
                const lattes = campo('lattes').value.replace(/[^0-9]/g, '');
                if (lattes && lattes.length !== 16) {
                    erroEl.textContent = 'O ID Lattes deve ter 16 dígitos (ou ficar vazio).';
                    erroEl.style.display = 'block';
                    return;
                }
                const jaExiste = (alvo) => {
                    const chave = alvo.toLowerCase();
                    const prop = parentGroupData.proponente || {};
                    if ((prop.name || parentGroupData.name || '').toLowerCase() === chave) return true;
                    return (parentGroupData.teamMembers || []).some((m, i) =>
                        i !== srcIdxAtual && m && (m.name || '').toLowerCase() === chave);
                };
                if (srcIdxAtual !== -1 && jaExiste(nome)) {
                    erroEl.textContent = 'Já existe um membro com esse nome nesta proposta.';
                    erroEl.style.display = 'block';
                    return;
                }
                // O ID Lattes identifica o membro: dois membros da equipe com o mesmo ID
                // seriam a mesma pessoa duas vezes. Melhor recusar do que juntar sem
                // perguntar. O proponente fica de fora: o PDF costuma lista-lo tambem na
                // tabela da equipe, com o mesmo ID, e isso e esperado.
                if (lattes && srcIdxAtual !== -1) {
                    const outro = ((parentGroupData.teamMembers || []).find((m, i) =>
                        i !== srcIdxAtual && m && this._idLattesValido(m.lattesId) === lattes) || {}).name;
                    if (outro) {
                        erroEl.textContent = `Este ID Lattes já é de "${outro}" nesta proposta. Remova um dos dois membros.`;
                        erroEl.style.display = 'block';
                        return;
                    }
                }

                // como o membro estava antes da edicao (null numa inclusao)
                const anterior = srcIdxAtual === -1 ? (parentGroupData.proponente || {})
                    : (srcIdxAtual === null ? null : (parentGroupData.teamMembers || [])[srcIdxAtual]);
                const idAnterior = anterior ? this._idLattesValido(anterior.lattesId || (srcIdxAtual === -1 ? parentGroupData.lattesId : '')) : '';
                const nomeAnterior = anterior ? (anterior.name || '') : '';

                const formacao = campo('formacao').value.trim();
                const bolsa = campo('bolsa').value.trim() || '-';
                const instituicao = campo('inst').value.trim() || '-';
                const cvLink = lattes ? ('http://lattes.cnpq.br/' + lattes) : '';

                if (srcIdxAtual === -1) {
                    if (!parentGroupData.proponente) parentGroupData.proponente = {};
                    const propAtual = parentGroupData.proponente;
                    propAtual.name = nome;
                    propAtual.formacao = formacao;
                    propAtual.bolsa = bolsa;
                    propAtual.instituicao = instituicao;
                    propAtual.lattesId = lattes;
                    propAtual.cvLink = cvLink;
                    propAtual.editado = true;   // reimportar nao sobrescreve
                    parentGroupData.lattesId = lattes;
                } else {
                    if (!Array.isArray(parentGroupData.teamMembers)) parentGroupData.teamMembers = [];
                    const dados = {
                        name: nome,
                        categoria: campo('role').value.trim() || 'Membro da Equipe',
                        formacao: formacao,
                        bolsa: bolsa,
                        instituicao: instituicao,
                        lattesId: lattes,
                        cvLink: cvLink
                    };
                    if (srcIdxAtual === null) {
                        // manual: true marca o que foi inserido a mao, para diferenciar
                        // do que veio da extracao do PDF
                        parentGroupData.teamMembers.push(Object.assign({ manual: true }, dados));
                    } else if (parentGroupData.teamMembers[srcIdxAtual]) {
                        // editado: true faz esta versao vencer numa reimportacao
                        parentGroupData.teamMembers[srcIdxAtual] =
                            Object.assign({}, parentGroupData.teamMembers[srcIdxAtual], dados, { editado: true });
                    }
                }

                // ID Lattes novo: passa a ser o identificador do membro. As copias de CV
                // dele (a que ja existe com esse ID e as sem ID com o nome dele) viram uma
                // so, a versao mais nova; o CV guardado na proposta e a marca de "fora do
                // consolidado" acompanham.
                if (lattes && lattes !== idAnterior) {
                    const nomes = [nomeAnterior, nome].filter(Boolean);
                    try {
                        const r = await this.unificarCvPorLattesId(nomes, lattes);
                        await this._migrarMembroParaLattesId(parentGroupData, nomes, idAnterior, lattes);
                        if (r && r.copias > 1) this.showToast(`${r.copias} cópias do CV de ${nome} foram unificadas pelo ID Lattes.`);
                    } catch (e) {
                        console.warn('[JCRLattes] Falha ao unificar o CV pelo ID Lattes:', e);
                        this.showToast('O membro foi salvo, mas não foi possível unificar as cópias do CV: ' + e.message, '#e53935');
                    }
                }
                await persistir();
            };

            doc.getElementById('member-editor-save').addEventListener('click', salvar);
            doc.getElementById('member-editor-cancel').addEventListener('click', fecharEditor);
            memberEditor.addEventListener('click', (e) => { if (e.target === memberEditor) fecharEditor(); });
            memberEditor.addEventListener('keydown', (e) => {
                if (e.key === 'Escape') fecharEditor();
                else if (e.key === 'Enter' && e.target.tagName === 'INPUT') salvar();
            });

            const btnAddMember = doc.getElementById('btn-add-member');
            if (btnAddMember) {
                btnAddMember.addEventListener('click', (e) => {
                    // o botao mora no <summary>: sem isto o clique colapsaria a secao
                    e.preventDefault();
                    e.stopPropagation();
                    abrirEditor({}, null);
                });
            }

            doc.querySelectorAll('.btn-edit-member').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    const b = e.currentTarget;
                    abrirEditor({
                        name: b.getAttribute('data-name'),
                        role: b.getAttribute('data-role'),
                        formacao: b.getAttribute('data-formacao'),
                        bolsa: b.getAttribute('data-bolsa'),
                        inst: b.getAttribute('data-inst'),
                        lattes: b.getAttribute('data-lattes')
                    }, parseInt(b.getAttribute('data-src-idx'), 10));
                });
            });

            doc.querySelectorAll('.btn-del-member').forEach(btn => {
                btn.addEventListener('click', async (e) => {
                    const b = e.currentTarget;
                    const srcIdx = parseInt(b.getAttribute('data-src-idx'), 10);
                    const nome = b.getAttribute('data-name') || '';
                    if (isNaN(srcIdx) || srcIdx < 0) return;
                    if (!Array.isArray(parentGroupData.teamMembers) || !parentGroupData.teamMembers[srcIdx]) return;
                    if (!newTab.confirm('Remover "' + nome + '" da equipe desta proposta?')) return;

                    const removido = parentGroupData.teamMembers.splice(srcIdx, 1)[0] || {};
                    // guarda o nome apagado: sem isto, reimportar a proposta o traria de volta
                    if (!removido.manual && removido.name) {
                        if (!Array.isArray(parentGroupData.removedMembers)) parentGroupData.removedMembers = [];
                        if (!parentGroupData.removedMembers.some(n => this._chaveMembro(n) === this._chaveMembro(removido.name))) {
                            parentGroupData.removedMembers.push(removido.name);
                        }
                        // e o ID: a extracao pode trazer o mesmo membro com o nome escrito de outro jeito
                        const idRemovido = this._idLattesValido(removido.lattesId);
                        if (idRemovido && parentGroupData.removedMembers.indexOf(idRemovido) === -1) {
                            parentGroupData.removedMembers.push(idRemovido);
                        }
                    }
                    // limpa a marca de "desconsiderado no consolidado" do membro removido
                    if (Array.isArray(parentGroupData.excludedCvKeys)) {
                        const chaves = [removido.lattesId, removido.name].filter(Boolean);
                        parentGroupData.excludedCvKeys =
                            parentGroupData.excludedCvKeys.filter(k => chaves.indexOf(k) === -1);
                    }
                    await persistir();
                });
            });
        }

        const reRender = () => {
            const ids = this.IDS_OPCOES_RELATORIO;
            if (!doc.getElementById(ids.high)) return;
            state.highJcr = parseFloat(doc.getElementById('inp-high-jcr').value) || 7.0;
            state.lowJcr = parseFloat(doc.getElementById('inp-low-jcr').value) || 1.5;
            const customYearsVal = parseInt(doc.getElementById('inp-custom-years').value, 10);
            state.customYears = isNaN(customYearsVal) ? 1 : customYearsVal;
            const targetRankVal = parseInt(doc.getElementById('inp-target-author-rank')?.value, 10);
            state.targetAuthorRank = isNaN(targetRankVal) || targetRankVal < 1 ? 1 : targetRankVal;
            state.showHighJcr = doc.getElementById('chk-jcr-high').checked;
            state.showMidJcr = doc.getElementById('chk-jcr-mid').checked;
            state.showLowJcr = doc.getElementById('chk-jcr-low').checked;
            state.showNoJcr = doc.getElementById('chk-jcr-none').checked;
            state.showAuthorFirst = doc.getElementById('chk-auth-first').checked;
            state.showAuthorLast = doc.getElementById('chk-auth-last').checked;
            state.showAuthorOthers = doc.getElementById('chk-auth-others').checked;
            state.showAuthorGc = doc.getElementById('chk-auth-gc').checked;

            // As opcoes sao da extensao inteira: grava, para o CV Lattes e os proximos
            // relatorios usarem as mesmas. Os filtros so vao junto com "lembrar" ligado.
            const lembrar = doc.getElementById(ids.lembrar).checked;
            const cor = (k) => doc.getElementById(ids.cor[k]).value;
            const parcial = {
                highJcr: state.highJcr, lowJcr: state.lowJcr, customYears: state.customYears,
                targetAuthorRank: state.targetAuthorRank, lembrarFiltros: lembrar,
                colors: { high: cor('high'), mid: cor('mid'), low: cor('low'), none: cor('none') }
            };
            if (lembrar) parcial.toggles = {
                jcr: { high: state.showHighJcr, mid: state.showMidJcr, low: state.showLowJcr, none: state.showNoJcr },
                author: { first: state.showAuthorFirst, last: state.showAuthorLast, others: state.showAuthorOthers, gc: state.showAuthorGc }
            };
            this.opcoesGlobais = window.JCRReportUtils.mesclarOpcoes(this.opcoesGlobais, parcial);
            window.JCRReportUtils.salvarOpcoes(parcial);

            this.renderCVReport(cvData, newTab, sortedDb, parentGroupData);
        };

        ['inp-high-jcr', 'inp-low-jcr', 'inp-custom-years', 'inp-target-author-rank'].forEach(id => {
            const el = doc.getElementById(id);
            if (el) el.addEventListener('change', reRender);
        });

        ['chk-jcr-high', 'chk-jcr-mid', 'chk-jcr-low', 'chk-jcr-none',
         'chk-auth-first', 'chk-auth-last', 'chk-auth-others', 'chk-auth-gc',
         'inp-cor-high', 'inp-cor-mid', 'inp-cor-low', 'inp-cor-none', 'rep-opcoes-lembrar'].forEach(id => {
            const chkEl = doc.getElementById(id);
            if (chkEl) chkEl.addEventListener('change', reRender);
        });
        window.JCRReportUtils.ligarDialogoOpcoes(doc, this.IDS_OPCOES_RELATORIO);

        // Impede que cliques nos controles dentro do cabeçalho colapsável o abram/fechem
        // (antes era onclick="event.stopPropagation()" inline, bloqueado pela CSP em db.html)
        doc.querySelectorAll('.jcr-stop-propagation').forEach(el => {
            el.addEventListener('click', (e) => e.stopPropagation());
        });

        // Árvore de Orientações: expandir/recolher tipo e instituição.
        // Substitui os handlers inline gerados em report_utils.generateSupervisionTableHTML.
        doc.querySelectorAll('tr[data-sup-type]').forEach(row => {
            row.addEventListener('click', () => {
                const typeId = row.getAttribute('data-sup-type');
                const icon = row.querySelector('.type-icon');
                const isExpanding = icon && icon.textContent === '▶';
                if (isExpanding) {
                    doc.querySelectorAll(`.child-of-${typeId}`).forEach(el => el.style.display = 'table-row');
                } else {
                    doc.querySelectorAll(`.child-of-${typeId}, .child-of-${typeId}-all`).forEach(el => el.style.display = 'none');
                    doc.querySelectorAll(`.child-of-${typeId} .inst-icon`).forEach(ic => ic.textContent = '▶');
                }
                if (icon) icon.textContent = isExpanding ? '▼' : '▶';
            });
        });

        doc.querySelectorAll('tr[data-sup-inst]').forEach(row => {
            row.addEventListener('click', () => {
                const instId = row.getAttribute('data-sup-inst');
                doc.querySelectorAll(`.child-of-${instId}`).forEach(el => {
                    el.style.display = el.style.display === 'none' ? 'table-row' : 'none';
                });
                const icon = row.querySelector('.inst-icon');
                if (icon) icon.textContent = icon.textContent === '▶' ? '▼' : '▶';
            });
        });

        // Add collapsible functionality
        // Cada bloco recebe uma chave derivada do seu titulo e grava o estado ao alternar.
        // O estado e global (nao por proposta/CV): o proximo relatorio abre igual.
        if (!this.reportCollapsed) this.reportCollapsed = {};
        doc.querySelectorAll('.collapsible-header').forEach(header => {
            const tituloEl = header.querySelector('h3');
            const chave = this._chaveColapso(tituloEl ? tituloEl.textContent : '');
            if (chave) header.setAttribute('data-collapse-key', chave);

            header.addEventListener('click', () => {
                const content = header.nextElementSibling;
                const icon = header.querySelector('.toggle-icon');
                const isHidden = content.style.display === 'none';
                
                content.style.display = isHidden ? '' : 'none';
                icon.innerText = isHidden ? '[-]' : '[+]';

                if (chave) {
                    this.reportCollapsed[chave] = !isHidden;   // acabou de recolher?
                    this.saveSettings();
                }

                // If it's a section with tables/graphs, this might help with layout if needed
                if (isHidden) {
                    // Trigger a resize if there were any dynamic layout elements
                    newTab.dispatchEvent(new Event('resize'));
                }
            });
        });

        // Blocos em <details> (Equipe da Proposta, Anotacoes) seguem a mesma memoria.
        doc.querySelectorAll('details[data-collapse-key]').forEach(det => {
            const chave = det.getAttribute('data-collapse-key');
            const salvo = this.reportCollapsed[chave];
            // aplica ANTES de ouvir o toggle: mudar det.open dispara o proprio evento
            if (salvo !== undefined) det.open = (salvo !== true);
            det.addEventListener('toggle', () => {
                const recolhido = !det.open;
                // o toggle e assincrono: o det.open acima tambem cai aqui. Sem esta
                // comparacao, cada render gravaria de novo o mesmo estado.
                if (this.reportCollapsed[chave] === recolhido) return;
                this.reportCollapsed[chave] = recolhido;
                this.saveSettings();
            });
        });

        // Caixas com rolagem do fim do relatorio (membros, listas): redimensionaveis na
        // vertical pelo canto inferior direito. O max-height de 500px so vale enquanto o
        // usuario nao mexe — com ele, o resize nao passaria de 500px. Ao pegar o canto,
        // a altura atual vira altura fixa e o teto sai. A altura escolhida fica no
        // estado da aba e volta quando o relatorio e remontado (filtros, periodo).
        if (!state.alturaCaixas) state.alturaCaixas = {};
        doc.querySelectorAll('.jcr-redimensionavel').forEach(caixa => {
            const fixar = (altura) => {
                caixa.style.boxSizing = 'border-box';
                caixa.style.maxHeight = 'none';
                caixa.style.height = altura + 'px';
            };
            if (caixa.id && state.alturaCaixas[caixa.id]) fixar(state.alturaCaixas[caixa.id]);
            caixa.addEventListener('pointerdown', (e) => {
                const r = caixa.getBoundingClientRect();
                if (e.clientX < r.right - 18 || e.clientY < r.bottom - 18) return;   // fora do canto
                fixar(caixa.offsetHeight);
                const soltar = () => {
                    doc.removeEventListener('pointerup', soltar);
                    if (caixa.id) state.alturaCaixas[caixa.id] = caixa.offsetHeight;
                };
                doc.addEventListener('pointerup', soltar);
            });
        });

        // Matriz de coautoria: montada sob demanda, como a Lista de Publicacoes, para o
        // filtro de anos refazer a conta sem remontar o relatorio.
        const headerCoautoria = doc.getElementById('header-coautoria');
        const contentCoautoria = doc.getElementById('content-coautoria');
        const coautoriaContainer = doc.getElementById('coautoria-container');
        let coautoriaGerada = false;
        const periodoCoautoria = this._ligarSeletorPeriodo(doc, 'inp-coautoria-anos', currentYear,
            () => { gerarMatrizCoautoria(); this._abrirSecao(contentCoautoria, headerCoautoria); });

        const gerarMatrizCoautoria = () => {
            if (!coautoriaContainer) return;
            const p = periodoCoautoria();
            const anos = p.valor;
            state.coautoriaAnos = p.anos;
            state.coautoriaCarreira = p.carreira;

            // categoria e titulacao so existem quando o relatorio e de uma proposta
            const fichas = [];
            if (parentGroupData) {
                const prop = parentGroupData.proponente;
                if (prop && prop.name) {
                    fichas.push({ name: prop.name, lattesId: parentGroupData.lattesId || prop.lattesId || '', role: 'Proponente', formacao: prop.formacao || '', instituicao: prop.instituicao || '' });
                }
                (Array.isArray(parentGroupData.teamMembers) ? parentGroupData.teamMembers : []).forEach(tm => {
                    if (tm && tm.name) fichas.push({ name: tm.name, lattesId: tm.lattesId || '', role: tm.categoria || tm.role || '', formacao: tm.formacao || '', instituicao: tm.instituicao || '' });
                });
            }

            ultimaMatriz = this._matrizCoautoria(cvData.groupMembers, fichas, anos, currentYear);
            ultimaMatriz.anos = anos;
            coautoriaGerada = true;
            desenharMatrizCoautoria();
        };

        // Ordem manual (setas ao lado do nome): guardada no estado da aba pela chave de
        // cada pesquisador, para sobreviver a troca do periodo. Quem nao
        // estiver na ordem salva (CV novo no consolidado) vai para o fim, na ordem
        // automatica.
        let ultimaMatriz = null;
        const ordemManualDe = (gente) => {
            const salva = Array.isArray(state.coautoriaOrdem) ? state.coautoriaOrdem : null;
            const idx = gente.map((_, i) => i);
            if (!salva || salva.length === 0) return idx;
            const pos = new Map(salva.map((k, p) => [k, p]));
            return idx.sort((a, b) => {
                const pa = pos.has(gente[a].chave) ? pos.get(gente[a].chave) : Infinity;
                const pb = pos.has(gente[b].chave) ? pos.get(gente[b].chave) : Infinity;
                return pa !== pb ? pa - pb : a - b;
            });
        };

        const desenharMatrizCoautoria = () => {
            if (!coautoriaContainer || !ultimaMatriz) return;
            const r = ultimaMatriz, anos = r.anos;
            const ordem = ordemManualDe(r.gente);
            const manual = Array.isArray(state.coautoriaOrdem) && state.coautoriaOrdem.length > 0;
            // o traco de grupo acompanha a ordem exibida: separa vizinhos de grupos diferentes
            const gente = ordem.map((idx, pos) => Object.assign({}, r.gente[idx], {
                primeiroDoGrupo: pos > 0 && r.gente[idx].grupo !== r.gente[ordem[pos - 1]].grupo
            }));
            const m = ordem.map(i => ordem.map(j => r.m[i][j]));
            const n = gente.length;

            if (n < 2) {
                coautoriaContainer.innerHTML = '<div style="color: #777; text-align: center; padding: 10px;">São necessários ao menos dois currículos no consolidado (fora técnicos e alunos) para montar a matriz.</div>';
                return;
            }

            const periodo = window.JCRReportUtils.descricaoPeriodo(anos, currentYear).toLowerCase();
            const totalPares = (n * (n - 1)) / 2;

            // A instituicao vem da ficha da equipe da proposta (piccTools). Na matriz feita
            // do banco de CVs ninguem a tem, e a coluna nao aparece; no lugar fica uma
            // coluna vazia que so absorve a largura que sobra.
            const temInstituicao = gente.some(g => g.instituicao);
            // So a equipe de uma proposta tem coordenador; na matriz do banco de CVs a
            // legenda nao fala dele.
            const temCoordenador = gente.some(g => g.coordenador);

            // realce do coordenador: linha e coluna dele, para o cruzamento ficar obvio
            const FUNDO_COORD = '#FFF8E1';
            const cabecalho = gente.map((g, i) => `
                <th style="padding: 4px 6px; text-align: center; font-size: 0.8em; border-left: 1px solid #E3F2FD; color: #0D47A1;${g.coordenador ? ` background: ${FUNDO_COORD};` : ''}" title="${this._esc(g.nome)}${g.coordenador ? ' (coordenador)' : ''}">${i + 1}</th>`).join('');

            const linhas = gente.map((g, i) => {
                const total = m[i].reduce((s, v) => s + v, 0);
                const celulas = gente.map((outro, j) => {
                    // linha vertical em toda celula: sem ela o olho perde a coluna no meio
                    // da matriz e deixa de associar o valor ao numero do cabecalho
                    const grade = 'border-left: 1px solid #E3F2FD;';
                    // a coluna do coordenador so recebe o fundo quando a celula esta vazia:
                    // com valor, a intensidade da cor e que precisa ser lida
                    const fundoColuna = (outro.coordenador && !m[i][j]) ? ` background: ${FUNDO_COORD};` : '';
                    if (i === j) return `<td style="padding: 4px 6px; text-align: center; ${grade} background: #FAFAFA; color: #BDBDBD;">—</td>`;
                    const v = m[i][j];
                    if (!v) return `<td style="padding: 4px 6px; text-align: center; ${grade} color: #E0E0E0;${fundoColuna}">·</td>`;
                    const alpha = (0.15 + 0.6 * (v / (r.maior || 1))).toFixed(2);
                    return `<td style="padding: 4px 6px; text-align: center; ${grade} font-weight: bold; color: #0D47A1; background: rgba(21,101,192,${alpha});" title="${this._esc(g.nome)} e ${this._esc(outro.nome)}: ${v} artigo(s) em comum">${v}</td>`;
                }).join('');
                const selo = g.coordenador
                    ? '<span style="background: #FFE082; color: #E65100; border: 1px solid #FFCC80; font-weight: bold; padding: 0 6px; border-radius: 10px; font-size: 0.72em; margin-right: 6px;" title="Proponente / coordenador da proposta">coord.</span>'
                    : '';
                // traco grosso onde comeca outro grupo de colaboracao
                const separaGrupo = g.primeiroDoGrupo ? ' border-top: 2px solid #90CAF9;' : '';
                const seta = (dir, simbolo, titulo, inativa) => inativa
                    ? `<span style="display: inline-block; width: 14px; color: #E0E0E0; text-align: center;">${simbolo}</span>`
                    : `<button type="button" data-coaut-mover="${i}" data-coaut-dir="${dir}" title="${titulo}" style="width: 14px; padding: 0; border: none; background: none; cursor: pointer; color: #1565C0; font-size: 0.9em; line-height: 1;">${simbolo}</button>`;
                const setas = `<span class="no-print" style="margin-right: 4px;">${seta(-1, '▲', 'Subir na matriz', i === 0)}${seta(1, '▼', 'Descer na matriz', i === n - 1)}</span>`;
                return `
                    <tr style="border-bottom: 1px solid #f0f0f0;${separaGrupo}${g.coordenador ? ` background: ${FUNDO_COORD};` : ''}">
                        <td style="padding: 4px 8px; text-align: right; color: #0D47A1; font-weight: bold;">${i + 1}</td>
                        <td style="padding: 4px 8px; white-space: nowrap;${g.coordenador ? ' font-weight: bold;' : ''}">${setas}${selo}${this._esc(g.nome)}</td>
                        <td style="padding: 4px 8px; text-align: center; color: #666; font-size: 0.85em;" title="Artigos identificados no período">${g.artigos.size}</td>
                        ${celulas}
                        <td style="padding: 4px 8px; text-align: center; border-left: 2px solid #90CAF9; font-weight: bold; color: #1B5E20;">${total}</td>
                        ${temInstituicao
                            ? `<td data-coaut-resto="instituicao" style="padding: 4px 10px; border-left: 1px solid #E3F2FD; color: #555; font-size: 0.85em; max-width: 0; width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${this._esc(g.instituicao || 'Instituição não registrada na equipe')}">${g.instituicao ? this._esc(g.instituicao) : '<span style="color:#BDBDBD;">—</span>'}</td>`
                            : '<td data-coaut-resto="vazio" style="width: 100%; padding: 0;"></td>'}
                    </tr>`;
            }).join('');

            coautoriaContainer.innerHTML = `
                <div style="font-size: 0.85em; color: #777; margin-bottom: 10px;">
                    ${n} pesquisadores — ${r.pares} de ${totalPares} pares com artigo em comum (${periodo})${r.grupos > 1 ? `, em <strong>${r.grupos}</strong> grupos de colaboração` : ''}.
                    ${manual
                        ? 'As linhas estão na ordem definida à mão pelas setas; o traço horizontal separa vizinhos de grupos de colaboração diferentes. <button type="button" id="btn-coautoria-ordem-auto" class="no-print" style="padding: 0 6px; cursor: pointer; border-radius: 3px; border: 1px solid #ccc; background: #fff; font-size: 0.95em;">Restaurar ordem automática</button>'
                        : 'As linhas estão agrupadas por colaboração: cada grupo reúne quem publica muito mais entre si do que com os demais, e dentro dele quem mais publica junto fica em linhas vizinhas. O traço horizontal separa um grupo do seguinte; quem não tem coautoria com ninguém vai para o fim.' + (temCoordenador ? ' O coordenador abre a matriz.' : '') + ' Use as setas ao lado do nome para reorganizar.'}
                    Contados por DOI e, na falta dele, por título e ano; o artigo sem DOI num currículo é reconhecido quando um coautor o informa com o mesmo título e ano. Técnicos e alunos ficam de fora.
                    ${r.pares === 0 ? '<strong style="color:#E65100;">Nenhuma coautoria encontrada entre os currículos disponíveis.</strong>' : ''}
                    <div class="no-print" style="margin-top: 8px;"><button type="button" id="btn-coautoria-inteira" class="no-print" title="Abre a matriz numa janela sobre a página, reduzida para caber inteira na tela, sem rolagem horizontal" style="padding: 5px 14px; cursor: pointer; border-radius: 4px; border: 1px solid #1565C0; background: #1565C0; color: #fff; font-size: 1em; font-weight: bold;">⤢ Ver a matriz inteira</button></div>
                </div>
                <table id="tabela-coautoria" style="border-collapse: collapse; font-size: 0.9em; width: 100%; table-layout: auto;">
                    <thead>
                        <tr style="background: #E3F2FD; color: #0D47A1;">
                            <th style="padding: 4px 8px;">#</th>
                            <th style="padding: 4px 8px; text-align: left;">Pesquisador</th>
                            <th style="padding: 4px 8px;" title="Artigos identificados no período">Artigos</th>
                            ${cabecalho}
                            <th style="padding: 4px 8px; border-left: 2px solid #90CAF9;" title="Soma dos artigos em comum com os demais">Σ</th>
                            ${temInstituicao
                                ? '<th data-coaut-resto="instituicao" style="padding: 4px 10px; text-align: left; border-left: 1px solid #E3F2FD;">Instituição</th>'
                                : '<th data-coaut-resto="vazio" style="width: 100%; padding: 0; background: #fff;"></th>'}
                        </tr>
                    </thead>
                    <tbody>${linhas}</tbody>
                </table>`;
        };

        // Matriz inteira numa janela sobre a pagina: com muitos pesquisadores a tabela pede
        // rolagem horizontal e nao da para ver o conjunto. A janela mostra uma COPIA da
        // tabela (sem as setas de reordenar), reduzida ate caber na largura e, se der sem
        // ficar ilegivel, tambem na altura. Fecha no botao, com Esc ou clicando fora.
        const abrirMatrizInteira = () => {
            const tabela = doc.getElementById('tabela-coautoria');
            if (!tabela) return;
            const janela = doc.defaultView || window;
            const anterior = doc.getElementById('coautoria-janela');
            if (anterior) anterior.remove();

            const fundo = doc.createElement('div');
            fundo.id = 'coautoria-janela';
            fundo.className = 'no-print';
            fundo.style.cssText = 'position: fixed; inset: 0; z-index: 2147483000; background: rgba(0,0,0,0.45); display: flex; align-items: center; justify-content: center;';
            fundo.innerHTML = `
                <div style="background: #fff; border-radius: 6px; box-shadow: 0 8px 30px rgba(0,0,0,0.35); width: 98vw; height: 96vh; display: flex; flex-direction: column; overflow: hidden;">
                    <div style="display: flex; align-items: center; gap: 12px; padding: 6px 12px; border-bottom: 1px solid #E3F2FD; background: #F5FAFF; color: #0D47A1; font-family: Arial, sans-serif; font-size: 14px;">
                        <strong>Matriz de Coautoria</strong>
                        <span style="color: #777; font-size: 12px;">passe o mouse sobre um número para ver os dois nomes</span>
                        <button type="button" data-fechar="1" title="Fechar (Esc)" style="margin-left: auto; padding: 2px 10px; cursor: pointer; border-radius: 3px; border: 1px solid #ccc; background: #fff;">✕ Fechar</button>
                    </div>
                    <div data-corpo="1" style="flex: 1; min-height: 0; overflow: auto; padding: 8px;"></div>
                </div>`;
            const corpo = fundo.querySelector('[data-corpo]');
            const copia = tabela.cloneNode(true);
            copia.removeAttribute('id');
            copia.style.width = 'auto';
            copia.querySelectorAll('.no-print').forEach(el => el.remove());
            // a ultima coluna usa "largura que sobrar": a da instituicao ganha um limite
            // e a vazia (matriz do banco de CVs) sai
            copia.querySelectorAll('[data-coaut-resto="vazio"]').forEach(el => el.remove());
            copia.querySelectorAll('td[data-coaut-resto="instituicao"]').forEach(td => { td.style.maxWidth = '220px'; td.style.width = 'auto'; });
            corpo.appendChild(copia);
            doc.body.appendChild(fundo);

            const ajustar = () => {
                copia.style.zoom = '1';
                const largura = copia.offsetWidth, altura = copia.offsetHeight;
                if (!largura || !altura) return;
                const cabeL = (corpo.clientWidth - 20) / largura, cabeA = (corpo.clientHeight - 28) / altura;
                // cabe na largura sempre que possivel; na altura so se nao ficar miudo demais
                const MINIMO = 0.45;
                let z = Math.min(1, cabeL);
                if (cabeA < z && cabeA >= MINIMO) z = cabeA;
                copia.style.zoom = String(Math.max(MINIMO, z).toFixed(3));
            };
            ajustar();

            const fechar = () => {
                doc.removeEventListener('keydown', aoTeclar);
                janela.removeEventListener('resize', ajustar);
                fundo.remove();
            };
            const aoTeclar = (ev) => { if (ev.key === 'Escape') fechar(); };
            doc.addEventListener('keydown', aoTeclar);
            janela.addEventListener('resize', ajustar);
            fundo.addEventListener('click', (ev) => {
                if (ev.target === fundo || ev.target.closest('[data-fechar]')) fechar();
            });
        };

        if (coautoriaContainer) {
            coautoriaContainer.addEventListener('click', (e) => {
                if (!ultimaMatriz) return;
                if (e.target.closest('#btn-coautoria-inteira')) {
                    abrirMatrizInteira();
                    return;
                }
                if (e.target.closest('#btn-coautoria-ordem-auto')) {
                    state.coautoriaOrdem = null;
                    desenharMatrizCoautoria();
                    return;
                }
                const btn = e.target.closest('[data-coaut-mover]');
                if (!btn) return;
                const de = parseInt(btn.dataset.coautMover, 10);
                const para = de + parseInt(btn.dataset.coautDir, 10);
                const chaves = ordemManualDe(ultimaMatriz.gente).map(i => ultimaMatriz.gente[i].chave);
                if (isNaN(de) || para < 0 || para >= chaves.length) return;
                [chaves[de], chaves[para]] = [chaves[para], chaves[de]];
                // a ordem salva guarda tambem quem saiu do periodo atual, para voltar ao
                // lugar quando o periodo mudar de novo
                const anteriores = Array.isArray(state.coautoriaOrdem) ? state.coautoriaOrdem.filter(k => !chaves.includes(k)) : [];
                state.coautoriaOrdem = chaves.concat(anteriores);
                desenharMatrizCoautoria();
            });
        }

        if (headerCoautoria) {
            headerCoautoria.addEventListener('click', () => {
                if (!coautoriaGerada) gerarMatrizCoautoria();
            });
        }

        const headerPubList = doc.getElementById('header-pub-list');
        const contentPubList = doc.getElementById('content-pub-list');
        const pubContainer = doc.getElementById('pub-list-container');
        const selPubOrdem = doc.getElementById('sel-pub-list-ordem');
        const btnPubCopy = doc.getElementById('btn-pub-list-copy');
        const chkPubNumerar = doc.getElementById('chk-pub-list-numerar');
        const avisoPubCopy = doc.getElementById('pub-list-copy-aviso');

        let isPubListGenerated = false;
        const periodoPub = this._ligarSeletorPeriodo(doc, 'inp-pub-list-years', currentYear,
            () => { generatePubList(); this._abrirSecao(contentPubList, headerPubList); });
        let blocosPublicacoes = [];

        const generatePubList = () => {
            if (!pubContainer) return;
            const p = periodoPub();
            const pubYears = p.valor;
            state.pubListYears = p.anos;
            state.pubListCarreira = p.carreira;
            state.pubListOrdem = selPubOrdem ? selPubOrdem.value : 'ano';
            blocosPublicacoes = window.JCRReportUtils.publicacoesAgrupadas(
                filteredPublications, pubYears, currentYear, state.pubListOrdem);

            if (blocosPublicacoes.length === 0) {
                pubContainer.innerHTML = `<div style="padding: 10px; color: #777; text-align: center;">Nenhuma publicação encontrada neste período.</div>`;
                isPubListGenerated = true;
                return;
            }

            pubContainer.innerHTML = this._listaEmBlocosHTML(blocosPublicacoes, (pub, n) => {
                const extras = [];

                // O JCR sai colorido pela faixa, como no resto do relatório — é a única
                // parte da linha que a versão em texto não consegue levar.
                const jif = parseFloat(pub.jif) || 0;
                if (state.showPubListJcr !== false && jif > 0) {
                    const faixa = window.JCRReportUtils.faixaDeJcr(jif, state.highJcr, state.lowJcr);
                    const cor = window.JCRReportUtils.COLORS[faixa + 'Jcr'] || '#555';
                    extras.push(`<strong style="color: ${cor};">JCR: ${jif.toFixed(3)}</strong>`);
                }

                if (state.showPubListCitations !== false && ((pub.wosCitations || 0) > 0 || (pub.scopusCitations || 0) > 0)) {
                    const partes = [];
                    if (pub.wosCitations > 0) partes.push(`WoS: ${pub.wosCitations}`);
                    if (pub.scopusCitations > 0) partes.push(`Scopus: ${pub.scopusCitations}`);
                    extras.push(`Citações: ${partes.join(' / ')}`);
                }

                if (state.showPubListDoi !== false && pub.doi) {
                    const doi = this._esc(pub.doi);
                    extras.push(`DOI: <a href="https://doi.org/${doi}" target="_blank" style="color: #1565C0; text-decoration: none;">${doi}</a>`);
                }

                const extraHtml = extras.length > 0
                    ? `<div style="font-size: 0.9em; margin-top: 4px; color: #555;">${extras.join(' | ')}</div>`
                    : '';
                return `<div style="font-size: 0.95em;"><b>${n}.</b> ${this._esc(window.JCRReportUtils._referenciaLimpa(pub))}</div>${extraHtml}`;
            }, 'publicação(ões)', state.pubListReiniciar === true);

            this._ligarBlocosRecolhiveis(pubContainer);
            isPubListGenerated = true;
        };

        if (headerPubList) {
            headerPubList.addEventListener('click', () => {
                if (!isPubListGenerated) generatePubList();
            });
        }


        // Como na lista de orientações, trocar a ordem refaz a lista na hora.
        if (selPubOrdem) {
            selPubOrdem.addEventListener('change', (e) => {
                e.stopPropagation();
                generatePubList();
                contentPubList.style.display = 'block';
                headerPubList.querySelector('.toggle-icon').textContent = '[-]';
            });
        }

        // Copia a lista em texto puro, com o que as caixas de seleção deixam ver. A
        // numeração só entra se o checkbox pedir — ver _opcoesDeCopiaHTML.
        if (chkPubNumerar) {
            chkPubNumerar.addEventListener('change', () => {
                state.pubListNumerar = chkPubNumerar.checked;
            });
        }
        const chkPubReiniciar = doc.getElementById('chk-pub-list-reiniciar');
        if (chkPubReiniciar) {
            chkPubReiniciar.addEventListener('change', () => {
                state.pubListReiniciar = chkPubReiniciar.checked;
                if (isPubListGenerated) generatePubList();
            });
        }

        if (btnPubCopy) {
            btnPubCopy.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (!isPubListGenerated) generatePubList();
                const texto = window.JCRReportUtils.publicacoesEmTexto(blocosPublicacoes, {
                    jcr: state.showPubListJcr !== false,
                    doi: state.showPubListDoi !== false,
                    citacoes: state.showPubListCitations !== false,
                    numerar: state.pubListNumerar === true,
                    reiniciar: state.pubListReiniciar === true
                });
                this._avisarCopia(newTab, avisoPubCopy, await this._copiarTexto(newTab, texto));
            });
        }

        const chkPubShowJcr = doc.getElementById('chk-pub-show-jcr');
        const chkPubShowDoi = doc.getElementById('chk-pub-show-doi');
        const chkPubShowCit = doc.getElementById('chk-pub-show-cit');
        [
            [chkPubShowJcr, 'showPubListJcr'],
            [chkPubShowDoi, 'showPubListDoi'],
            [chkPubShowCit, 'showPubListCitations']
        ].forEach(([chk, key]) => {
            if (!chk || typeof chk.addEventListener !== 'function') return;
            chk.addEventListener('change', () => {
                state[key] = chk.checked;
                if (isPubListGenerated) generatePubList();
            });
        });

        // Lista de orientações. Só desenha: quem agrupa, ordena, deduplica e separa os
        // campos é report_utils.orientacoesAgrupadas.
        //
        // É uma lista numerada corrida, como a do próprio CV Lattes, e não uma tabela:
        // o destino dela é ser colada num documento. A versão em tabela continua no
        // arquivo, em _orientacoesEmTabelaHTML.
        const headerSupList = doc.getElementById('header-sup-list');
        const contentSupList = doc.getElementById('content-sup-list');
        const supContainer = doc.getElementById('sup-list-container');
        const selSupOrdem = doc.getElementById('sel-sup-list-ordem');
        const btnSupCopy = doc.getElementById('btn-sup-list-copy');
        const chkSupNumerar = doc.getElementById('chk-sup-list-numerar');
        const avisoSupCopy = doc.getElementById('sup-list-copy-aviso');

        let isSupListGenerated = false;
        const periodoSup = this._ligarSeletorPeriodo(doc, 'inp-sup-list-years', currentYear,
            () => { generateSupList(); this._abrirSecao(contentSupList, headerSupList); });
        let blocosOrientacoes = [];

        const generateSupList = () => {
            if (!supContainer) return;
            const p = periodoSup();
            const anos = p.valor;
            const ordem = selSupOrdem ? selSupOrdem.value : 'ano';
            state.supListYears = p.anos;
            state.supListCarreira = p.carreira;
            state.supListOrdem = ordem;
            blocosOrientacoes = window.JCRReportUtils.orientacoesAgrupadas(
                rawSupervisions, anos, currentYear, ordem);

            if (blocosOrientacoes.length === 0) {
                supContainer.innerHTML = `<div style="padding: 10px; color: #777; text-align: center;">Nenhuma orientação encontrada neste período.</div>`;
                isSupListGenerated = true;
                return;
            }

            // O bloco recolhível é sempre o primeiro nível — o ano ou a categoria,
            // conforme o seletor de ordem.
            supContainer.innerHTML = this._listaEmBlocosHTML(blocosOrientacoes, (o, n) =>
                `<div style="font-size: 0.95em;"><b>${n}.</b> ${this._esc(window.JCRReportUtils.orientacaoEmLinha(o))}</div>`,
                'orientação(ões)', state.supListReiniciar === true);

            this._ligarBlocosRecolhiveis(supContainer);
            isSupListGenerated = true;
        };

        if (headerSupList) {
            headerSupList.addEventListener('click', () => {
                if (!isSupListGenerated) generateSupList();
            });
        }


        // Trocar a ordem refaz a lista na hora, como o campo de período.
        // (É a mesma lista rearranjada.)
        if (selSupOrdem) {
            selSupOrdem.addEventListener('change', (e) => {
                e.stopPropagation();
                generateSupList();
                contentSupList.style.display = 'block';
                headerSupList.querySelector('.toggle-icon').textContent = '[-]';
            });
        }

        // Copia as mesmas linhas, na ordem da tela, em texto puro. A numeração só entra
        // se o checkbox pedir — ver _opcoesDeCopiaHTML.
        if (chkSupNumerar) {
            chkSupNumerar.addEventListener('change', () => {
                state.supListNumerar = chkSupNumerar.checked;
            });
        }
        const chkSupReiniciar = doc.getElementById('chk-sup-list-reiniciar');
        if (chkSupReiniciar) {
            chkSupReiniciar.addEventListener('change', () => {
                state.supListReiniciar = chkSupReiniciar.checked;
                if (isSupListGenerated) generateSupList();
            });
        }

        if (btnSupCopy) {
            btnSupCopy.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (!isSupListGenerated) generateSupList();
                const texto = window.JCRReportUtils.orientacoesEmTexto(blocosOrientacoes, {
                    numerar: state.supListNumerar === true,
                    reiniciar: state.supListReiniciar === true
                });
                this._avisarCopia(newTab, avisoSupCopy, await this._copiarTexto(newTab, texto));
            });
        }

        // Journal table
        const headerJournalList = doc.getElementById('header-journal-list');
        const contentJournalList = doc.getElementById('content-journal-list');
        const journalContainer = doc.getElementById('journal-list-container');
        const inpJournalMinPapers = doc.getElementById('inp-journal-min-papers');
        let isJournalGenerated = false;
        if (inpJournalMinPapers) {
            const refazPeriodicos = this._comAtraso(() => { generateJournalList(); this._abrirSecao(contentJournalList, headerJournalList); });
            inpJournalMinPapers.addEventListener('input', () => { if (inpJournalMinPapers.value !== '') refazPeriodicos(); });
        }
        const periodoJournal = this._ligarSeletorPeriodo(doc, 'inp-journal-years', currentYear,
            () => { generateJournalList(); this._abrirSecao(contentJournalList, headerJournalList); });

        const attachJournalSort = () => {
            const table = doc.getElementById('journal-table');
            if (!table || typeof table.querySelectorAll !== 'function') return;
            const tbody = doc.getElementById('journal-table-body');
            const sortState = { col: 3, dir: -1 };

            table.querySelectorAll('th[data-sort-col]').forEach(th => {
                th.addEventListener('click', () => {
                    const col = parseInt(th.getAttribute('data-sort-col'));
                    const sortType = th.getAttribute('data-sort-type');
                    if (sortState.col === col) {
                        sortState.dir *= -1;
                    } else {
                        sortState.col = col;
                        sortState.dir = -1;
                    }
                    const dir = sortState.dir;
                    const rows = Array.from(tbody.querySelectorAll('tr'));
                    rows.sort((a, b) => {
                        const tdA = a.querySelectorAll('td')[col];
                        const tdB = b.querySelectorAll('td')[col];
                        let valA, valB;
                        if (sortType === 'num') {
                            valA = parseFloat(tdA.getAttribute('data-val')) || 0;
                            valB = parseFloat(tdB.getAttribute('data-val')) || 0;
                        } else {
                            valA = tdA.textContent.trim().toLowerCase();
                            valB = tdB.textContent.trim().toLowerCase();
                        }
                        const cmp = valA < valB ? -1 : valA > valB ? 1 : 0;
                        return dir === 1 ? cmp : -cmp;
                    });
                    rows.forEach(r => tbody.appendChild(r));
                    table.querySelectorAll('th[data-sort-col]').forEach(h => {
                        const c = parseInt(h.getAttribute('data-sort-col'));
                        const base = h.textContent.replace(/\s[▲▼]$/, '');
                        h.textContent = base + (c === col ? ' ' + (dir === -1 ? '▼' : '▲') : '');
                    });
                });
            });
        };

        const generateJournalList = () => {
            const p = periodoJournal();
            const minP = parseInt(inpJournalMinPapers.value, 10);
            state.journalYears = p.anos;
            state.journalCarreira = p.carreira;
            state.minJournalPapers = isNaN(minP) || minP < 1 ? 1 : minP;
            journalContainer.innerHTML = window.JCRReportUtils.generateJournalTableHTML(
                filteredPublications, p.valor, state.minJournalPapers,
                currentYear, state.highJcr, state.lowJcr
            );
            attachJournalSort();
            isJournalGenerated = true;
        };

        if (headerJournalList) {
            headerJournalList.addEventListener('click', () => {
                if (!isJournalGenerated) generateJournalList();
            });
        }


        // Impressão. As listas (publicações, orientações, periódicos) começam recolhidas e
        // só são geradas sob demanda: imprimir sem abri-las daria a seção vazia. Então,
        // antes de qualquer impressão (botão da página ou Ctrl+P):
        //  - no relatório de UM pesquisador, TODOS os blocos são abertos, inclusive os
        //    blocos por ano/categoria dentro das listas;
        //  - no relatório de grupo, só as duas listas de publicações, como sempre foi.
        // Depois da impressão, o que estava recolhido volta a ficar recolhido; a abertura
        // para imprimir não mexe no estado lembrado dos blocos.
        if (newTab && typeof newTab.addEventListener === 'function') {
            let reabertos = [];
            const abrir = (conteudo, icone) => {
                if (!conteudo || conteudo.style.display !== 'none') return;
                reabertos.push({ conteudo, icone, texto: icone ? icone.textContent : '' });
                conteudo.style.display = 'block';
                if (icone) icone.textContent = '[-]';
            };
            newTab.addEventListener('beforeprint', () => {
                reabertos = [];
                const todos = !cvData.name.startsWith('Grupo:');
                doc.querySelectorAll('.collapsible-header').forEach(header => {
                    const eLista = header === headerPubList || header === headerJournalList;
                    if (!todos && !eLista) return;
                    if (header === headerPubList && !isPubListGenerated) generatePubList();
                    if (header === headerSupList && !isSupListGenerated) generateSupList();
                    if (header === headerJournalList && !isJournalGenerated) generateJournalList();
                    abrir(header.nextElementSibling, header.querySelector('.toggle-icon'));
                });
                if (todos) {
                    doc.querySelectorAll('.jcr-bloco-header').forEach(header => {
                        abrir(header.nextElementSibling, header.querySelector('.y-icon'));
                    });
                }
            });
            newTab.addEventListener('afterprint', () => {
                reabertos.forEach(r => {
                    r.conteudo.style.display = 'none';
                    if (r.icone) r.icone.textContent = r.texto;
                });
                reabertos = [];
            });
        }

        // Aplica o estado lembrado a todos os blocos recolhiveis. Roda aqui, e nao junto
        // dos listeners, porque "Lista de Publicacoes" e "Publicacoes por Periodico" so
        // sao geradas sob demanda: reabri-las sem gerar mostraria a secao vazia.
        doc.querySelectorAll('.collapsible-header[data-collapse-key]').forEach(header => {
            const salvo = this.reportCollapsed[header.getAttribute('data-collapse-key')];
            if (salvo === undefined) return;               // sem memoria: mantem o padrao do relatorio

            const content = header.nextElementSibling;
            if (!content) return;
            const recolhido = salvo === true;
            if ((content.style.display === 'none') === recolhido) return;   // ja esta assim

            if (!recolhido) {
                if (header === headerPubList && !isPubListGenerated) generatePubList();
                if (header === headerSupList && !isSupListGenerated) generateSupList();
                if (header === headerJournalList && !isJournalGenerated) generateJournalList();
                if (header === headerCoautoria && !coautoriaGerada) gerarMatrizCoautoria();
            }
            content.style.display = recolhido ? 'none' : '';
            const icon = header.querySelector('.toggle-icon');
            if (icon) icon.innerText = recolhido ? '[+]' : '[-]';
        });

        const backBtn = doc.getElementById('btn-back-db');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                if (parentGroupData && (parentGroupData.processId || parentGroupData.isProcesso)) {
                    this.renderProcessReport(parentGroupData, newTab, sortedDb);
                } else {
                    this.viewDB(newTab);
                }
            });
        }
    },

    // Separador do CSV conforme o idioma. O Excel abre o .csv com o "separador de
    // listas" do sistema, que acompanha o separador decimal: onde o decimal e virgula
    // (pt-BR, es, de, fr...) a lista usa ponto e virgula; onde e ponto (en-US...), usa
    // virgula. Com o separador errado o Excel poe a linha inteira numa coluna so.
    // Devolve { separador, decimal }. Idioma desconhecido: o do navegador; sem Intl,
    // o padrao brasileiro.
    _formatoCsv: function (idioma) {
        let decimal = ',';
        try {
            const partes = new Intl.NumberFormat(idioma || undefined).formatToParts(1.5);
            const d = partes.find(p => p.type === 'decimal');
            if (d && d.value) decimal = d.value;
        } catch (e) { /* idioma invalido: fica o padrao */ }
        return decimal === ',' ? { separador: ';', decimal: ',' } : { separador: ',', decimal: '.' };
    },

    // O texto do CSV da lista de CVs (sem o BOM): uma linha de titulos e uma por CV,
    // todos os campos entre aspas. Numeros com casas decimais saem com o separador
    // decimal do formato, para o Excel os ler como numeros.
    _csvDosCvs: function (cvs, formato) {
        const f = formato || this._formatoCsv();
        // a lista so tem CVs: colunas exclusivas de proposta sairiam sempre vazias
        // Os enderecos dos perfis (ResearcherID, Scholar) nao sao colunas: no CSV vai so
        // o identificador de cada base, junto dos demais.
        const daTabela = this.METRICS_CONFIG.filter(m =>
            !['prioridade', 'faixa', 'instituicaoExecutora', 'teamCount', 'reviewCount'].includes(m.key));
        // So no CSV, logo depois do nome: os identificadores do pesquisador em cada
        // base, sem o endereco. `de` tira o identificador do campo do registro.
        const achar = (texto, re) => { const r = String(texto || '').match(re); return r ? r[1] : ''; };
        const identificadores = [
            { key: 'lattesId', label: 'ID Lattes' },
            { key: 'orcid', label: 'ORCID' },
            { key: 'researcherIdLink', label: 'ResearcherID', de: (cv) => achar(cv.researcherIdLink, /\/rid\/([A-Za-z0-9-]+)/) },
            { key: 'scopusAuthorId', label: 'Scopus ID' },
            { key: 'googleScholarLink', label: 'Google Scholar ID', de: (cv) => achar(cv.googleScholarLink, /[?&]user=([\w-]+)/) }
        ];
        const iNome = daTabela.findIndex(m => m.key === 'name');
        const colunas = daTabela.slice(0, iNome + 1).concat(identificadores, daTabela.slice(iNome + 1));
        const campo = (v) => '"' + String(v).replace(/"/g, '""') + '"';
        const linhas = [colunas.map(m => campo(m.label.replace(/(\r\n|\n|\r)/gm, ' '))).join(f.separador)];
        (Array.isArray(cvs) ? cvs : []).forEach(cv => {
            linhas.push(colunas.map(m => {
                // Mesmo portao da tabela (_valorColuna): ultimo autor e GC de um CV lido
                // no Lattes novo nao saem. Na tela e um traco; aqui a celula fica vazia,
                // que o Excel nao confunde com zero nem com texto.
                let bruto = m.de ? m.de(cv) : this._valorColuna(cv, m.key);
                if (bruto === '—') bruto = '';
                let val = (bruto !== undefined && bruto !== null) ? String(bruto) : '';
                // O ID Lattes tem 16 digitos e o Excel so guarda 15: lido como numero, o
                // ultimo digito vira zero. Na forma ="..." o Excel o mantem como texto.
                if (m.key === 'lattesId') return /^\d{16}$/.test(val) ? campo(`="${val}"`) : campo('');
                if (f.decimal !== '.' && /^-?\d+\.\d+$/.test(val)) val = val.replace('.', f.decimal);
                return campo(val);
            }).join(f.separador));
        });
        return linhas.join('\r\n') + '\r\n';
    },

    // Exporta a lista de CVs em CSV. `selecionados` (as linhas marcadas na tabela, na
    // forma de selectedCheckboxData) restringe a exportacao a elas; vazio ou ausente,
    // sai o banco inteiro.
    exportCSV: async function (targetTab = null, selecionados = null) {
        const db = await this.getDB();
        if (db.length === 0) {
            this.showAlert("O banco de dados está vazio.", targetTab);
            return;
        }
        const marcados = Array.isArray(selecionados) ? selecionados : [];
        // os marcados saem na ordem em que estao na tabela
        const cvs = marcados.length > 0
            ? marcados.map(s => db.find(cv => this._mesmoRegistro(cv, s.name, s.lattesId, s.processId))).filter(Boolean)
            : db;
        if (cvs.length === 0) {
            this.showAlert("Nenhum dos CVs selecionados foi encontrado no banco.", targetTab);
            return;
        }

        const janela = targetTab || window;
        const idioma = (janela.navigator && janela.navigator.language) || undefined;
        // BOM: o Excel so le os acentos em UTF-8 com ele
        const csvContent = "﻿" + this._csvDosCvs(cvs, this._formatoCsv(idioma));

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", marcados.length > 0 ? "jcr_lattes_selecionados.csv" : "jcr_lattes_database.csv");
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 100);
        if (marcados.length > 0 && typeof this.showToast === 'function') this.showToast(`CSV com os ${cvs.length} CV(s) selecionado(s).`);
    },

    // Campo em que o backup carrega os conteudos que moram fora do registro
    // (jcr_proc_blob:<processId>). Existe apenas dentro do JSON: e retirado do registro
    // na importacao, antes de gravar.
    blobsBackupField: '__blobs',

    // Quais conteudos viajam no backup: so os textos (HTML de pareceres, do CV congelado
    // e dos CVs dos membros). PDFs e anexos em base64 ficam de fora — sao a maior parte
    // do peso, ja estao como arquivos na pasta piccData e o visualizador sabe rebaixa-los
    // da origem quando faltam.
    _blobEhTexto: function (chave, valor) {
        if (typeof valor !== 'string') return false;
        return chave === 'cvHtml' || chave === 'producoes'
            || chave.indexOf('review_') === 0 || chave.indexOf('memberCv_') === 0;
    },

    exportJSON: async function (targetTab = null, isProcessoOnly = false) {
        if (isProcessoOnly) {
            const propostas = await this.getDB(true);
            const piccCvs = await this.getPiccCVs();

            // Os HTMLs (pareceres, CV congelado, CVs dos membros) moram fora do registro.
            // Incluir tudo deixa o backup autossuficiente, mas pesado — cada CV e uma
            // pagina com CSS e imagens embutidos. Quem sincroniza a pasta piccData pode
            // dispensa-los: o modo "Backup Local" le os mesmos arquivos de la.
            const escolha = await this.perguntarOpcoesBackup(targetTab);
            if (!escolha.ok) return;

            for (const proc of (escolha.comHtml ? propostas : [])) {
                if (!proc || !proc.processId) continue;
                const blobs = await this.getProcBlobs(proc.processId);
                const textos = {};
                Object.keys(blobs || {}).forEach(k => {
                    if (this._blobEhTexto(k, blobs[k])) textos[k] = blobs[k];
                });
                if (Object.keys(textos).length > 0) proc[this.blobsBackupField] = textos;
            }

            const chamadas = await this.getPiccChamadas();
            const combined = [...propostas, ...piccCvs];
            // registro de configuracao: a importacao o reconhece pelo marcador e o
            // codigo antigo simplesmente o ignora (nao tem processId nem name)
            if (Object.keys(chamadas).length > 0) {
                combined.push({ __piccConfig: true, chamadas: chamadas });
            }
            if (combined.length === 0) {
                this.showAlert("A base de dados do piccTools (propostas e CVs) está vazia.", targetTab);
                return;
            }

            const jsonContent = JSON.stringify(combined, null, 2);
            const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = (targetTab && targetTab.document) ? targetTab.document.createElement("a") : document.createElement("a");
            const dateStr = new Date().toISOString().split('T')[0];
            const fileName = `jcr_lattes_picc_backup_${dateStr}.json`;
            link.setAttribute("href", url);
            link.setAttribute("download", fileName);
            const container = (targetTab && targetTab.document && targetTab.document.body) ? targetTab.document.body : document.body;
            container.appendChild(link);
            link.click();
            container.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 100);
            return;
        }

        const db = await this.getDB(false);
        if (db.length === 0) {
            this.showAlert("O banco de dados de CVs está vazio.", targetTab);
            return;
        }

        const jsonContent = JSON.stringify(db, null, 2);
        const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = (targetTab && targetTab.document) ? targetTab.document.createElement("a") : document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", "jcr_lattes_database_backup.json");
        const container = (targetTab && targetTab.document && targetTab.document.body) ? targetTab.document.body : document.body;
        container.appendChild(link);
        link.click();
        container.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 100);
    },

    importJSON: function (file, targetTab = null, isProcessoOnly = false) {
        return new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = async (e) => {
                try {
                    const importedDB = JSON.parse(e.target.result);
                    if (!Array.isArray(importedDB)) {
                        this.showAlert("Erro: O arquivo JSON não contém um banco de dados válido (esperado um array).", targetTab);
                        resolve();
                        return;
                    }

                    let addedPropostas = 0;
                    let addedCvs = 0;
                    const toSet = {};
                    const blobsARestaurar = [];

                    let chamadasImportadas = null;
                    for (const item of importedDB) {
                        if (!item) continue;
                        if (item.__piccConfig) {
                            if (item.chamadas && typeof item.chamadas === 'object') chamadasImportadas = item.chamadas;
                            continue;
                        }
                        const isProc = !!(item.isProcesso || item.processId);
                        if (isProc) {
                            // Os HTMLs voltam para jcr_proc_blob:<processId> e saem do
                            // registro: e o mesmo arranjo usado na gravacao normal.
                            const blobs = item[this.blobsBackupField];
                            delete item[this.blobsBackupField];
                            if (blobs && typeof blobs === 'object' && item.processId) {
                                blobsARestaurar.push({ processId: item.processId, blobs });
                            }
                            const key = this._cvStorageKey(item);
                            toSet[key] = item;
                            addedPropostas++;
                        } else if (item.name || item.lattesId) {
                            const key = isProcessoOnly ? this._piccCvStorageKey(item) : this._cvStorageKey(item);
                            toSet[key] = item;
                            addedCvs++;
                        }
                    }

                    if (Object.keys(toSet).length > 0) {
                        await new Promise((res, rej) => {
                            chrome.storage.local.set(toSet, () => {
                                if (chrome.runtime.lastError) rej(chrome.runtime.lastError);
                                else res();
                            });
                        });
                    }

                    if (chamadasImportadas) {
                        // o que ja existe aqui tem precedencia: o usuario pode ter
                        // corrigido o prefixo nesta maquina
                        const atuais = await this.getPiccChamadas();
                        await this.savePiccChamadas(Object.assign({}, chamadasImportadas, atuais));
                    }

                    // saveProcBlobs mescla: nao apaga PDFs/anexos ja baixados nesta maquina
                    let restaurados = 0;
                    for (const item of blobsARestaurar) {
                        try {
                            await this.saveProcBlobs(item.processId, item.blobs);
                            restaurados += Object.keys(item.blobs).length;
                        } catch (e) {
                            console.warn('[dbTools] Falha ao restaurar conteúdos da proposta', item.processId, e);
                        }
                    }
                    const linhaBlobs = restaurados > 0 ? `\nDocumentos em HTML restaurados: ${restaurados}` : '';

                    if (isProcessoOnly || addedPropostas > 0) {
                        this.showAlert(`Importação do backup do piccTools concluída com sucesso!\n\nPropostas restauradas: ${addedPropostas}\nCVs restaurados: ${addedCvs}${linhaBlobs}`, targetTab);
                    } else {
                        this.showAlert(`Importação do backup de CVs concluída com sucesso!\n\nCVs restaurados: ${addedCvs}`, targetTab);
                    }
                    resolve();
                } catch (error) {
                    this.showAlert("Erro ao ler o arquivo JSON: " + error.message, targetTab);
                    resolve();
                }
            };
            reader.onerror = () => {
                this.showAlert("Erro ao ler o arquivo.", targetTab);
                resolve();
            };
            reader.readAsText(file);
        });
    },

    showToast: function (msg, color = '#4CAF50') {
        let toast = document.getElementById('jcr-private-toast');
        if (!toast) {
            toast = document.createElement('div');
            toast.id = 'jcr-private-toast';
            toast.style.cssText = 'position:fixed; bottom:20px; right:20px; color:white; padding:10px 20px; border-radius:4px; font-weight:bold; z-index:9999; box-shadow:0 2px 5px rgba(0,0,0,0.2); transition: opacity 0.3s; opacity: 0;';
            document.body.appendChild(toast);
        }
        toast.style.background = color;
        toast.innerText = msg;
        toast.style.opacity = '1';
        setTimeout(() => { toast.style.opacity = '0'; }, 3000);
    },

    // Botoes do banco de dados no cabecalho do painel do CV. Sao icones do mesmo tamanho
    // e estilo dos demais botoes do cabecalho (classes .jcr-icon-btn / .jcr-icon-toggle,
    // definidas no <style> do painel, em content.js). Nao ha mais "ocultar ferramentas":
    // o icone do arquivo abre o banco.
    renderUI: function (mountId) {
        const mount = document.getElementById(mountId);
        if (!mount) return;

        // Evita re-render se a UI ja reflete o estado atual: reescrever o innerHTML
        // a cada reprocessamento faz os botoes piscarem e o layout "tremer".
        const autoSaveBtn = mount.querySelector('#jcr-priv-autosave');
        if (autoSaveBtn && autoSaveBtn.getAttribute('data-ligado') === String(!!this.autoSave)) return;

        // sobra de versoes antigas
        const bottomUnlock = document.getElementById('jcr-bottom-unlock-btn');
        if (bottomUnlock) bottomUnlock.remove();

        const dicaAuto = this.autoSave
            ? 'Salvamento automático LIGADO: todo currículo que você abrir é salvo ou atualizado no banco de dados local. Clique para desligar.'
            : 'Salvamento automático DESLIGADO: o currículo só entra no banco quando você clicar em "Salvar no banco". Clique para ligar.';
        mount.innerHTML = `
            <button id="jcr-priv-view" class="jcr-icon-btn" title="Abrir o banco de dados local: currículos salvos, grupos e relatórios">🗄️</button>
            <button id="jcr-priv-save" class="jcr-icon-btn" title="Salvar este currículo no banco de dados local (ou atualizar, se ele já estiver lá)">📥</button>
            <button id="jcr-priv-autosave" class="jcr-icon-btn${this.autoSave ? ' jcr-icon-ligado' : ' jcr-icon-desligado'}" data-ligado="${!!this.autoSave}" title="${dicaAuto}">🔁</button>
        `;

        document.getElementById('jcr-priv-autosave').onclick = () => this.toggleAutoSave();
        document.getElementById('jcr-priv-save').onclick = () => this.saveCurrentCV();
        document.getElementById('jcr-priv-view').onclick = () => this.viewDB();
    }
};
