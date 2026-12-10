'use strict';
const { test, describe } = require('node:test');
const assert = require('node:assert');
const R = require('./helpers/load.js').relatorio();

describe('formatNum / getAvg', () => {
    test('sempre duas casas decimais', () => {
        assert.strictEqual(R.formatNum(3), '3.00');
        assert.strictEqual(R.formatNum(3.456), '3.46');
    });

    test('media divide soma por contagem', () => {
        assert.strictEqual(R.getAvg(10, 4), '2.50');
    });

    test('contagem zero nao vira divisao por zero', () => {
        assert.strictEqual(R.getAvg(10, 0), '0.00');
        assert.strictEqual(R.getAvg(0, 0), '0.00');
    });
});

describe('getSoftColor', () => {
    test('clareia na direcao do branco conforme o fator', () => {
        assert.strictEqual(R.getSoftColor('#000000', 0), 'rgb(0, 0, 0)');
        assert.strictEqual(R.getSoftColor('#000000', 1), 'rgb(255, 255, 255)');
        assert.strictEqual(R.getSoftColor('#000000', 0.85), 'rgb(217, 217, 217)');
    });

    test('aceita a forma curta de 3 digitos', () => {
        assert.strictEqual(R.getSoftColor('#fff', 0), 'rgb(255, 255, 255)');
    });

    test('descarta o canal alpha de #rrggbbaa', () => {
        assert.strictEqual(R.getSoftColor('#3daa4380', 0), R.getSoftColor('#3daa43', 0));
    });

    test('funciona sem o # inicial', () => {
        assert.strictEqual(R.getSoftColor('3daa43', 0), 'rgb(61, 170, 67)');
    });
});

describe('_esc', () => {
    test('escapa os caracteres que quebrariam o HTML', () => {
        assert.strictEqual(R._esc('<script>'), '&lt;script&gt;');
        assert.strictEqual(R._esc('a & b'), 'a &amp; b');
        assert.strictEqual(R._esc('diz "oi"'), 'diz &quot;oi&quot;');
    });

    test('escapa o & antes dos demais, sem escape duplo invertido', () => {
        assert.strictEqual(R._esc('&lt;'), '&amp;lt;');
    });
});

describe('_safeUrl', () => {
    test('deixa passar http e https', () => {
        assert.strictEqual(R._safeUrl('https://doi.org/10.1/x'), 'https://doi.org/10.1/x');
        assert.strictEqual(R._safeUrl('http://exemplo.br'), 'http://exemplo.br');
    });

    // O ponto da funcao: nada que nao seja http(s) vira href.
    test('recusa javascript:, data: e caminhos relativos', () => {
        assert.strictEqual(R._safeUrl('javascript:alert(1)'), '');
        assert.strictEqual(R._safeUrl('data:text/html,<script>'), '');
        assert.strictEqual(R._safeUrl('/caminho/local'), '');
        assert.strictEqual(R._safeUrl(''), '');
        assert.strictEqual(R._safeUrl(null), '');
    });

    test('escapa aspas da URL aceita', () => {
        assert.strictEqual(R._safeUrl('https://x.br/?a="b"'), 'https://x.br/?a=&quot;b&quot;');
    });
});

describe('calculateReportStats', () => {
    const pubs = [
        { year: 2024, jif: 9.0, authorCount: 3, authorRank: 1 }, // high  (>= 5)
        { year: 2024, jif: 3.0, authorCount: 2, authorRank: 2 }, // mid   (>= 2)
        { year: 2024, jif: 1.0, authorCount: 2, authorRank: 2 }, // low   (<  2)
        { year: 2024, jif: 0,   authorCount: 1, authorRank: 1 }  // noJcr
    ];
    // (pubs, patents, events, supervisions, declaredCitations, currentYear,
    //  customYears, startRecent, startLast10, startCustom, highJcr, lowJcr)
    const stats = R.calculateReportStats(pubs, [], [], {}, null, 2026, 5, 2022, 2016, 2021, 5, 2);

    test('classifica cada artigo na faixa de JCR correta', () => {
        assert.strictEqual(stats.all.high.count, 1);
        assert.strictEqual(stats.all.mid.count, 1);
        assert.strictEqual(stats.all.low.count, 1);
        assert.strictEqual(stats.all.noJcr, 1);
    });

    test('soma o fator de impacto so dos artigos com JCR', () => {
        assert.strictEqual(stats.all.total.countWithJcr, 3);
        assert.strictEqual(stats.all.total.sum, 13);
        assert.strictEqual(stats.all.total.count, 4);
    });

    test('deduz primeiro autor de authorRank quando isFirstAuthor nao vem', () => {
        assert.strictEqual(stats.all.total.firstAuthorCount, 2);
    });

    test('ultimo autor exige rank igual a contagem e mais de um autor', () => {
        assert.strictEqual(stats.all.total.lastAuthorCount, 2);
    });

    test('artigo marcado com et al entra em gcCount e fica fora do nao-GC', () => {
        const comEtAl = R.calculateReportStats(
            [{ year: 2024, jif: 4.0, authorCount: 900, authorRank: 500, hasEtAl: true }],
            [], [], {}, null, 2026, 5, 2022, 2016, 2021, 5, 2);
        assert.strictEqual(comEtAl.all.total.gcCount, 1);
        assert.strictEqual(comEtAl.all.total.countNonGc, 0);
        assert.strictEqual(comEtAl.all.total.sumAuthorsNonGc, 0);
    });

    test('lista vazia devolve estrutura zerada, sem quebrar', () => {
        const vazio = R.calculateReportStats([], [], [], {}, null, 2026, 5, 2022, 2016, 2021, 5, 2);
        assert.strictEqual(vazio.all.total.count, 0);
        assert.strictEqual(vazio.all.noJcr, 0);
    });
});

// A faixa de JCR estava repetida em cinco lugares (tres em report_utils, uma em
// db_tools e uma em content.js). Um limiar interpretado de forma diferente em
// qualquer uma faria os mesmos artigos cairem em faixas distintas conforme a tela.
describe('faixaDeJcr', () => {
    const faixa = (v) => R.faixaDeJcr(v, 7.0, 1.5);

    test('os limiares sao inclusivos', () => {
        assert.strictEqual(faixa(7.0), 'high');
        assert.strictEqual(faixa(1.5), 'mid');
    });

    test('logo abaixo do limiar cai na faixa de baixo', () => {
        assert.strictEqual(faixa(6.999), 'mid');
        assert.strictEqual(faixa(1.4999), 'low');
    });

    test('aceita o valor como texto, que e como vem do PDF e do CV', () => {
        assert.strictEqual(faixa('12.5'), 'high');
        assert.strictEqual(faixa('3'), 'mid');
        assert.strictEqual(faixa('0.8'), 'low');
    });

    // "Sem JCR" nao e o mesmo que "JCR baixo": o artigo existe, so nao tem fator
    // de impacto conhecido, e e contado numa coluna propria.
    test('ausente, vazio, zero e negativo sao noJcr, nao low', () => {
        [null, undefined, '', 0, '0', -2].forEach(v => {
            assert.strictEqual(faixa(v), 'noJcr', JSON.stringify(v));
        });
    });

    test('texto nao numerico tambem e noJcr', () => {
        assert.strictEqual(faixa('abc'), 'noJcr');
    });

    test('respeita limiares diferentes dos padroes', () => {
        assert.strictEqual(R.faixaDeJcr(6, 10, 5), 'mid');
        assert.strictEqual(R.faixaDeJcr(6, 1, 0.1), 'high');
    });
});

// O fator de impacto tem dois formatos: impactFactor em memoria (o que os leitores
// devolvem) e jif no banco (extractData converte ao salvar). Este acessor cobre o
// caso comum; o filtro do relatorio em db_tools inverte a ordem de proposito,
// porque la os dados vem do banco.
describe('valorJcr', () => {
    test('prefere impactFactor, o formato em memoria', () => {
        assert.strictEqual(R.valorJcr({ impactFactor: '3.5', jif: 9 }), '3.5');
    });

    test('usa jif quando nao ha impactFactor', () => {
        assert.strictEqual(R.valorJcr({ jif: 2.4 }), 2.4);
    });

    // impactFactor: 0 e um valor lido, nao ausencia: nao pode cair para o jif
    test('impactFactor zero nao e tratado como ausente', () => {
        assert.strictEqual(R.valorJcr({ impactFactor: 0, jif: 9 }), 0);
    });

    test('sem nenhum dos dois, devolve undefined', () => {
        assert.strictEqual(R.valorJcr({}), undefined);
        assert.strictEqual(R.valorJcr(null), undefined);
    });
});

// O agrupamento por periodico e mais complicado do que parece: o mesmo periodico
// chega com grafias diferentes, as vezes com ISSN e as vezes sem, e o fator de
// impacto nem sempre vem. Saiu de dentro de generateJournalTableHTML.
describe('agruparPorPeriodico', () => {
    const P = (nome, issn, jif, ano) => ({ journalName: nome, issn, jif, year: ano, wosCitations: 0, scopusCitations: 0 });
    const nomes = (r) => r.map(j => j.name).sort();

    test('o ISSN une grafias diferentes do mesmo periodico', () => {
        const r = R.agruparPorPeriodico([
            P('Physical Review B', '1098-0121', 3.9, 2022),
            P('PHYS REV B', '1098-0121', 3.9, 2021),
        ], null, 2026);
        assert.strictEqual(r.length, 1);
        assert.strictEqual(r[0].count, 2);
    });

    test('sem ISSN, une pelo nome quando o JIF bate', () => {
        const r = R.agruparPorPeriodico([
            P('Nature Physics', '', 19.6, 2022),
            P('NATURE PHYSICS', '', 19.6, 2021),
        ], null, 2026);
        assert.strictEqual(r.length, 1);
        assert.strictEqual(r[0].count, 2);
    });

    // Mesmo nome com JIF diferente sao periodicos distintos, nao um erro de grafia.
    test('mesmo nome com JIF diferente fica separado', () => {
        const r = R.agruparPorPeriodico([
            P('Acta Cientifica', '', 1.2, 2022),
            P('Acta Cientifica', '', 4.8, 2021),
        ], null, 2026);
        assert.strictEqual(r.length, 2);
    });

    test('artigo sem JIF entra no grupo mais populoso daquele nome', () => {
        const r = R.agruparPorPeriodico([
            P('Revista X', '', 2.0, 2022), P('Revista X', '', 2.0, 2021),
            P('Revista X', '', 0, 2020), P('Revista X', '', 0, 2019),
        ], null, 2026);
        assert.strictEqual(r.length, 1);
        assert.strictEqual(r[0].count, 4);
        assert.strictEqual(r[0].jif, 2);
    });

    // O nome vem do Lattes com sufixos entre parenteses, as vezes mais de um.
    test('descarta sufixos entre parenteses, inclusive repetidos', () => {
        const r = R.agruparPorPeriodico([
            P('Journal of Physics (Print) (Online)', '', 2.2, 2022),
            P('Journal of Physics', '', 2.2, 2021),
        ], null, 2026);
        assert.strictEqual(r.length, 1);
        assert.strictEqual(r[0].name, 'Journal of Physics');
    });

    test('o corte de anos descarta o que e mais antigo', () => {
        const pubs = [P('Rev W', '', 1, 1990), P('Rev W', '', 1, 2022)];
        assert.strictEqual(R.agruparPorPeriodico(pubs, null, 2026)[0].count, 2);   // null = sem corte
        assert.strictEqual(R.agruparPorPeriodico(pubs, 5, 2026)[0].count, 1);
    });

    test('publicacao sem nome de periodico e ignorada', () => {
        const r = R.agruparPorPeriodico([P('', '1234-5678', 3, 2022)], null, 2026);
        assert.deepStrictEqual(r, []);
    });

    test('entrada invalida devolve lista vazia', () => {
        assert.deepStrictEqual(R.agruparPorPeriodico([], null, 2026), []);
        assert.deepStrictEqual(R.agruparPorPeriodico(null, null, 2026), []);
    });
});

// Classificacao de orientacoes: eram closures dentro do grafico por ano. A ordem
// dos testes importa mais do que parece — "pos-doutorado" contem "doutorado".
describe('tipoDeOrientacao', () => {
    const t = (cat, ref) => R.tipoDeOrientacao({ category: cat, reference: ref || '' });

    test('reconhece os tipos principais', () => {
        assert.strictEqual(t('Tese de doutorado'), 'doutorado');
        assert.strictEqual(t('Dissertação de mestrado'), 'mestrado');
        assert.strictEqual(t('Iniciação científica'), 'ic');
    });

    // Inverter a ordem faria TODA supervisao de pos-doutorado virar doutorado,
    // inflando justamente a contagem que mais pesa na avaliacao.
    test('pos-doutorado nao e lido como doutorado, em nenhuma das grafias', () => {
        ['Supervisão de pós-doutorado', 'Supervisao de pos-doutorado',
         'Supervisão de pós doutorado', 'Supervisao de pos doutorado'].forEach(c => {
            assert.strictEqual(t(c), 'posdoc', c);
        });
    });

    test('pos-doutorado tambem e reconhecido pela referencia', () => {
        assert.strictEqual(t('Outras', 'estágio de pós-doutorado no exterior'), 'posdoc');
    });

    test('o que nao casa com nenhum tipo vai para outras', () => {
        assert.strictEqual(t('Orientações de outra natureza'), 'outras');
        assert.strictEqual(t('Trabalho de conclusão de curso de graduação'), 'outras');
        assert.strictEqual(t(''), 'outras');
    });
});

describe('ehCoorientacao', () => {
    test('reconhece as duas grafias, na categoria ou na referencia', () => {
        assert.strictEqual(R.ehCoorientacao({ category: 'Tese de doutorado (Coorientador)' }), true);
        assert.strictEqual(R.ehCoorientacao({ category: 'Tese', reference: 'Co-orientador: Fulano' }), true);
    });

    test('orientacao comum nao e coorientacao', () => {
        assert.strictEqual(R.ehCoorientacao({ category: 'Tese de doutorado', reference: 'Orientador: Fulano' }), false);
        assert.strictEqual(R.ehCoorientacao({}), false);
    });
});

describe('subtipoDeOutras', () => {
    const s = (cat, ref) => R.subtipoDeOutras({ category: cat, reference: ref || '' });

    test('agrupa graduacao e TCC sob o mesmo rotulo', () => {
        assert.strictEqual(s('Trabalho de conclusão de curso de graduação'), 'TCC / Graduação');
    });

    test('agrupa especializacao e aperfeicoamento', () => {
        assert.strictEqual(s('Monografia de conclusão de curso de aperfeiçoamento/especialização'),
                           'Especialização / Aperfeiçoamento');
    });

    test('outra natureza tem rotulo proprio', () => {
        assert.strictEqual(s('Orientações de outra natureza'), 'Outra natureza');
    });

    // O sufixo (Coorientador) e informacao de papel, nao de tipo: sem remove-lo, a
    // mesma categoria apareceria duas vezes na tabela.
    test('remove o sufixo de coorientador do rotulo', () => {
        assert.strictEqual(s('Categoria Estranha (Coorientador)'), 'Categoria Estranha');
    });

    test('sem categoria, cai em Outras', () => {
        assert.strictEqual(s(''), 'Outras');
    });
});

// A ordem das linhas desta tabela ja divergiu entre os tres lugares que a
// montavam: a do topo do CV mostrava 10 anos antes de 5, e a redesenhada ao mexer
// nos filtros invertia as duas. Os numeros estavam certos, mas as linhas trocavam
// de lugar ao marcar o filtro, o que faz comparar periodos diferentes sem perceber.
describe('corpoTabelaPublicacoes', () => {
    const faixa = { count: 0, sum: 0 };
    const bloco = { total: { count: 0, sum: 0, papersWithJcr: 0, firstAuthorCount: 0, lastAuthorCount: 0, gcCount: 0, authorCountSum: 0 },
                    high: faixa, mid: faixa, low: faixa, noJcr: 0 };
    const stats = { all: bloco, last10: bloco, recent: bloco, custom: bloco };
    const anos = { min: 2000, max: 2026, last10: 2016, recent: 2021 };

    test('a ordem e Total, 10 anos, 5 anos e o periodo escolhido', () => {
        const html = R.corpoTabelaPublicacoes(stats, anos, '3 anos (2023 - 2026)');
        const rotulos = html.match(/Total \(|10 anos \(|5 anos \(|3 anos \(/g);
        assert.deepStrictEqual(rotulos, ['Total (', '10 anos (', '5 anos (', '3 anos (']);
    });

    test('10 anos vem sempre antes de 5 anos', () => {
        const html = R.corpoTabelaPublicacoes(stats, anos, 'x');
        assert.ok(html.indexOf('10 anos') < html.indexOf('5 anos'),
            '10 anos precisa vir antes de 5 anos');
    });

    test('os intervalos de cada linha saem dos anos recebidos', () => {
        const html = R.corpoTabelaPublicacoes(stats, anos, 'x');
        assert.ok(html.includes('Total (2000 - 2026)'));
        assert.ok(html.includes('10 anos (2016 - 2026)'));
        assert.ok(html.includes('5 anos (2021 - 2026)'));
    });

    // No CV o rotulo do periodo e um <input> editavel; no relatorio e so o numero.
    test('o rotulo do periodo entra como veio, inclusive com HTML', () => {
        const html = R.corpoTabelaPublicacoes(stats, anos, '<input id="custom-year-input" value="7">');
        assert.ok(html.includes('<input id="custom-year-input" value="7">'));
    });

    test('devolve quatro linhas', () => {
        const html = R.corpoTabelaPublicacoes(stats, anos, 'x');
        assert.strictEqual((html.match(/<tr/g) || []).length, 4);
    });
});

// Patentes por situacao e trabalhos em eventos por tipo tem a mesma forma — uma
// linha por categoria nos quatro periodos, mais o Total. Estavam escritas quatro
// vezes: a tabela do CV e a do relatorio, para cada uma das duas.
describe('corpoTabelaContagens', () => {
    const pat = (c) => ({ patents: { statusCounts: c, total: Object.values(c).reduce((a, b) => a + b, 0) } });
    const stats = {
        all: pat({ 'Depositada': 3, 'Concedida': 2 }),
        last10: pat({ 'Depositada': 2, 'Concedida': 1 }),
        recent: pat({ 'Depositada': 1 }),
        custom: pat({}),
    };
    const html = () => R.corpoTabelaContagens(stats, 'patents', 'statusCounts');

    test('uma linha por categoria, mais a linha de Total', () => {
        assert.strictEqual((html().match(/<tr/g) || []).length, 3);
    });

    test('as categorias saem em ordem alfabetica', () => {
        const rotulos = html().match(/text-align: left;">([^<]+)</g).map(m => m.replace(/.*">/, '').replace('<', ''));
        assert.deepStrictEqual(rotulos, ['Concedida', 'Depositada', 'Total']);
    });

    test('as colunas sao os quatro periodos, nesta ordem', () => {
        // Concedida: 2 no total, 1 em 10 anos, 0 em 5 anos, 0 no periodo escolhido
        const linha = html().split('<tr').find(l => l.includes('Concedida'));
        const valores = (linha.match(/center;">(\d+)</g) || []).map(m => m.replace(/\D/g, ''));
        assert.deepStrictEqual(valores, ['2', '1', '0', '0']);
    });

    test('a linha de Total usa os totais de cada periodo', () => {
        const linha = html().split('<tr').find(l => l.includes('>Total<'));
        const valores = (linha.match(/center;">(\d+)</g) || []).map(m => m.replace(/\D/g, ''));
        assert.deepStrictEqual(valores, ['5', '3', '1', '0']);
    });

    test('escapa o nome da categoria', () => {
        const st = { all: pat({ 'A & B <x>': 1 }), last10: pat({}), recent: pat({}), custom: pat({}) };
        assert.ok(R.corpoTabelaContagens(st, 'patents', 'statusCounts').includes('A &amp; B &lt;x&gt;'));
    });

    test('serve igual para eventos, que usam outro mapa', () => {
        const ev = (c) => ({ events: { typeCounts: c, total: Object.values(c).reduce((a, b) => a + b, 0) } });
        const st = { all: ev({ 'Painel': 2 }), last10: ev({ 'Painel': 1 }), recent: ev({}), custom: ev({}) };
        assert.ok(R.corpoTabelaContagens(st, 'events', 'typeCounts').includes('Painel'));
    });

    test('entrada sem o campo esperado devolve vazio, sem lancar', () => {
        assert.strictEqual(R.corpoTabelaContagens({ all: {} }, 'patents', 'statusCounts'), '');
        assert.strictEqual(R.corpoTabelaContagens(null, 'patents', 'statusCounts'), '');
    });
});

// A linha de orientacao do CV Lattes traz aluno, titulo, ano e instituicao num texto
// so. Os casos abaixo sao linhas REAIS dos curriculos de test_pages.
describe('camposDaOrientacao', () => {
    const CONCLUIDA = {
        category: 'Dissertação de mestrado', status: 'Concluída', year: 2023,
        institution: 'Universidade Federal do Ceará',
        reference: 'Otávio Peixoto Furtado. Low temperature structural phase transitions of the '
            + 'lead-free hybrid vacancy-ordered perovskite (DMA)2SnBr6". 2023. Dissertação '
            + '(Mestrado em Física) - Universidade Federal do Ceará, Coordenação de '
            + 'Aperfeiçoamento de Pessoal de Nível Superior. Orientador: Alejandro Pedro Ayala.'
    };

    test('separa os cinco campos de uma orientacao concluida', () => {
        const c = R.camposDaOrientacao(CONCLUIDA);
        assert.strictEqual(c.aluno, 'Otávio Peixoto Furtado');
        assert.ok(c.titulo.startsWith('Low temperature structural phase transitions'));
        assert.ok(!c.titulo.includes('2023'));
        assert.strictEqual(c.instituicao, 'Universidade Federal do Ceará');
        assert.strictEqual(c.ano, 2023);
        assert.strictEqual(c.tipo, 'Dissertação de mestrado');
    });

    // "Cláudio de Oliveira A. Castro": cortar no primeiro ponto daria "Cláudio de
    // Oliveira A" como aluno e jogaria "Castro" para dentro do titulo.
    test('nome com inicial abreviada nao e cortado no ponto da abreviatura', () => {
        const c = R.camposDaOrientacao({
            category: 'Tese de doutorado', status: 'Em andamento', year: NaN, institution: '',
            reference: 'Cláudio de Oliveira A. Castro. Desenvolvimento de células solares a base '
                + 'de perovskitas. Início: 2024. Tese (Doutorado em Física) - Universidade Federal '
                + 'do Ceará, Conselho Nacional de Desenvolvimento Científico e Tecnológico. (Orientador).'
        });
        assert.strictEqual(c.aluno, 'Cláudio de Oliveira A. Castro');
        assert.strictEqual(c.titulo, 'Desenvolvimento de células solares a base de perovskitas');
        assert.strictEqual(c.ano, 2024);
    });

    // O ano lido e o de INICIO, e quem separa as em andamento das concluidas e a flag —
    // o tipo fica com a categoria limpa, porque a secao "Em andamento" ja diz o resto.
    test('em andamento le o ano de inicio e marca a flag', () => {
        const c = R.camposDaOrientacao({
            category: 'Dissertação de mestrado', status: 'Em andamento', year: NaN, institution: '',
            reference: 'Felipe Alison Costa Alves. Determinação do gap de energia sob condições '
                + 'extremas. Início: 2025. Dissertação (Mestrado profissional em Física) - '
                + 'Universidade Federal do Ceará, CAPES. (Orientador).'
        });
        assert.strictEqual(c.ano, 2025);
        assert.strictEqual(c.tipo, 'Dissertação de mestrado');
        assert.strictEqual(c.emAndamento, true);
    });

    // A supervisao de pos-doutorado costuma vir sem titulo nenhum.
    test('sem titulo devolve o campo vazio, e nao parte do nome', () => {
        const c = R.camposDaOrientacao({
            category: 'Supervisão de pós-doutorado', status: 'Em andamento', year: NaN, institution: '',
            reference: 'Laura Maria Teodorio Vidal. Início: 2024. Universidade Federal do Ceará, '
                + 'Financiadora de Estudos e Projetos.'
        });
        assert.strictEqual(c.aluno, 'Laura Maria Teodorio Vidal');
        assert.strictEqual(c.titulo, '');
        assert.strictEqual(c.instituicao, 'Universidade Federal do Ceará');
        assert.strictEqual(c.ano, 2024);
    });

    // "Início: 2026 - UFJF": o ano nao e seguido de ponto, e a captura devolve
    // institution vazia. A lista tem de achar a instituicao mesmo assim.
    test('acha a instituicao quando o ano e seguido de travessao', () => {
        const c = R.camposDaOrientacao({
            category: 'Iniciação científica', status: 'Em andamento', year: NaN, institution: '',
            reference: 'Amanda Soares Porfírio. Síntese e caracterização de pontos de carbono: um '
                + 'estudo teórico experimental. Início: 2026 - Universidade Federal de Juiz de Fora, '
                + 'Fundação de Amparo à Pesquisa do Estado de Minas Gerais. (Orientador).'
        });
        assert.strictEqual(c.instituicao, 'Universidade Federal de Juiz de Fora');
        assert.strictEqual(c.ano, 2026);
    });

    test('o ano do registro tem precedencia sobre o texto', () => {
        const c = R.camposDaOrientacao(Object.assign({}, CONCLUIDA, { year: 2021 }));
        assert.strictEqual(c.ano, 2021);
    });

    test('entrada vazia nao quebra', () => {
        const c = R.camposDaOrientacao(null);
        assert.strictEqual(c.aluno, '');
        assert.strictEqual(c.titulo, '');
        assert.strictEqual(c.tipo, 'Outras');
    });
});

describe('orientacoesAgrupadas', () => {
    const item = (nome, ano, cat, status) => ({
        category: cat, status: status || 'Concluída', year: ano, institution: 'UFC',
        reference: nome + '. Titulo qualquer. ' + ano + '. ' + cat + ' (X em Y) - UFC, CAPES.'
    });
    const emCurso = (nome, ano, cat) => item(nome, ano, cat, 'Em andamento');
    const titulos = (blocos) => blocos.map(b => b.titulo);

    test('por ano: anos em ordem decrescente', () => {
        const b = R.orientacoesAgrupadas([item('Ana Alves', 2019, 'Tese de doutorado'),
                                          item('Bruno Braga', 2024, 'Tese de doutorado'),
                                          item('Carla Costa', 2021, 'Tese de doutorado')], 100, 2026, 'ano');
        assert.deepStrictEqual(titulos(b), ['2024', '2021', '2019']);
    });

    // A secao Em andamento vem ANTES do primeiro ano: uma tese que comecou em 2023 e
    // continua em curso nao e producao de 2023.
    test('por ano: Em andamento abre a lista, antes do primeiro ano', () => {
        const b = R.orientacoesAgrupadas([item('Ana Alves', 2024, 'Tese de doutorado'),
                                          emCurso('Bruno Braga', 2023, 'Tese de doutorado')], 100, 2026, 'ano');
        assert.deepStrictEqual(titulos(b), ['Em andamento', '2024']);
        assert.strictEqual(b[0].grupos[0].itens[0].aluno, 'Bruno Braga');
    });

    test('por ano: dentro do ano as categorias vao da mais graduada para a menos', () => {
        const b = R.orientacoesAgrupadas([
            item('Ana Alves', 2024, 'Iniciação científica'),
            item('Bruno Braga', 2024, 'Tese de doutorado'),
            item('Carla Costa', 2024, 'Supervisão de pós-doutorado'),
            item('Diego Dias', 2024, 'Dissertação de mestrado')
        ], 100, 2026, 'ano');
        assert.deepStrictEqual(b[0].grupos.map(g => g.titulo), [
            'Supervisão de pós-doutorado', 'Tese de doutorado',
            'Dissertação de mestrado', 'Iniciação científica'
        ]);
    });

    test('por categoria: categorias no primeiro nivel, anos no segundo', () => {
        const b = R.orientacoesAgrupadas([
            item('Ana Alves', 2019, 'Dissertação de mestrado'),
            item('Bruno Braga', 2024, 'Tese de doutorado'),
            item('Carla Costa', 2021, 'Tese de doutorado')
        ], 100, 2026, 'categoria');
        assert.deepStrictEqual(titulos(b), ['Tese de doutorado', 'Dissertação de mestrado']);
        assert.deepStrictEqual(b[0].grupos.map(g => g.titulo), ['2024', '2021']);
    });

    test('por categoria: Em andamento abre cada categoria', () => {
        const b = R.orientacoesAgrupadas([item('Ana Alves', 2024, 'Tese de doutorado'),
                                          emCurso('Bruno Braga', 2023, 'Tese de doutorado')], 100, 2026, 'categoria');
        assert.deepStrictEqual(b[0].grupos.map(g => g.titulo), ['Em andamento', '2024']);
    });

    test('a ordem padrao e por ano', () => {
        const itens = [item('Ana Alves', 2024, 'Tese de doutorado')];
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas(itens, 100, 2026)),
                               titulos(R.orientacoesAgrupadas(itens, 100, 2026, 'ano')));
    });

    test('dentro do grupo os alunos saem em ordem alfabetica', () => {
        const b = R.orientacoesAgrupadas([item('Zulmira Xavier', 2024, 'Tese de doutorado'),
                                          item('Ana Yamada', 2024, 'Tese de doutorado')], 100, 2026, 'ano');
        assert.deepStrictEqual(b[0].grupos[0].itens.map(i => i.aluno), ['Ana Yamada', 'Zulmira Xavier']);
    });

    test('o filtro de anos corta as concluidas pelo ano atual', () => {
        const itens = [item('Ana Alves', 2026, 'Tese de doutorado'), item('Bruno Braga', 2018, 'Tese de doutorado')];
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas(itens, 3, 2026, 'ano')), ['2026']);
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas(itens, 100, 2026, 'ano')), ['2026', '2018']);
    });

    // Zero nao e atalho para "tudo": zero ano de recuo e o ano corrente sozinho, igual
    // ao campo "Periodo (anos)" da lista de publicacoes. Para ver tudo poe-se um numero
    // grande; so o campo vazio (NaN) desliga o corte.
    test('zero ano de recuo e o ano corrente sozinho', () => {
        const itens = [item('Ana Alves', 2026, 'Tese de doutorado'), item('Bruno Braga', 2025, 'Tese de doutorado')];
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas(itens, 0, 2026, 'ano')), ['2026']);
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas(itens, '', 2026, 'ano')), ['2026', '2025']);
    });

    // Filtrar as em andamento pelo ano de inicio esconderia justamente os doutorados
    // longos, que sao os que mais interessam num relatorio de equipe.
    test('o filtro de anos NAO corta as em andamento', () => {
        const b = R.orientacoesAgrupadas([emCurso('Ana Alves', 2015, 'Tese de doutorado')], 3, 2026, 'ano');
        assert.deepStrictEqual(titulos(b), ['Em andamento']);
    });

    // Num relatorio de equipe o orientador e o coorientador listam o mesmo aluno.
    test('mesmo aluno, ano e titulo entram uma vez so', () => {
        const a = item('Joao Silva', 2024, 'Tese de doutorado');
        assert.strictEqual(R.orientacoesAgrupadas([a, Object.assign({}, a)], 100, 2026, 'ano')[0].total, 1);
    });

    test('a mesma pessoa concluida e em andamento sao registros diferentes', () => {
        const fim = item('Joao Silva', 2024, 'Tese de doutorado');
        const curso = emCurso('Joao Silva', 2024, 'Tese de doutorado');
        assert.deepStrictEqual(titulos(R.orientacoesAgrupadas([fim, curso], 100, 2026, 'ano')),
                               ['Em andamento', '2024']);
    });

    test('concluida sem ano legivel fica de fora', () => {
        const semAno = { category: 'Tese de doutorado', status: 'Concluída', year: NaN,
                         institution: '', reference: 'Fulano de Tal. Sem ano nenhum aqui.' };
        assert.deepStrictEqual(R.orientacoesAgrupadas([semAno], 100, 2026, 'ano'), []);
    });

    test('aceita tanto o array cru quanto o objeto com .raw', () => {
        const i = item('Ana Alves', 2024, 'Tese de doutorado');
        assert.strictEqual(R.orientacoesAgrupadas({ raw: [i] }, 100, 2026, 'ano').length, 1);
        assert.deepStrictEqual(R.orientacoesAgrupadas(null, 100, 2026, 'ano'), []);
    });
});

describe('orientacaoEmLinha', () => {
    test('os cinco campos na ordem pedida, separados por ponto', () => {
        assert.strictEqual(
            R.orientacaoEmLinha({ aluno: 'Ana Souza', titulo: 'Um titulo', instituicao: 'UFC',
                                  ano: 2024, tipo: 'Tese de doutorado', emAndamento: false }),
            'Ana Souza. Um titulo. UFC. 2024. Tese de doutorado');
    });

    test('em andamento diz que o ano e o de inicio', () => {
        assert.ok(R.orientacaoEmLinha({ aluno: 'Ana', titulo: '', instituicao: 'UFC',
                                        ano: 2023, tipo: 'Tese de doutorado', emAndamento: true })
            .includes('início 2023'));
    });

    // O pos-doutorado costuma vir sem titulo; sem o filtro sobraria ".." na frase.
    test('campo vazio some, em vez de deixar pontos soltos', () => {
        const l = R.orientacaoEmLinha({ aluno: 'Ana', titulo: '', instituicao: 'UFC',
                                        ano: 2024, tipo: 'Supervisão de pós-doutorado', emAndamento: false });
        assert.strictEqual(l, 'Ana. UFC. 2024. Supervisão de pós-doutorado');
        assert.ok(!l.includes('..'));
    });

    test('entrada vazia devolve string vazia', () => {
        assert.strictEqual(R.orientacaoEmLinha(null), '');
    });
});

describe('orientacoesEmTexto', () => {
    const blocos = () => R.orientacoesAgrupadas([
        { category: 'Tese de doutorado', status: 'Concluída', year: 2024, institution: 'UFC',
          reference: 'Ana Souza. Um titulo. 2024. Tese (Doutorado em Física) - UFC, CAPES.' },
        { category: 'Tese de doutorado', status: 'Em andamento', year: 2023, institution: 'UFC',
          reference: 'Bruno Lima. Outro titulo. Início: 2023. Tese (Doutorado em Física) - UFC, CAPES.' }
    ], 100, 2026, 'ano');

    test('leva os titulos das secoes, na ordem da tela', () => {
        const linhas = R.orientacoesEmTexto(blocos()).split('\n').filter(l => l !== '');
        assert.strictEqual(linhas[0], 'Em andamento');
        assert.ok(linhas[2].trim().startsWith('Bruno Lima'));
        assert.strictEqual(linhas[3], '2024');
        assert.ok(linhas[5].trim().startsWith('Ana Souza'));
    });

    // Numero colado num documento vira texto fixo: inserir ou tirar uma linha depois
    // obrigaria a renumerar tudo a mao. Quem numera e o editor de texto.
    test('por padrao NAO numera', () => {
        assert.ok(!/^\s*\d+\.\s/m.test(R.orientacoesEmTexto(blocos())));
    });

    test('a numeracao continua existe, mas so quando pedida', () => {
        const linhas = R.orientacoesEmTexto(blocos(), { numerar: true }).split('\n').filter(l => l !== '');
        assert.ok(linhas[2].trim().startsWith('1. Bruno Lima'));
        assert.ok(linhas[5].trim().startsWith('2. Ana Souza'));
    });

    test('reiniciar recomeca a numeracao a cada grupo', () => {
        const linhas = R.orientacoesEmTexto(blocos(), { numerar: true, reiniciar: true }).split('\n').filter(l => l !== '');
        assert.ok(linhas[2].trim().startsWith('1. Bruno Lima'));
        assert.ok(linhas[5].trim().startsWith('1. Ana Souza'));
    });

    test('lista vazia devolve texto vazio', () => {
        assert.strictEqual(R.orientacoesEmTexto([]), '');
        assert.strictEqual(R.orientacoesEmTexto(null), '');
    });
});

// A planilha de producoes do efomento vem em colunas, entao os campos chegam
// separados. Quebrar o `reference` dela daria "Titulo. Instituicao. Curso" como
// titulo — os campos prontos tem de vencer.
describe('camposDaOrientacao com a planilha de producoes', () => {
    const DA_PLANILHA = {
        category: 'Dissertação de mestrado', status: 'Concluída', year: 2022,
        student: 'Marina Ferreira Lima',
        title: 'Estudo de perovskitas híbridas',
        institution: 'Universidade Federal do Ceará',
        course: 'Física',
        reference: 'Marina Ferreira Lima. Estudo de perovskitas híbridas. '
            + 'Universidade Federal do Ceará. Física. 2022'
    };

    test('usa os campos ja separados em vez de quebrar o texto', () => {
        const c = R.camposDaOrientacao(DA_PLANILHA);
        assert.strictEqual(c.aluno, 'Marina Ferreira Lima');
        assert.strictEqual(c.titulo, 'Estudo de perovskitas híbridas');
        assert.strictEqual(c.instituicao, 'Universidade Federal do Ceará');
        assert.strictEqual(c.ano, 2022);
    });

    test('orientacao sem titulo na planilha nao herda texto do reference', () => {
        const c = R.camposDaOrientacao(Object.assign({}, DA_PLANILHA, { title: '' }));
        assert.strictEqual(c.aluno, 'Marina Ferreira Lima');
        assert.strictEqual(c.titulo, '');
    });
});

// A instituicao so e derivada do texto quando a captura nao trouxe o campo. Os quatro
// casos abaixo sao as formas que aparecem nos CVs de test_pages, e cada um quebrava
// uma versao anterior da regra.
describe('_instituicaoDaOrientacao', () => {
    const semCaptura = (ref) => R.camposDaOrientacao({
        category: 'X', status: 'Concluída', year: NaN, institution: '', reference: ref
    }).instituicao;

    test('natureza com area entre parenteses', () => {
        assert.strictEqual(
            semCaptura('Ana Souza. Um titulo. 2023. Dissertação (Mestrado em Física) - '
                + 'Universidade Federal do Ceará, Coordenação de Aperfeiçoamento de Pessoal.'),
            'Universidade Federal do Ceará');
    });

    // O travessao tambem aparece DENTRO do nome da financiadora; parar na virgula e o
    // que impede a lista de exibir "MA" como instituicao.
    test('travessao dentro do nome da financiadora nao rouba a vaga', () => {
        assert.strictEqual(
            semCaptura('Ariel Nonato Almeida de Abreu Silva. 2022. Universidade Federal do Ceará, '
                + 'Fundação de Amparo à Pesquisa ao Desenv. Científico e Tecnológico - MA. '
                + 'Alejandro Pedro Ayala.'),
            'Universidade Federal do Ceará');
    });

    test('natureza sem parenteses, separada so por travessao', () => {
        assert.strictEqual(
            semCaptura('Maria Silmara Alves de Santana. Engenharia de cristais. 2013. '
                + 'Orientação de outra natureza - Universidade Federal do Ceará, '
                + 'Fundação Cearense de Apoio ao Desenvolvimento.'),
            'Universidade Federal do Ceará');
    });

    // Sem financiadora nao ha virgula, e o texto emenda direto em "Orientador:".
    test('sem financiadora, corta no ponto antes do orientador', () => {
        assert.strictEqual(
            semCaptura('Manoel Florindo Júnior. Resinas odontológicas. Início: 2023. '
                + 'Tese (Doutorado em Física) - Universidade Federal do Ceará. (Orientador).'),
            'Universidade Federal do Ceará');
    });

    test('texto sem ano nenhum nao inventa instituicao', () => {
        assert.strictEqual(semCaptura('Fulano de Tal. Sem ano aqui.'), '');
    });
});

// Muita gente digita nome e titulo no Lattes em CAIXA ALTA. Numa lista para colar num
// documento isso grita, entao a caixa e normalizada — mas so quando o texto todo esta
// em maiuscula, para nunca estragar quem escreveu direito.
describe('_normalizarCaixa', () => {
    test('nome inteiro em maiuscula vira caixa de titulo', () => {
        assert.strictEqual(R._normalizarCaixa('MARIA FERNANDA OLIVEIRA MARTÍNEZ'),
                           'Maria Fernanda Oliveira Martínez');
    });

    test('conectivo no meio do nome fica em minuscula', () => {
        assert.strictEqual(R._normalizarCaixa('DIOGO RUBIO SANT ANNA DAS DORES'),
                           'Diogo Rubio Sant Anna das Dores');
    });

    test('a primeira palavra nunca e rebaixada, mesmo sendo conectivo', () => {
        assert.strictEqual(R._normalizarCaixa('DAS NEVES SILVA JUNIOR'), 'Das Neves Silva Junior');
    });

    // Caixa de TITULO, e nao de frase: em caixa de frase "RAMAN" viraria "raman", que
    // para quem le e erro visivel.
    test('sobrenome dentro do titulo mantem a maiuscula', () => {
        assert.strictEqual(R._normalizarCaixa('ESTUDO POR ESPECTROSCOPIA RAMAN'),
                           'Estudo por Espectroscopia Raman');
    });

    test('conectivo em ingles tambem e rebaixado', () => {
        assert.strictEqual(R._normalizarCaixa('EXPLORING THE PROPERTIES OF HALIDE PEROVSKITES'),
                           'Exploring the Properties of Halide Perovskites');
    });

    // Formula quimica: a palavra ja tem minuscula, ou tem digito. Nos dois casos passa
    // intacta, senao "CsPbBr" viraria "Cspbbr".
    test('formula quimica no meio do titulo passa intacta', () => {
        const fora = R._normalizarCaixa('SÍNTESE DE NANOCRISTAIS DE PEROVSKITA CsPbBr 3 VIA LARP');
        assert.ok(fora.includes('CsPbBr'));
        assert.ok(fora.startsWith('Síntese de Nanocristais'));
    });

    test('palavra com digito nao e tocada', () => {
        assert.ok(R._normalizarCaixa('PROPRIEDADES DE Rb2InCl5 POR RAMAN').includes('Rb2InCl5'));
    });

    test('texto escrito normalmente nao e tocado', () => {
        const t = 'Determinação do gap de energia sob condições extremas';
        assert.strictEqual(R._normalizarCaixa(t), t);
        const misto = 'Low temperature transitions of the perovskite (DMA)2SnBr6';
        assert.strictEqual(R._normalizarCaixa(misto), misto);
    });

    test('sigla curta e texto vazio nao quebram', () => {
        assert.strictEqual(R._normalizarCaixa('UFC'), 'UFC');   // menos de 4 letras: intacto
        assert.strictEqual(R._normalizarCaixa(''), '');
        assert.strictEqual(R._normalizarCaixa(null), '');
    });
});

// O orientador sai do dono do CV de onde a linha veio. E a unica fonte que serve para
// as orientacoes em andamento, cujo texto diz so "(Orientador)." sem nome.
describe('orientador da orientacao', () => {
    const base = (extra) => Object.assign({
        category: 'Tese de doutorado', status: 'Concluída', year: 2020, institution: 'UFC',
        reference: 'Ana Souza. Um titulo. 2020. Tese (Doutorado em Física) - UFC, CAPES. '
            + 'Orientador: Carlos Pereira.'
    }, extra || {});

    test('o dono do CV vence o nome escrito no texto', () => {
        const c = R.camposDaOrientacao(base({ _orientador: 'Alejandro Pedro Ayala' }));
        assert.deepStrictEqual(c.orientadores, [{ nome: 'Alejandro Pedro Ayala', coorientador: false }]);
    });

    test('sem o dono do CV, le o nome do fim da linha', () => {
        const c = R.camposDaOrientacao(base());
        assert.deepStrictEqual(c.orientadores, [{ nome: 'Carlos Pereira', coorientador: false }]);
    });

    test('em andamento nao tem nome no texto, e so o dono do CV resolve', () => {
        const emCurso = {
            category: 'Tese de doutorado', status: 'Em andamento', year: NaN, institution: '',
            reference: 'Ana Souza. Um titulo. Início: 2024. Tese (Doutorado em Física) - UFC. (Orientador).',
            _orientador: 'Alejandro Pedro Ayala'
        };
        assert.deepStrictEqual(R.camposDaOrientacao(emCurso).orientadores,
                               [{ nome: 'Alejandro Pedro Ayala', coorientador: false }]);
    });

    test('nome do orientador em caixa alta tambem e normalizado', () => {
        const c = R.camposDaOrientacao(base({ _orientador: 'ALEJANDRO PEDRO AYALA' }));
        assert.strictEqual(c.orientadores[0].nome, 'Alejandro Pedro Ayala');
    });

    // "(Coorientador)" sai da categoria: a coorientacao agora aparece por nome no fim
    // da linha, e manter a marca ali partiria o mesmo trabalho em duas categorias.
    test('coorientacao e marcada na pessoa, e nao na categoria', () => {
        const c = R.camposDaOrientacao({
            category: 'Tese de doutorado (Coorientador)', status: 'Concluída', year: 2014,
            institution: 'UFC', _orientador: 'Alejandro Pedro Ayala',
            reference: 'Ana Souza. Um titulo. 2014. Tese (Doutorado em Física) - UFC, . '
                + 'Coorientador: Alejandro Pedro Ayala.'
        });
        assert.strictEqual(c.tipo, 'Tese de doutorado');
        assert.deepStrictEqual(c.orientadores, [{ nome: 'Alejandro Pedro Ayala', coorientador: true }]);
    });
});

describe('textoDeOrientadores', () => {
    test('um orientador', () => {
        assert.strictEqual(R.textoDeOrientadores([{ nome: 'Ana', coorientador: false }]),
                           'Orientador: Ana');
    });
    test('orientador e coorientador saem separados', () => {
        assert.strictEqual(
            R.textoDeOrientadores([{ nome: 'Ana', coorientador: false },
                                   { nome: 'Bruno', coorientador: true }]),
            'Orientador: Ana; Coorientador: Bruno');
    });
    test('mais de um vira plural', () => {
        assert.strictEqual(
            R.textoDeOrientadores([{ nome: 'Ana', coorientador: false },
                                   { nome: 'Bruno', coorientador: false }]),
            'Orientadores: Ana, Bruno');
    });
    test('lista vazia devolve string vazia', () => {
        assert.strictEqual(R.textoDeOrientadores([]), '');
        assert.strictEqual(R.textoDeOrientadores(null), '');
    });
});

// A coorientacao so aparece quando os DOIS CVs estao no relatorio: a mesma orientacao
// chega duas vezes, uma por cada CV, e e a juncao das duas que revela o par.
describe('coorientacao entre CVs da equipe', () => {
    const linha = (dono, coorientou) => ({
        category: coorientou ? 'Tese de doutorado (Coorientador)' : 'Tese de doutorado',
        status: 'Concluída', year: 2020, institution: 'UFC', _orientador: dono,
        reference: 'Ana Souza. Estudo de perovskitas. 2020. Tese (Doutorado em Física) - UFC, CAPES. '
            + (coorientou ? 'Coorientador: ' : 'Orientador: ') + dono + '.'
    });

    test('as duas vias viram uma linha so, com os dois nomes', () => {
        const b = R.orientacoesAgrupadas([linha('Alejandro Ayala', false),
                                          linha('Zélia Ludwig', true)], 100, 2026, 'ano');
        assert.strictEqual(b[0].total, 1);
        const o = b[0].grupos[0].itens[0];
        assert.deepStrictEqual(o.orientadores, [
            { nome: 'Alejandro Ayala', coorientador: false },
            { nome: 'Zélia Ludwig', coorientador: true }
        ]);
        assert.ok(R.orientacaoEmLinha(o).endsWith('Orientador: Alejandro Ayala; Coorientador: Zélia Ludwig'));
    });

    test('a ordem em que os CVs entram nao muda o resultado', () => {
        const b = R.orientacoesAgrupadas([linha('Zélia Ludwig', true),
                                          linha('Alejandro Ayala', false)], 100, 2026, 'ano');
        assert.strictEqual(R.textoDeOrientadores(b[0].grupos[0].itens[0].orientadores),
                           'Orientador: Alejandro Ayala; Coorientador: Zélia Ludwig');
    });

    // O mesmo CV importado duas vezes nao pode virar "Orientadores: Fulano, Fulano".
    test('a mesma pessoa nao entra duas vezes', () => {
        const b = R.orientacoesAgrupadas([linha('Alejandro Ayala', false),
                                          linha('Alejandro Ayala', false)], 100, 2026, 'ano');
        assert.strictEqual(b[0].grupos[0].itens[0].orientadores.length, 1);
    });

    // Se a pessoa aparece como orientadora numa via e coorientadora noutra, vale o papel
    // mais forte — senao ela seria listada como coorientadora do proprio aluno.
    test('orientador vence coorientador para a mesma pessoa', () => {
        const b = R.orientacoesAgrupadas([linha('Alejandro Ayala', true),
                                          linha('Alejandro Ayala', false)], 100, 2026, 'ano');
        assert.deepStrictEqual(b[0].grupos[0].itens[0].orientadores,
                               [{ nome: 'Alejandro Ayala', coorientador: false }]);
    });
});

// A lista de publicacoes devolve blocos no MESMO formato da de orientacoes
// ({ titulo, grupos, total }), porque as duas passam pelo mesmo desenhista.
describe('publicacoesAgrupadas', () => {
    const pub = (ano, jif, ref) => ({ year: ano, jif: jif, reference: ref || ('Artigo de ' + ano) });

    test('um bloco por ano, do mais recente para o mais antigo', () => {
        const b = R.publicacoesAgrupadas([pub(2019, 1), pub(2024, 1), pub(2021, 1)], 100, 2026);
        assert.deepStrictEqual(b.map(x => x.titulo), ['2024', '2021', '2019']);
    });

    test('dentro do ano, do maior JCR para o menor', () => {
        const b = R.publicacoesAgrupadas([pub(2024, 2.5, 'baixo'), pub(2024, 9.1, 'alto')], 100, 2026);
        assert.deepStrictEqual(b[0].grupos[0].itens.map(p => p.reference), ['alto', 'baixo']);
    });

    // Sem segundo nivel: um grupo unico e sem nome, que o desenhista nao titula.
    test('cada ano traz um grupo unico e sem titulo', () => {
        const b = R.publicacoesAgrupadas([pub(2024, 1)], 100, 2026);
        assert.strictEqual(b[0].grupos.length, 1);
        assert.strictEqual(b[0].grupos[0].titulo, '');
        assert.strictEqual(b[0].total, 1);
    });

    test('o filtro de anos corta pelo ano atual', () => {
        const itens = [pub(2026, 1), pub(2018, 1)];
        assert.deepStrictEqual(R.publicacoesAgrupadas(itens, 3, 2026).map(x => x.titulo), ['2026']);
        assert.deepStrictEqual(R.publicacoesAgrupadas(itens, 100, 2026).map(x => x.titulo), ['2026', '2018']);
    });

    // Comportamento antigo da lista, preservado: zero ano de recuo e o ano corrente
    // sozinho, e nao "tudo".
    test('zero ano de recuo e o ano corrente sozinho', () => {
        const itens = [pub(2026, 1), pub(2025, 1)];
        assert.deepStrictEqual(R.publicacoesAgrupadas(itens, 0, 2026).map(x => x.titulo), ['2026']);
        assert.deepStrictEqual(R.publicacoesAgrupadas(itens, '', 2026).map(x => x.titulo), ['2026', '2025']);
    });

    test('ordem por JCR: bloco unico, maior primeiro, empate pelo ano mais recente', () => {
        const b = R.publicacoesAgrupadas([pub(2020, 2, 'a'), pub(2024, 9, 'b'), pub(2019, 5, 'c'), pub(2023, 5, 'd')], 100, 2026, 'jcr');
        assert.strictEqual(b.length, 1);
        assert.strictEqual(b[0].total, 4);
        assert.deepStrictEqual(b[0].grupos[0].itens.map(p => p.reference), ['b', 'd', 'c', 'a']);
    });

    // WoS e Scopus contam quase os mesmos artigos: vale o maior dos dois, nao a soma
    test('ordem por citacoes usa o maior entre WoS e Scopus', () => {
        const c = (ref, wos, scopus) => Object.assign(pub(2024, 1, ref), { wosCitations: wos, scopusCitations: scopus });
        const b = R.publicacoesAgrupadas([c('x', 10, 12), c('y', 15, 0), c('z', 0, 0)], 100, 2026, 'citacoes');
        assert.deepStrictEqual(b[0].grupos[0].itens.map(p => p.reference), ['y', 'x', 'z']);
    });

    test('ordem por JCR respeita o periodo e nao cria bloco vazio', () => {
        assert.deepStrictEqual(R.publicacoesAgrupadas([pub(2010, 3)], 3, 2026, 'jcr'), []);
    });

    test('publicacao sem ano fica de fora, e entrada invalida nao quebra', () => {
        assert.deepStrictEqual(R.publicacoesAgrupadas([{ jif: 3 }], 100, 2026), []);
        assert.deepStrictEqual(R.publicacoesAgrupadas(null, 100, 2026), []);
        assert.deepStrictEqual(R.publicacoesAgrupadas([null], 100, 2026), []);
    });
});

describe('_referenciaLimpa', () => {
    // O relatorio ja mostra JCR e citacoes em separado; repeti-los dentro da referencia
    // so polui a linha que vai para o documento.
    test('tira numero da lista, fator de impacto e citacoes', () => {
        assert.strictEqual(
            R._referenciaLimpa({ reference: '12. SILVA, A. Titulo do artigo. Revista X, 2024. '
                + 'Fator de Impacto: 4.510 (2024) Citações: 7|9' }),
            'SILVA, A. Titulo do artigo. Revista X, 2024.');
    });

    test('tira tambem o "Não classificado"', () => {
        assert.strictEqual(R._referenciaLimpa({ reference: 'SILVA, A. Artigo. Não classificado (2 autores)' }),
                           'SILVA, A. Artigo.');
    });

    test('sem reference, monta a partir de titulo, periodico e ano', () => {
        assert.strictEqual(R._referenciaLimpa({ paperTitle: 'Um artigo', journalName: 'Rev X', year: 2024 }),
                           'Um artigo. Rev X. 2024');
    });

    test('sem nada devolve o aviso, e entrada vazia nao quebra', () => {
        assert.strictEqual(R._referenciaLimpa({}), 'Referência indisponível');
        assert.strictEqual(R._referenciaLimpa(null), '');
    });
});

describe('publicacaoEmLinha', () => {
    const P = { year: 2024, jif: 4.51, wosCitations: 7, scopusCitations: 9, doi: '10.1000/xyz',
                reference: 'SILVA, A. Titulo. Rev X, 2024.' };

    test('leva os extras que as caixas de selecao deixam ver', () => {
        assert.strictEqual(R.publicacaoEmLinha(P, {}),
            'SILVA, A. Titulo. Rev X, 2024. | JCR: 4.510 | Citações: WoS: 7 / Scopus: 9 | DOI: 10.1000/xyz');
    });

    test('caixa desmarcada tira o extra correspondente', () => {
        assert.strictEqual(R.publicacaoEmLinha(P, { jcr: false, citacoes: false, doi: false }),
                           'SILVA, A. Titulo. Rev X, 2024.');
    });

    test('sem JCR, sem citacoes e sem DOI sobra so a referencia', () => {
        assert.strictEqual(R.publicacaoEmLinha({ year: 2024, jif: 0, reference: 'SILVA, A. Titulo.' }, {}),
                           'SILVA, A. Titulo.');
    });

    test('entrada vazia devolve string vazia', () => {
        assert.strictEqual(R.publicacaoEmLinha(null, {}), '');
    });
});

describe('publicacoesEmTexto', () => {
    const blocos = () => R.publicacoesAgrupadas([
        { year: 2024, jif: 0, reference: 'SILVA, A. Artigo de 2024.' },
        { year: 2023, jif: 0, reference: 'SOUZA, B. Artigo de 2023.' }
    ], 100, 2026);

    test('leva o ano como titulo de secao', () => {
        const linhas = R.publicacoesEmTexto(blocos()).split('\n').filter(l => l !== '');
        assert.strictEqual(linhas[0], '2024');
        assert.ok(linhas[1].trim().startsWith('SILVA, A.'));
        assert.strictEqual(linhas[2], '2023');
    });

    // Mesma regra da lista de orientacoes: numero colado num documento vira texto fixo.
    test('por padrao NAO numera', () => {
        assert.ok(!/^\s*\d+\.\s/m.test(R.publicacoesEmTexto(blocos())));
    });

    test('a numeracao continua existe, mas so quando pedida', () => {
        const linhas = R.publicacoesEmTexto(blocos(), { numerar: true }).split('\n').filter(l => l !== '');
        assert.ok(linhas[1].trim().startsWith('1. SILVA'));
        assert.ok(linhas[3].trim().startsWith('2. SOUZA'));
    });

    test('reiniciar recomeca a numeracao a cada ano', () => {
        const linhas = R.publicacoesEmTexto(blocos(), { numerar: true, reiniciar: true }).split('\n').filter(l => l !== '');
        assert.ok(linhas[1].trim().startsWith('1. SILVA'));
        assert.ok(linhas[3].trim().startsWith('1. SOUZA'));
    });

    test('lista vazia devolve texto vazio', () => {
        assert.strictEqual(R.publicacoesEmTexto([]), '');
        assert.strictEqual(R.publicacoesEmTexto(null), '');
    });
});

// A lista de autores do Lattes costuma vir em CAIXA ALTA, as vezes misturada com nomes
// ja escritos direito. O corte entre autores e titulo e o MESMO que a captura usa para
// contar autores (lattes_parser: bruto.indexOf(doCvuri.titulo)), e o titulo esta gravado
// no registro — entao isto vale para os CVs que ja estao no banco, sem reimportar.
describe('normalizacao da caixa dos autores', () => {
    const TITULO = 'About the strain-coupled molecular dynamics in the ferroelastic phase transition';
    const pub = (autores) => ({
        paperTitle: TITULO,
        reference: autores + ' . ' + TITULO + '. JOURNAL OF MOLECULAR STRUCTURE , v. 1349, p. 143739, 2026.'
    });

    test('autor em caixa alta vira caixa de titulo, e a inicial continua maiuscula', () => {
        assert.ok(R._referenciaLimpa(pub('NONATO, A. ; PASCHOAL, C.W.A.'))
            .startsWith('Nonato, A. ; Paschoal, C.W.A.'));
    });

    // A decisao e por AUTOR, e nao pelo bloco todo: numa lista misturada quem ja esta
    // certo nao pode ser reescrito.
    test('autor que ja esta escrito direito fica intacto', () => {
        assert.ok(R._referenciaLimpa(pub('NONATO, A. ; Silva, R.X. ; Ayala, Alejandro Pedro'))
            .startsWith('Nonato, A. ; Silva, R.X. ; Ayala, Alejandro Pedro'));
    });

    test('conectivo no meio do nome cai para minuscula', () => {
        assert.ok(R._referenciaLimpa(pub('SILVA, ANTONIO C. DE S.'))
            .startsWith('Silva, Antonio C. de S.'));
    });

    test('sobrenome composto e hifenizado mantem a acentuacao', () => {
        assert.ok(R._referenciaLimpa(pub('SENÃRÍS-RODRÍGUEZ, M.A. ; DOS SANTOS, VICTÓRIA MARIA'))
            .startsWith('Senãrís-Rodríguez, M.A. ; Dos Santos, Victória Maria'));
    });

    // So a parte dos autores muda. Nome de periodico em caixa alta fica como esta: o
    // pedido foi sobre os autores.
    test('nada depois do titulo e tocado', () => {
        const p = pub('NONATO, A.');
        const fora = R._referenciaLimpa(p);
        assert.ok(fora.includes('JOURNAL OF MOLECULAR STRUCTURE , v. 1349, p. 143739, 2026.'));
        assert.ok(fora.includes(TITULO));
    });

    test('sem o titulo no registro, a referencia passa inteira', () => {
        const p = pub('NONATO, A.');
        assert.strictEqual(R._referenciaLimpa({ reference: p.reference, paperTitle: '' }),
                           p.reference);
    });

    // A planilha de producoes do efomento nao traz nomes de autores, e a referencia dela
    // COMECA pelo titulo — nao ha bloco de autores para mexer.
    test('referencia que comeca pelo titulo passa inteira', () => {
        const ref = 'Um titulo qualquer. REVISTA X. 2024. v. 10. p. 1-9';
        assert.strictEqual(R._referenciaLimpa({ reference: ref, paperTitle: 'Um titulo qualquer' }), ref);
    });

    test('titulo que nao aparece na referencia nao quebra nada', () => {
        const ref = 'NONATO, A. . Outro titulo. REVISTA. 2024.';
        assert.strictEqual(R._referenciaLimpa({ reference: ref, paperTitle: 'Titulo que nao esta la' }), ref);
    });

    test('o numero da lista continua saindo antes da normalizacao', () => {
        const p = pub('NONATO, A.');
        assert.ok(R._referenciaLimpa({ reference: '12. ' + p.reference, paperTitle: TITULO })
            .startsWith('Nonato, A.'));
    });
});

// Letra solta seguida de ponto e inicial de nome, e nao palavra — "a" e "e" estao na
// lista de conectivos e seriam rebaixados sem esta regra.
describe('_normalizarCaixa com iniciais', () => {
    test('inicial nao vira minuscula por ser conectivo', () => {
        assert.strictEqual(R._normalizarCaixa('NONATO, A.'), 'Nonato, A.');
        assert.strictEqual(R._normalizarCaixa('SILVA, E. O.'), 'Silva, E. O.');
    });
    test('sequencia de iniciais fica intacta', () => {
        assert.strictEqual(R._normalizarCaixa('PASCHOAL, C.W.A.'), 'Paschoal, C.W.A.');
    });
    test('conectivo de verdade continua caindo para minuscula', () => {
        assert.strictEqual(R._normalizarCaixa('SILVA, ANTONIO C. DE S.'), 'Silva, Antonio C. de S.');
    });
});

// O sobrenome — o que vem antes da primeira virgula — sai sempre com so a primeira letra
// maiuscula. Ele e normalizado por conta propria, sem depender de o autor inteiro estar
// em caixa alta: os quatro casos abaixo sao reais dos CVs de test_pages e nenhum deles
// disparava o teste de caixa alta do autor inteiro, porque o prenome ja vinha certo.
describe('_normalizarAutor: o sobrenome manda', () => {
    const casos = [
        ['FREITAS, Gabrielle Cavalcante', 'Freitas, Gabrielle Cavalcante'],
        ['PERAZZO, P. K. de', 'Perazzo, P. K. de'],
        ['de la PRESA, P. M', 'de la Presa, P. M'],
        ['HU, X', 'Hu, X']
    ];
    casos.forEach(([antes, depois]) => {
        test('"' + antes + '" vira "' + depois + '"', () => {
            assert.strictEqual(R._normalizarAutor(antes), depois);
        });
    });

    // Sobrenome de duas letras fica abaixo do piso de quatro letras de _emCaixaAlta;
    // por isso ele nao passa por ali.
    test('sobrenome curto tambem e corrigido', () => {
        assert.strictEqual(R._normalizarAutor('HU, X'), 'Hu, X');
        assert.strictEqual(R._normalizarAutor('LI, Y. Z.'), 'Li, Y. Z.');
    });

    // Particula que ja veio em minuscula continua em minuscula: e a grafia correta e
    // nao cabe "corrigir" o que o autor escreveu.
    test('particula em minuscula no sobrenome e preservada', () => {
        assert.strictEqual(R._normalizarAutor('de la PRESA, P. M'), 'de la Presa, P. M');
        assert.strictEqual(R._normalizarAutor('van der WAALS, J.'), 'van der Waals, J.');
    });

    // Do outro lado da virgula valem as regras de sempre: prenome que ja veio certo nao
    // e reescrito, e prenome todo em maiuscula e.
    test('prenome ja correto nao e mexido; prenome gritando e', () => {
        assert.strictEqual(R._normalizarAutor('SILVA, Maria José'), 'Silva, Maria José');
        assert.strictEqual(R._normalizarAutor('SILVA, MARIA JOSÉ'), 'Silva, Maria José');
    });

    test('autor sem virgula cai na regra geral', () => {
        assert.strictEqual(R._normalizarAutor('CONSORTIUM COLABORATIVO'), 'Consortium Colaborativo');
        assert.strictEqual(R._normalizarAutor('Ayala, Alejandro Pedro'), 'Ayala, Alejandro Pedro');
    });

    test('entrada vazia nao quebra', () => {
        assert.strictEqual(R._normalizarAutor(''), '');
        assert.strictEqual(R._normalizarAutor(null), '');
    });
});

// .xlsx feito a mao: zip sem compressao com os XMLs do SpreadsheetML.
describe('planilhaXlsx', () => {
    // le as entradas do zip pelos cabecalhos locais
    const entradas = (bytes) => {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const r = {};
        let p = 0;
        while (dv.getUint32(p, true) === 0x04034B50) {
            const tam = dv.getUint32(p + 18, true);
            const nNome = dv.getUint16(p + 26, true);
            const nome = Buffer.from(bytes.slice(p + 30, p + 30 + nNome)).toString('utf8');
            const dados = bytes.slice(p + 30 + nNome, p + 30 + nNome + tam);
            r[nome] = { texto: Buffer.from(dados).toString('utf8'), crc: dv.getUint32(p + 14, true) };
            p += 30 + nNome + tam;
        }
        return r;
    };

    test('tem as partes do pacote e termina no fim do diretorio central', () => {
        const b = R.planilhaXlsx([['a']]);
        const e = entradas(b);
        assert.deepStrictEqual(Object.keys(e).sort(), [
            '[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels',
            'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
        const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
        assert.strictEqual(dv.getUint32(b.length - 22, true), 0x06054B50);
        assert.strictEqual(dv.getUint16(b.length - 22 + 10, true), 6);
    });

    test('CRC32 confere (valor conhecido de "123456789")', () => {
        const b = R._zipSemCompressao([['x', '123456789']]);
        assert.strictEqual(entradas(b).x.crc, 0xCBF43926);
    });

    test('numero vira celula numerica, texto e escapado, vazio some', () => {
        const folha = entradas(R.planilhaXlsx([['Nome', 'N'], ['A & <B>', 2.5, '', null]], { cabecalho: 1 }))['xl/worksheets/sheet1.xml'].texto;
        assert.ok(folha.includes('<c r="B2"><v>2.5</v></c>'));
        assert.ok(folha.includes('A &amp; &lt;B&gt;'));
        assert.ok(!folha.includes('r="C2"'));
        assert.ok(folha.includes('<c r="A1" t="inlineStr" s="1">'));
        assert.ok(folha.includes('state="frozen"'));
    });

    test('caractere de controle e removido e nome da aba e saneado', () => {
        const e = entradas(R.planilhaXlsx([['a\u0001b']], { nomeAba: 'x/y:z' }));
        assert.ok(e['xl/worksheets/sheet1.xml'].texto.includes('>ab<'));
        assert.ok(e['xl/workbook.xml'].texto.includes('name="x y z"'));
    });

    test('mesclas e larguras entram na folha', () => {
        const folha = entradas(R.planilhaXlsx([['a', 'b']], { mesclas: ['A1:B1'], larguras: [40, 12] }))['xl/worksheets/sheet1.xml'].texto;
        assert.ok(folha.includes('<mergeCell ref="A1:B1"/>'));
        assert.ok(folha.includes('<col min="1" max="1" width="40" customWidth="1"/>'));
    });
});

describe('planilhaXlsx: datas', () => {
    test('Date vira numero de serie com formato de data', () => {
        const b = R.planilhaXlsx([[new Date(2026, 9, 14)]]);
        const texto = Buffer.from(b).toString('utf8');
        // 2026-10-14 = 46309 no sistema de datas do Excel
        assert.ok(texto.includes('<c r="A1" s="2"><v>46309</v></c>'));
        assert.ok(texto.includes('<xf numFmtId="14"'));
    });
});

describe('planilhaXlsx: hiperlinks', () => {
    const texto = (b) => Buffer.from(b).toString('utf8');

    test('{ texto, link } vira celula com hiperlink externo', () => {
        const t = texto(R.planilhaXlsx([[{ texto: 'Ana', link: 'http://lattes.cnpq.br/1?a=1&b=2' }]]));
        assert.ok(t.includes('<c r="A1" t="inlineStr" s="3"><is><t xml:space="preserve">Ana</t></is></c>'));
        assert.ok(t.includes('<hyperlink ref="A1" r:id="rId1"/>'));
        assert.ok(t.includes('xl/worksheets/_rels/sheet1.xml.rels'));
        assert.ok(t.includes('Target="http://lattes.cnpq.br/1?a=1&amp;b=2" TargetMode="External"'));
    });
    test('link que nao e http/https vira texto simples', () => {
        const t = texto(R.planilhaXlsx([[{ texto: 'x', link: 'javascript:alert(1)' }]]));
        assert.ok(!t.includes('<hyperlink'));
        assert.ok(!t.includes('sheet1.xml.rels'));
        assert.ok(t.includes('>x</t>'));
    });
});

// Regra unica dos campos "Periodo (anos)": N anos completos + o atual, 0 = so o ano
// atual, null (checkbox "Toda a carreira") = sem corte. Sem teto para o ano que vem.
describe('inicioDoPeriodo / descricaoPeriodo', () => {
    test('N anos completos mais o atual', () => {
        assert.strictEqual(R.inicioDoPeriodo(5, 2026), 2021);
        assert.strictEqual(R.descricaoPeriodo(5, 2026), '2021 em diante (5 anos completos + o atual)');
        assert.strictEqual(R.descricaoPeriodo(1, 2026), '2025 em diante (1 ano completo + o atual)');
    });

    test('0 e so o ano atual', () => {
        assert.strictEqual(R.inicioDoPeriodo(0, 2026), 2026);
        assert.strictEqual(R.descricaoPeriodo(0, 2026), '2026 em diante (só o ano atual)');
    });

    test('null, vazio ou invalido e a carreira toda', () => {
        [null, undefined, '', 'x'].forEach(v => assert.strictEqual(R.inicioDoPeriodo(v, 2026), null));
        assert.strictEqual(R.descricaoPeriodo(null, 2026), 'Toda a carreira');
    });

    test('todas as secoes seguem a regra, inclusive o ano que vem', () => {
        const pubs = [{ year: 2027, jif: 1, journalName: 'J' }, { year: 2026, jif: 1, journalName: 'J' }, { year: 2020, jif: 1, journalName: 'J' }];
        assert.strictEqual(R.publicacoesAgrupadas(pubs, 0, 2026).reduce((s, b) => s + b.total, 0), 2);
        assert.strictEqual(R.agruparPorPeriodico(pubs, 0, 2026)[0].count, 2);
        assert.strictEqual(R.agruparPorPeriodico(pubs, null, 2026)[0].count, 3);
    });
});

// Opcoes da extensao: uma configuracao so, lida pelo CV Lattes e pelos relatorios.
describe('opcoesEfetivas / mesclarOpcoes', () => {
    test('sem nada gravado: padroes e paleta para daltonicos', () => {
        const o = R.opcoesEfetivas(null);
        assert.deepStrictEqual([o.highJcr, o.lowJcr, o.customYears, o.targetAuthorRank], [7, 1.5, 1, 1]);
        assert.deepStrictEqual(o.cores, R.CORES_PADRAO);
        assert.strictEqual(o.lembrarFiltros, true);
        assert.strictEqual(o.filtros.period, 'all');
    });

    test('cor da paleta antiga gravada sem escolha vira a nova; cor escolhida fica', () => {
        const o = R.opcoesEfetivas({ colors: { high: '#3DAA43', mid: '#123456', low: 'lixo' } });
        assert.strictEqual(o.cores.high, R.CORES_PADRAO.high);
        assert.strictEqual(o.cores.mid, '#123456');
        assert.strictEqual(o.cores.low, R.CORES_PADRAO.low);
    });

    test('periodo customizado 0 e valido (so o ano atual)', () => {
        assert.strictEqual(R.opcoesEfetivas({ customYears: 0 }).customYears, 0);
        assert.strictEqual(R.opcoesEfetivas({ customYears: -2 }).customYears, 1);
    });

    test('filtros gravados so valem com "lembrar" ligado', () => {
        const gravado = { toggles: { jcr: { high: false }, author: { gc: false }, period: 'recent' } };
        const lembra = R.opcoesEfetivas(gravado);
        assert.strictEqual(lembra.filtros.jcr.high, false);
        assert.strictEqual(lembra.filtros.author.gc, false);
        assert.strictEqual(lembra.filtros.period, 'recent');
        const esquece = R.opcoesEfetivas(Object.assign({ lembrarFiltros: false }, gravado));
        assert.strictEqual(esquece.filtros.jcr.high, true);
        assert.strictEqual(esquece.filtros.author.gc, true);
        assert.strictEqual(esquece.filtros.period, 'all');
    });

    test('mesclar nao apaga o que o CV Lattes guarda junto', () => {
        const salvo = { highJcr: 7, toggles: { tables: { graficos: true }, jcr: { high: false, mid: true } }, colors: { high: '#111111' } };
        const novo = R.mesclarOpcoes(salvo, { highJcr: 5, toggles: { jcr: { high: true } }, colors: { mid: '#222222' } });
        assert.strictEqual(novo.highJcr, 5);
        assert.deepStrictEqual(novo.toggles.tables, { graficos: true });
        assert.deepStrictEqual(novo.toggles.jcr, { high: true, mid: true });
        assert.deepStrictEqual(novo.colors, { high: '#111111', mid: '#222222' });
        assert.strictEqual(salvo.highJcr, 7);   // o original nao e alterado
    });

    test('o dialogo traz os ids pedidos e o periodo so quando pedido', () => {
        const ids = { dialogo: 'd', abrir: 'a', high: 'h', low: 'l', custom: 'c', rank: 'r', rotuloRank: 'rr',
            jcr: { high: 'jh', mid: 'jm', low: 'jl', none: 'jn' }, cor: { high: 'ch', mid: 'cm', low: 'cl', none: 'cn' },
            autor: { first: 'af', last: 'al', others: 'ao', gc: 'ag' }, periodo: 'p', restaurar: 'rs', lembrar: 'lb' };
        const o = R.opcoesEfetivas({ highJcr: 6 });
        const sem = R.dialogoOpcoesHTML({ ids, o, comPeriodo: false });
        const com = R.dialogoOpcoesHTML({ ids, o, comPeriodo: true });
        ['id="h" value="6"', 'id="ch"', 'id="rs"', 'id="lb" checked', 'id="rr">1º Autor'].forEach(t => assert.ok(sem.includes(t), t));
        assert.ok(!sem.includes('name="p"'));
        assert.ok(com.includes('name="p" value="all" checked'));
    });
});

// lattes.cnpq.br/<id> foi desativado: todo link mostrado ou aberto sai de urlCurriculo.
describe('urlCurriculo', () => {
    const novo = 'https://busca-cv-lattes.cnpq.br/curriculo/1234567890123456';
    test('ID de 16 digitos vira o endereco novo', () => {
        assert.strictEqual(R.urlCurriculo('1234567890123456'), novo);
        assert.strictEqual(R.urlCurriculo(' 1234567890123456 '), novo);
    });
    test('link gravado no formato antigo e convertido; o novo fica igual', () => {
        assert.strictEqual(R.urlCurriculo('http://lattes.cnpq.br/1234567890123456'), novo);
        assert.strictEqual(R.urlCurriculo('https://lattes.cnpq.br/1234567890123456/'), novo);
        assert.strictEqual(R.urlCurriculo(novo), novo);
    });
    test('outro endereco (CV congelado) volta como veio', () => {
        const congelado = 'http://plsql1.cnpq.br/curriculostg/prc_visualiza_cv?f_cod=1234567890123456';
        assert.strictEqual(R.urlCurriculo(congelado), congelado);
    });
    test('nada reconhecivel nao vira link', () => {
        ['', null, undefined, '123', 'javascript:alert(1)', 'Fulano de Tal'].forEach(v => assert.strictEqual(R.urlCurriculo(v), ''));
    });
});

describe('urlDoScholar', () => {
    test('qualquer dominio do Scholar vira o endereco padrao de leitura', () => {
        const esperado = 'https://scholar.google.com/citations?user=zDw1aKkAAAAJ&hl=en&pagesize=100';
        assert.strictEqual(R.urlDoScholar('https://scholar.google.com.br/citations?user=zDw1aKkAAAAJ'), esperado);
        assert.strictEqual(R.urlDoScholar('http://scholar.google.com/citations?hl=pt-BR&user=zDw1aKkAAAAJ&view_op=list_works'), esperado);
    });
    test('o que nao e perfil nao tem endereco', () => {
        assert.strictEqual(R.urlDoScholar('https://scholar.google.com/scholar?q=fulano'), '');
        assert.strictEqual(R.urlDoScholar('https://exemplo.org/citations?user=AbC'), '');
        assert.strictEqual(R.urlDoScholar(''), '');
        assert.strictEqual(R.urlDoScholar(undefined), '');
    });
});

describe('generateScholarTableHTML', () => {
    const link = 'https://scholar.google.com/citations?user=AbC';
    test('mostra as quatro metricas e a data da busca', () => {
        const html = R.generateScholarTableHTML({ hIndex: 41, i10Index: 180, citations: 6458, publications: 485, completo: true }, link, new Date(2026, 10, 25, 12).toISOString());
        assert.match(html, /id="scholar-stats-table"/);
        assert.match(html, /atualizado em 25\/11\/2026/);
        ['>41<', '>180<', '>485<', '>6458<'].forEach(v => assert.ok(html.includes(v), v));
        assert.ok(html.includes('href="' + link + '"'));
    });
    test('lista de publicacoes incompleta sai como minimo; valor ausente vira traco', () => {
        const html = R.generateScholarTableHTML({ hIndex: 10, i10Index: null, citations: 300, publications: 100, completo: false }, link);
        assert.ok(html.includes('≥ 100'));
        assert.ok(html.includes('>-<'));
        assert.ok(!html.includes('atualizado em'));
    });
    test('sem dados ou sem link, nada', () => {
        assert.strictEqual(R.generateScholarTableHTML(null, link), '');
        assert.strictEqual(R.generateScholarTableHTML({ hIndex: 1 }, ''), '');
    });
});

// As duas tabelas de base tem a mesma grade: o que e comparavel fica na mesma coluna.
describe('tabelas do ResearcherID e do Google Scholar alinhadas', () => {
    const colunas = (h) => [...h.matchAll(/<th [^>]*>(.*?)<\/th>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim());
    const celulas = (h) => [...h.matchAll(/<td [^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/<[^>]+>/g, '').trim());
    const rid = R.generateRidTableHTML({ hIndex: 35, publications: 310, wosPublications: 344, sumOfTimesCited: 5237, sumOfTimesCitedWithoutSelf: 4800 },
        'http://www.researcherid.com/rid/A-0000-2000', true);
    const gs = R.generateScholarTableHTML({ hIndex: 41, i10Index: 180, citations: 6458, publications: 485, completo: true }, 'https://scholar.google.com/citations?user=AbC');
    test('H-Index, Publicacoes e Citacoes nas mesmas colunas; o especifico a direita', () => {
        assert.deepStrictEqual(colunas(rid), ['ResearcherID', 'H-Index', 'Publicações', 'Citações', 'Core Collection', 'Citações (sem auto)']);
        assert.deepStrictEqual(colunas(gs), ['Google Scholar', 'H-Index', 'Publicações', 'Citações', 'i10', '']);
    });
    test('no ResearcherID, Publicacoes e o total da Web of Science e Core Collection vem a parte', () => {
        assert.deepStrictEqual(celulas(rid), ['A-0000-2000', '35', '344', '5237', '310', '4800']);
        assert.deepStrictEqual(celulas(gs), ['AbC', '41', '485', '6458', '180', '']);   // o codigo do usuario, nao "perfil"
        assert.match(rid, /title="Publicações na Web of Science Core Collection/);
    });
    test('as duas usam a mesma grade de colunas', () => {
        const grade = (h) => h.match(/<colgroup>.*?<\/colgroup>/)[0];
        assert.strictEqual(grade(rid), grade(gs));
    });
});

describe('embedAssets: folhas de estilo', () => {
    const semImagens = async () => null;

    test('endereco relativo vale em relacao a base dada (o <base> do Lattes novo)', async () => {
        const pedidos = [];
        const html = '<head><link rel="stylesheet" href="styles-ABC.css"></head><body></body>';
        const saida = await R.embedAssets(html, 'https://busca-cv-lattes.cnpq.br/', semImagens,
            async (u) => { pedidos.push(u); return 'p{color:red}'; });
        assert.deepStrictEqual(pedidos, ['https://busca-cv-lattes.cnpq.br/styles-ABC.css']);
        assert.ok(saida.includes('p{color:red}'));
        assert.ok(!saida.includes('<link'));
    });

    test('resposta que e uma pagina HTML nao e embutida como CSS', async () => {
        const html = '<head><link rel="stylesheet" href="styles-ABC.css"></head>';
        const saida = await R.embedAssets(html, 'https://x.test/curriculo/1', semImagens,
            async () => '<!doctype html>\n<html><head></head><body>pagina inicial</body></html>');
        assert.strictEqual(saida, html);
    });

    test('media="print" com onload vira estilo de tela; sem onload continua de impressao', async () => {
        const css = async () => 'a{b:c}';
        const truque = await R.embedAssets('<link rel="stylesheet" href="a.css" media="print" onload="this.media=\'all\'">', 'https://x.test/', semImagens, css);
        assert.ok(/<style data-inlined-from/.test(truque));
        const impressao = await R.embedAssets('<link rel="stylesheet" href="a.css" media="print">', 'https://x.test/', semImagens, css);
        assert.ok(/<style media="print" data-inlined-from/.test(impressao));
    });

    test('a mesma tag repetida e trocada em todas as ocorrencias', async () => {
        const tag = '<link rel="stylesheet" href="a.css">';
        const saida = await R.embedAssets(tag + '<p></p>' + tag, 'https://x.test/', semImagens, async () => 'a{b:"$&"}');
        assert.ok(!saida.includes('<link'));
        assert.strictEqual(saida.split('a{b:"$&"}').length, 3);
    });
});

describe('deduplicarImagensEmbutidas', () => {
    const grande = 'data:image/png;base64,' + 'A'.repeat(400);

    test('imagem repetida fica uma vez so, numa regra de estilo', () => {
        const html = `<head></head><body><img class="a" src="${grande}"><img src="${grande}"><img src="${grande}"></body>`;
        const saida = R.deduplicarImagensEmbutidas(html);
        assert.strictEqual(saida.split(grande).length, 2);
        assert.strictEqual((saida.match(/data-jcr-img="1"/g) || []).length, 4);   // 3 <img> + a regra
        assert.ok(saida.includes(`img[data-jcr-img="1"]{content:url("${grande}")}`));
        assert.ok(saida.indexOf('jcr-imagens-repetidas') < saida.indexOf('</head>'));
        assert.ok(saida.includes('<img class="a" data-jcr-img="1" src="data:image/gif'));
    });

    test('imagem unica, pequena ou externa fica como esta', () => {
        const pequena = 'data:image/gif;base64,AAAA';
        const html = `<head></head><img src="${grande}"><img src="${pequena}"><img src="${pequena}"><img src="https://x.test/a.png"><img src="https://x.test/a.png">`;
        assert.strictEqual(R.deduplicarImagensEmbutidas(html), html);
    });
});

describe('Scopus: endereco do perfil e tabela', () => {
    test('urlDoScopus so aceita um ID numerico', () => {
        assert.strictEqual(R.urlDoScopus('57194701676'), 'https://www.scopus.com/authid/detail.uri?authorId=57194701676');
        assert.strictEqual(R.urlDoScopus(' 7005551234 '), 'https://www.scopus.com/authid/detail.uri?authorId=7005551234');
        assert.strictEqual(R.urlDoScopus('Lins, Ana'), '');
        assert.strictEqual(R.urlDoScopus('57194701676&x=1'), '');
        assert.strictEqual(R.urlDoScopus(''), '');
    });
    test('tabela com os numeros lidos; sem ID ou sem dados nao ha tabela', () => {
        const html = R.generateScopusTableHTML({ hIndex: 35, publications: 324, citations: 5220, citingDocuments: 4425 }, '57194701676', '2026-11-28T12:00:00Z');
        assert.match(html, /id="scopus-stats-table"/);
        assert.match(html, /authorId=57194701676/);
        ['35', '324', '5220', '4425'].forEach(n => assert.ok(html.includes('>' + n + '<'), n));
        assert.strictEqual(R.generateScopusTableHTML({ hIndex: 35 }, 'Lins, Ana'), '');
        assert.strictEqual(R.generateScopusTableHTML(null, '57194701676'), '');
    });
});

// O formato antigo do Lattes continua no ar e traz a lista de autores inteira, entao
// "ultimo autor" e "autores por artigo" valem nos CVs lidos por ele. O que decide e a
// chave lidoNoLattesNovo; sem ela (registro gravado antes da chave existir), a origem e
// deduzida das proprias publicacoes.
describe('autoriaConfiavel: de que formato do Lattes veio o CV', () => {
    const artigo = (extra) => Object.assign({
        reference: 'SOUSA, A.; LIMA, B. . Titulo do artigo. Revista, v. 1, p. 1-10, 2024.',
        hasEtAl: false, authorCount: 2, authorRank: 1
    }, extra || {});
    // Como o site novo grava um artigo de lista cortada: "et.al" na referencia e
    // hasEtAl falso, porque sao menos de 21 nomes e nao ha COLLABORATION.
    const cortado = artigo({ reference: 'SOUSA, A. ; LIMA, B. ; et.al . Titulo. Revista, 2024.', authorCount: 2 });
    // Como o formato antigo grava uma grande colaboracao de verdade: o mesmo "et.al",
    // mas marcado como GC e com a contagem levada a 21.
    const colaboracao = artigo({ reference: 'AAD, G. ; ABBOTT, B. ; et.al . Observation. Phys Lett B, 2012.', hasEtAl: true, authorCount: 2900 });

    test('a chave manda sobre qualquer deducao', () => {
        assert.strictEqual(R.autoriaConfiavel({ lidoNoLattesNovo: false, publications: [cortado] }), true);
        assert.strictEqual(R.autoriaConfiavel({ lidoNoLattesNovo: true, publications: [artigo()] }), false);
    });

    test('sem a chave: um artigo de lista cortada entrega o site novo', () => {
        assert.strictEqual(R.autoriaConfiavel({ publications: [artigo(), artigo(), cortado] }), false);
    });

    test('sem a chave: "et.al" marcado como grande colaboracao e do formato antigo', () => {
        assert.strictEqual(R.autoriaConfiavel({ publications: [artigo(), colaboracao] }), true);
    });

    test('sem a chave e sem nenhum "et.al": vale', () => {
        assert.strictEqual(R.autoriaConfiavel({ publications: [artigo(), artigo()] }), true);
    });

    test('CV sem publicacoes nao tem como desmentir: vale', () => {
        assert.strictEqual(R.autoriaConfiavel({ publications: [] }), true);
        assert.strictEqual(R.autoriaConfiavel({}), true);
    });

    test('sem CV nenhum, nao vale', () => {
        assert.strictEqual(R.autoriaConfiavel(null), false);
    });

    test('listaDeAutoresCortada olha artigo por artigo', () => {
        assert.strictEqual(R.listaDeAutoresCortada(cortado), true);
        assert.strictEqual(R.listaDeAutoresCortada(colaboracao), false);
        assert.strictEqual(R.listaDeAutoresCortada(artigo()), false);
        assert.strictEqual(R.listaDeAutoresCortada(null), false);
        // "et al." com espaco nao e a marca do Lattes: a dos dois leitores e "et.al"
        assert.strictEqual(R.listaDeAutoresCortada(artigo({ reference: 'Sobre o metodo de Silva et al. aplicado a X. Revista, 2024.' })), false);
    });

    test('no grupo basta um CV do site novo para derrubar o total', () => {
        const bom = { lidoNoLattesNovo: false, publications: [artigo()] };
        const ruim = { lidoNoLattesNovo: true, publications: [artigo()] };
        assert.strictEqual(R.autoriaConfiavelNoGrupo([bom, bom]), true);
        assert.strictEqual(R.autoriaConfiavelNoGrupo([bom, ruim]), false);
        assert.strictEqual(R.autoriaConfiavelNoGrupo([]), false);
        assert.strictEqual(R.autoriaConfiavelNoGrupo(null), false);
    });
});

describe('avisoSeNao: marca de aviso no cabeçalho da coluna', () => {
    test('coluna que dá para calcular não recebe nada', () => {
        assert.strictEqual(R.avisoSeNao(true), '');
    });

    test('coluna que não dá recebe o ⚠', () => {
        assert.ok(R.avisoSeNao(false).includes('⚠'));
        assert.strictEqual(R.avisoSeNao(false), R.AVISO_COLUNA);
    });

    // O ícone é decoração: quem lê com leitor de tela recebe o texto da dica do <th>,
    // e não um símbolo solto.
    test('o ⚠ fica marcado como decorativo', () => {
        assert.ok(R.AVISO_COLUNA.includes('aria-hidden="true"'));
    });
});

// Os textos de aviso vão para atributos title="..." montados em template string. Uma
// aspa reta no meio da frase fecha o atributo e o navegador mostra só o começo — foi o
// que aconteceu com a dica do GC, que parecia cortada na tela.
describe('textos de dica cabem num atributo title', () => {
    const DICAS = ['TEXTO_DESABILITADO', 'TEXTO_SO_NO_ANTIGO', 'TEXTO_GC_DESABILITADA'];

    test('nenhum traz aspas retas', () => {
        DICAS.forEach(k => assert.ok(!R[k].includes('"'), `${k}: ${R[k]}`));
    });

    test('o aviso do GC explica o motivo inteiro, com aspas tipográficas', () => {
        assert.ok(R.TEXTO_GC_DESABILITADA.includes('“et.al”'));
        assert.ok(R.TEXTO_GC_DESABILITADA.endsWith('.'));
    });

    // Cinto e suspensório: quem monta o HTML também escapa, então uma aspa que voltasse
    // ao texto não quebraria a marcação.
    test('_esc protege o atributo de qualquer jeito', () => {
        assert.strictEqual(R._esc('o "et.al" aqui'), 'o &quot;et.al&quot; aqui');
        DICAS.forEach(k => assert.strictEqual(R._esc(R[k]), R[k]));
    });
});

describe('posicaoConfiavel: o histograma de rank volta no formato antigo', () => {
    const comFlag = (valor, fn) => {
        const antes = R.POSICAO_DE_AUTOR_ATIVA;
        R.POSICAO_DE_AUTOR_ATIVA = valor;
        try { return fn(); } finally { R.POSICAO_DE_AUTOR_ATIVA = antes; }
    };

    test('o interruptor geral libera para qualquer CV', () => {
        comFlag(true, () => {
            assert.strictEqual(R.posicaoConfiavel(false), true);
            assert.strictEqual(R.posicaoConfiavel(undefined), true);
        });
    });

    test('desligado, so passa o CV de lista de autores inteira', () => {
        comFlag(false, () => {
            assert.strictEqual(R.posicaoConfiavel(true), true);
            assert.strictEqual(R.posicaoConfiavel(false), false);
        });
    });

    test('nao basta ser verdadeiro por coercao: so o booleano vale', () => {
        comFlag(false, () => {
            assert.strictEqual(R.posicaoConfiavel(1), false);
            assert.strictEqual(R.posicaoConfiavel('sim'), false);
            assert.strictEqual(R.posicaoConfiavel(undefined), false);
        });
    });
});

describe('generateAuthorRankHistogramHTML: portao por curriculo', () => {
    const pubs = [
        { impactFactor: '9.0', authorRank: 1, authorCount: 4 },
        { impactFactor: '2.0', authorRank: 3, authorCount: 3 },
    ];

    test('sem o argumento, o grafico nao sai: a falha e para o lado seguro', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5);
        assert.ok(html.includes(R.TEXTO_SO_NO_ANTIGO));
        assert.ok(!html.includes('1º Autor'));
    });

    test('CV do site novo: explica que so sai no formato antigo', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, false, false);
        assert.ok(html.includes(R.TEXTO_SO_NO_ANTIGO));
        assert.ok(!html.includes('1º Autor'));
    });

    test('CV do formato antigo: o grafico sai com o eixo de posicoes', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, false, true);
        assert.ok(!html.includes(R.TEXTO_SO_NO_ANTIGO));
        assert.ok(html.includes('1º Autor'));
        assert.ok(html.includes('3º Autor'));
    });
});

describe('histograma: a barra GC segue o interruptor das grandes colaboracoes', () => {
    const comGc = (valor, fn) => {
        const antes = R.GRANDES_COLABORACOES_ATIVAS;
        R.GRANDES_COLABORACOES_ATIVAS = valor;
        try { return fn(); } finally { R.GRANDES_COLABORACOES_ATIVAS = antes; }
    };
    // um artigo de grande colaboracao, em 2o lugar na lista de autores
    const pubs = [{ impactFactor: '9.0', authorRank: 2, authorCount: 30, hasEtAl: true }];

    test('GC ligada: o artigo vai para a barra GC, fora do eixo de posicoes', () => {
        comGc(true, () => {
            const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, true, true);
            assert.ok(html.includes('Grandes Colaborações'));
        });
    });

    test('GC desligada: sem barra GC, e o artigo nao some -- conta no 2o autor', () => {
        comGc(false, () => {
            const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, true, true);
            assert.ok(!html.includes('Grandes Colaborações'));
            // a unica coluna com altura e a do 2o autor: 100% da faixa alta
            const col2 = html.split('2º Autor')[0].split('1º Autor')[1];
            assert.ok(/height: 100%/.test(col2), 'o artigo de GC deveria contar no 2o autor');
        });
    });
});

describe('GC na linha de totais: número no formato antigo, traço no site novo', () => {
    const faixa = { count: 0, sum: 0 };
    const dados = { total: { count: 5, sum: 0, countWithJcr: 0, firstAuthorCount: 1, lastAuthorCount: 1,
                             gcCount: 7, sumAuthorsNonGc: 0, countNonGc: 0 },
                    high: faixa, mid: faixa, low: faixa, noJcr: 0 };
    // a celula de GC e a unica com borda esquerda forte (1px solid #ccc) na linha
    const celulaGc = (html) => html.split('border-left: 1px solid #ccc')[1].split('</td>')[0];

    test('CV do formato antigo mostra a contagem, sem dica de alerta', () => {
        const td = celulaGc(R.generateRow('Total', dados, true));
        assert.ok(td.includes('<strong>7</strong>'), 'devia mostrar o 7');
        assert.ok(!td.includes('title='), 'nao devia ter dica de desabilitado');
    });

    test('CV do site novo fica com traço e explica o et.al ambíguo', () => {
        const td = celulaGc(R.generateRow('Total', dados, false));
        assert.ok(td.includes('<strong>—</strong>'));
        assert.ok(td.includes(R._esc(R.TEXTO_GC_DESABILITADA)),
            'a dica devia ser a do et.al ambiguo da Plataforma nova');
    });

    test('com o interruptor geral desligado, a dica volta a ser a genérica', () => {
        const antes = R.GRANDES_COLABORACOES_ATIVAS;
        R.GRANDES_COLABORACOES_ATIVAS = false;
        try {
            const td = celulaGc(R.generateRow('Total', dados, true));
            assert.ok(td.includes('<strong>—</strong>'));
            assert.ok(td.includes(R._esc(R.TEXTO_DESABILITADO)));
        } finally {
            R.GRANDES_COLABORACOES_ATIVAS = antes;
        }
    });
});

describe('histograma: a barra GC volta junto com o portão por currículo', () => {
    const gc = [{ impactFactor: '9.0', authorRank: 2, authorCount: 30, hasEtAl: true }];

    test('CV do formato antigo: o artigo vai para a barra GC', () => {
        const html = R.generateAuthorRankHistogramHTML(gc, 7, 1.5, false, true, true);
        assert.ok(html.includes('Grandes Colaborações'));
    });

    test('showGc desmarcado pelo usuário tira a barra e devolve o artigo ao rank', () => {
        const html = R.generateAuthorRankHistogramHTML(gc, 7, 1.5, false, false, true);
        assert.ok(!html.includes('Grandes Colaborações'));
        const col2 = html.split('2º Autor')[0].split('1º Autor')[1];
        assert.ok(/height: 100%/.test(col2), 'o artigo devia contar no 2o autor');
    });
});

// Hoje o histograma so desenha quando a lista de autores vem inteira, entao a guarda
// da barra GC parece redundante. Ela deixa de ser se o interruptor geral das posicoes
// for ligado: ai o grafico desenha para qualquer CV, e num do site novo o "et.al" nao
// pode virar barra de grande colaboracao.
describe('histograma: com as posições liberadas em geral, a GC ainda olha o currículo', () => {
    const gc = [{ impactFactor: '9.0', authorRank: 2, authorCount: 30, hasEtAl: true }];
    const comPosicoesLigadas = (fn) => {
        const antes = R.POSICAO_DE_AUTOR_ATIVA;
        R.POSICAO_DE_AUTOR_ATIVA = true;
        try { return fn(); } finally { R.POSICAO_DE_AUTOR_ATIVA = antes; }
    };

    test('CV do site novo desenha o gráfico, mas sem barra GC', () => {
        comPosicoesLigadas(() => {
            const html = R.generateAuthorRankHistogramHTML(gc, 7, 1.5, false, true, false);
            assert.ok(html.includes('2º Autor'), 'o grafico devia desenhar');
            assert.ok(!html.includes('Grandes Colaborações'),
                'o "et.al" do site novo nao pode virar barra de grande colaboracao');
        });
    });

    test('CV do formato antigo continua com a barra GC', () => {
        comPosicoesLigadas(() => {
            const html = R.generateAuthorRankHistogramHTML(gc, 7, 1.5, false, true, true);
            assert.ok(html.includes('Grandes Colaborações'));
        });
    });
});

// Artigo em que o nome do pesquisador nao foi achado na lista de autores (posicao -1).
// Contado no 1o, como era, inflava a barra: num CV real o grafico dizia 37 e a tabela
// ao lado, 13.
describe('histograma: posição desconhecida tem barra própria', () => {
    const barra = (html, titulo) => {
        const m = html.match(new RegExp(titulo + '[^:]*: (\\d+) publica'));
        return m ? parseInt(m[1], 10) : null;
    };
    // como o banco grava: authorRank -1, sem isFirstAuthor
    const pubs = [
        { jif: 9, authorRank: 1, authorCount: 3 },
        { jif: 3, authorRank: -1, authorCount: 4 },
        { jif: 3, authorRank: -1, authorCount: 2 },
        { jif: 1, authorRank: 2, authorCount: 2 },
    ];

    test('não entra na barra do 1º autor', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, false, true);
        assert.strictEqual(barra(html, '1º Autor'), 1);
        assert.strictEqual(barra(html, 'Posição não identificada'), 2);
    });

    test('as barras somam o total de artigos', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs, 7, 1.5, false, false, true);
        const soma = barra(html, '1º Autor') + barra(html, '2º Autor') + barra(html, 'Posição não identificada');
        assert.strictEqual(soma, pubs.length);
    });

    test('sem nenhum artigo assim, a barra não aparece', () => {
        const html = R.generateAuthorRankHistogramHTML(pubs.filter(p => p.authorRank > 0), 7, 1.5, false, false, true);
        assert.ok(!html.includes('Posição não identificada'));
    });

    test('quem o leitor marcou como primeiro autor conta no 1º mesmo sem posição', () => {
        const html = R.generateAuthorRankHistogramHTML(
            [{ impactFactor: '9.0', authorRank: -1, isFirstAuthor: true, authorCount: 3 }], 7, 1.5, false, false, true);
        assert.strictEqual(barra(html, '1º Autor'), 1);
        assert.ok(!html.includes('Posição não identificada'));
    });
});
