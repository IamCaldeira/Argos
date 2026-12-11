// Gera uma instalação do Argos só com dados FICTÍCIOS, para capturas de tela e demonstrações.
// Nada aqui vem da base real da prefeitura.
//   node demo/gerar-demo.mjs            cria demo/dados (apaga a anterior)
//   ARGOS_DADOS=demo/dados npm start    sobe o Argos com esses dados
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { abrirBase } from '../lib/db.js';
import { aplicar } from '../lib/base.js';
import { criarContas } from '../lib/usuarios.js';
import { itensDeLancamento } from '../lib/lancamentos.js';
import { apurar, indexar, validarCadastro } from '../comum/regras.js';

const pasta = fileURLToPath(new URL('./dados', import.meta.url));
rmSync(pasta, { recursive: true, force: true });
mkdirSync(pasta, { recursive: true });
const chave = randomBytes(32);
writeFileSync(`${pasta}/chave-mestra.txt`, chave.toString('base64'), { mode: 0o600 });

// Sorteio que se repete igual a cada execução (as capturas saem sempre iguais).
let semente = 20271;
const sorte = () => ((semente = (semente * 16807) % 2147483647) - 1) / 2147483646;
const um = (lista) => lista[Math.floor(sorte() * lista.length)];

// ---------- Unidades e bens ----------
let reduzido = 100;
const local = (codigo, nome) => ({ codigo, reduzido: String(reduzido++), nome });
const SECRETARIAS = [
  ['02.01', 'Gabinete do Prefeito', ['Gabinete', 'Recepção do Gabinete', 'Assessoria de Comunicação']],
  ['03.01', 'Secretaria de Educação', ['Sede da Educação', 'Escola Municipal Ipê Amarelo', 'Escola Municipal Jacarandá', 'Creche Pequeno Príncipe']],
  ['04.01', 'Secretaria de Saúde', ['Sede da Saúde', 'Posto de Saúde Vila Nova', 'Farmácia Municipal']],
  ['05.01', 'Secretaria de Obras', ['Almoxarifado de Obras', 'Garagem Municipal']],
  ['06.01', 'Secretaria de Assistência Social', ['CRAS Centro', 'Conselho Tutelar']],
];
const MOVEIS = [
  ['Mesa de escritório em MDF 120x60', 'MOVEIS E UTENSILIOS'],
  ['Cadeira giratória com braços', 'MOVEIS E UTENSILIOS'],
  ['Cadeira fixa estofada', 'MOVEIS E UTENSILIOS'],
  ['Armário de aço 2 portas', 'MOVEIS E UTENSILIOS'],
  ['Arquivo de aço 4 gavetas', 'MOVEIS E UTENSILIOS'],
  ['Estante de aço 6 prateleiras', 'MOVEIS E UTENSILIOS'],
  ['Carteira escolar infantil', 'MOVEIS E UTENSILIOS'],
  ['Mesa do professor', 'MOVEIS E UTENSILIOS'],
  ['Computador desktop i5 8 GB', 'EQUIPAMENTOS DE INFORMATICA'],
  ['Monitor LED 21,5 polegadas', 'EQUIPAMENTOS DE INFORMATICA'],
  ['Impressora multifuncional laser', 'EQUIPAMENTOS DE INFORMATICA'],
  ['Notebook 14 polegadas', 'EQUIPAMENTOS DE INFORMATICA'],
  ['Ar-condicionado split 12.000 BTUs', 'APARELHOS E EQUIPAMENTOS'],
  ['Bebedouro industrial inox', 'APARELHOS E EQUIPAMENTOS'],
  ['Geladeira 300 litros', 'APARELHOS E EQUIPAMENTOS'],
  ['Ventilador de parede 60 cm', 'APARELHOS E EQUIPAMENTOS'],
  ['Projetor multimídia', 'APARELHOS E EQUIPAMENTOS'],
  ['Maca hospitalar fixa', 'EQUIPAMENTOS MEDICOS'],
  ['Balança antropométrica adulto', 'EQUIPAMENTOS MEDICOS'],
];
const CLASSES = new Map([...new Set(MOVEIS.map((m) => m[1]))].map((nome, i) => [nome, { codigo: String(41 + i), reduzido: String(10 + i), nome }]));
const ESTADOS = ['NOVO', 'EXCELENTE', 'BOM', 'BOM', 'BOM', 'REGULAR', 'REGULAR', 'PESSIMO'];

const unidades = [];
const bens = [];
let codigo = 5000;
let placa = 20001;
for (const [setor, secretaria, salas] of SECRETARIAS) {
  salas.forEach((nome, i) => {
    const u = local(`${setor}.${String(i + 1).padStart(3, '0')}`, nome.toUpperCase());
    unidades.push({ ...u, secretaria });
    const quantos = 18 + Math.floor(sorte() * 40);
    for (let n = 0; n < quantos; n++) {
      const [descricao, classe] = um(MOVEIS);
      bens.push({
        codigo: String(codigo++),
        placa: String(placa++),
        descricao,
        localizacao: { codigo: u.codigo, reduzido: u.reduzido, nome: u.nome },
        classificacao: CLASSES.get(classe),
        estadoConservacao: um(ESTADOS),
        responsavel: '',
        dataAquisicao: `${String(1 + Math.floor(sorte() * 28)).padStart(2, '0')}/0${1 + Math.floor(sorte() * 9)}/20${10 + Math.floor(sorte() * 15)}`,
        valorAquisicao: (200 + Math.floor(sorte() * 4800)).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
      });
    }
  });
  // Cada secretaria tem o seu "não encontrados", como no sistema patrimonial.
  const sumidos = local(`${setor}.900`, 'BENS NAO ENCONTRADOS');
  for (let n = 0; n < 3; n++) {
    const [descricao, classe] = um(MOVEIS);
    bens.push({
      codigo: String(codigo++),
      placa: String(placa++),
      descricao,
      localizacao: { codigo: sumidos.codigo, reduzido: sumidos.reduzido, nome: sumidos.nome },
      classificacao: CLASSES.get(classe),
      estadoConservacao: 'REGULAR',
      responsavel: '',
    });
  }
}
// Alguns bens antigos, ainda sem placa (vão receber placa nova na vistoria).
for (const u of unidades.slice(0, 6)) {
  bens.push({
    codigo: String(codigo++),
    placa: '',
    descricao: um(MOVEIS)[0],
    localizacao: { codigo: u.codigo, reduzido: u.reduzido, nome: u.nome },
    classificacao: CLASSES.get('MOVEIS E UTENSILIOS'),
    estadoConservacao: 'REGULAR',
    responsavel: '',
  });
}

// ---------- Base, usuários, inventário ----------
const DIA = 86_400_000;
const hoje = new Date();
hoje.setHours(8, 0, 0, 0);
const inicio = hoje.getTime() - 3 * DIA; // a vistoria começou há 3 dias
let relogio = inicio - DIA;
const db = abrirBase(pasta);
const contas = criarContas(db.conexao, { chaveMestra: chave, agora: () => relogio });

const SENHA = 'Demonstracao2027';
const usuarios = {};
for (const [login, nome, perfil] of [
  ['admin', 'Administrador', 'admin'],
  ['marina.souza', 'Marina Souza', 'operador'],
  ['rafael.lima', 'Rafael Lima', 'operador'],
  ['ana.ribeiro', 'Ana Ribeiro', 'vistoriador'],
  ['bia.santos', 'Beatriz Santos', 'vistoriador'],
  ['caio.mendes', 'Caio Mendes', 'vistoriador'],
  ['davi.rocha', 'Davi Rocha', 'vistoriador'],
  ['controle.interno', 'Controladoria (consulta)', 'consulta'],
])
  usuarios[login] = await contas.criar({ login, nome, perfil, senha: SENHA, trocarSenha: false });

aplicar(db, bens, 'completo');
contas.registrar(usuarios['marina.souza'], 'base.atualizada', `Relatório completo · ${bens.length} bens`);
relogio = inicio - 2 * 3600_000;
const { id: inventario } = db.criarInventario('Inventário 2027');
contas.registrar(usuarios['marina.souza'], 'inventario.criado', 'Inventário 2027');

// ---------- A vistoria: duas duplas, três dias ----------
const DUPLAS = [
  { aparelho: 'tel-ana', dupla: 'Ana e Beatriz', quem: usuarios['ana.ribeiro'] },
  { aparelho: 'tel-caio', dupla: 'Caio e Davi', quem: usuarios['caio.mendes'] },
];
const indice = indexar(db.bens());
const registros = {};
const daUnidade = (u) => bens.filter((b) => b.localizacao.codigo === u.codigo && b.placa);
const guardar = (r) => (registros[r.id] = r);
const leitura = (d, u, placaLida, ts, extra = {}) =>
  guardar({
    id: `L|${d.aparelho}|${u.codigo}|${placaLida}`,
    tipo: 'leitura',
    placa: placaLida,
    unidade: u.codigo,
    aparelho: d.aparelho,
    dupla: d.dupla,
    sala: '',
    manual: false,
    removido: false,
    ts,
    lidoEm: ts,
    ...extra,
  });

// Plano: [unidade, dupla, dia, fração lida, concluir?]
const plano = [
  [0, 0, 0, 1, true],
  [1, 0, 0, 1, true],
  [2, 0, 1, 0.92, true],
  [3, 1, 0, 1, true],
  [4, 1, 0, 0.95, true],
  [5, 1, 1, 0.97, true],
  [6, 0, 1, 1, true],
  [7, 1, 2, 0.6, false],
  [8, 0, 2, 0.88, true],
  [9, 1, 3, 0.45, false],
  [10, 0, 3, 0.3, false],
];
const outras = bens.filter((b) => b.placa);
let novaPlaca = 90001; // placas novas que as duplas levaram
for (const [iu, id, dia, fracao, concluir] of plano) {
  const u = unidades[iu];
  const d = DUPLAS[id];
  let ts = inicio + dia * DIA + (iu % 2) * 3 * 3600_000;
  const lista = daUnidade(u);
  const ler = lista.slice(0, Math.round(lista.length * fracao));
  for (const b of ler) {
    ts += 25_000 + Math.floor(sorte() * 40_000);
    const extra = sorte() < 0.12 ? { estado: um(['REGULAR', 'PESSIMO', 'BOM']) } : {};
    if (extra.estado === 'PESSIMO') extra.temFoto = true;
    if (sorte() < 0.04) extra.manual = true;
    leitura(d, u, b.placa, ts, extra);
  }
  // Um bem de outra unidade encontrado aqui, e às vezes um que estava sumido.
  ts += 60_000;
  leitura(d, u, um(outras.filter((b) => b.localizacao.codigo !== u.codigo)).placa, ts);
  if (iu % 3 === 0) {
    const sumido = bens.find((b) => b.localizacao.nome === 'BENS NAO ENCONTRADOS' && !Object.values(registros).some((r) => r.placa === b.placa));
    if (sumido) leitura(d, u, sumido.placa, (ts += 40_000));
  }
  // Item sem placa na base: cadastrado como novo, com foto.
  if (iu % 2 === 0) {
    ts += 90_000;
    const [descricao, classe] = um(MOVEIS);
    const r = validarCadastro(
      indice,
      registros,
      {
        tipo: 'novo',
        placa: String(novaPlaca++),
        descricao,
        estado: 'NOVO',
        classificacao: `${CLASSES.get(classe).codigo} ${classe}`,
        unidade: u.codigo,
        sala: '',
        dupla: d.dupla,
        temFoto: true,
      },
      d.aparelho,
      ts,
    );
    guardar(r);
  }
  // Bem sem placa recebe placa nova (substituição).
  const semPlaca = bens.find((b) => b.localizacao.codigo === u.codigo && !b.placa);
  if (semPlaca) {
    ts += 120_000;
    guardar(
      validarCadastro(
        indice,
        registros,
        {
          tipo: 'substituido',
          codigoAntigo: semPlaca.codigo,
          placa: String(novaPlaca++),
          descricao: semPlaca.descricao,
          unidade: u.codigo,
          sala: '',
          dupla: d.dupla,
          temFoto: true,
        },
        d.aparelho,
        ts,
      ),
    );
  }
  if (concluir) {
    ts += 300_000;
    guardar({ id: `U|${d.aparelho}|${u.codigo}`, tipo: 'unidade', unidade: u.codigo, situacao: 'concluida', aparelho: d.aparelho, dupla: d.dupla, ts });
  }
  relogio = ts + 600_000;
  contas.registrar(d.quem, 'celular.enviou', `${Object.keys(registros).length} registros · Galaxy A15 (${d.aparelho})`);
}
db.gravarRegistros(inventario, registros);

// ---------- Inventário 2026, já encerrado (para a comparação) ----------
// Todas as unidades conferidas e concluídas. Para a comparação ter o que mostrar:
//  - alguns bens não foram achados em 2026 e foram lidos em 2027 (recuperados);
//  - a unidade que em 2027 ficou com bens de fora tinha tudo em 2026 (sumiram);
//  - alguns bens estavam em outra unidade em 2026 (mudaram de unidade).
const ANO = 365 * DIA;
const anterior = {};
const ini2026 = inicio - ANO;
const naoAchados2026 = new Set();
const emOutra2026 = new Map(); // placa -> unidade onde estava
unidades.forEach((u, iu) => {
  const lista = daUnidade(u);
  if (iu % 2 === 0 && lista[2]) naoAchados2026.add(lista[2].placa);
  if (iu % 4 === 1 && lista[7]) naoAchados2026.add(lista[7].placa);
  if (iu < 6 && lista[3]) emOutra2026.set(lista[3].placa, unidades[(iu + 1) % unidades.length]);
});
unidades.forEach((u, iu) => {
  const d = { aparelho: iu % 2 ? 'tel-2026-b' : 'tel-2026-a', dupla: iu % 2 ? 'Rafael e Davi' : 'Ana e Caio' };
  let ts = ini2026 + Math.floor(iu / 3) * DIA + (iu % 3) * 3 * 3600_000;
  const ler = [
    ...daUnidade(u).filter((b) => !naoAchados2026.has(b.placa) && !emOutra2026.has(b.placa)),
    ...[...emOutra2026].filter(([, onde]) => onde === u).map(([placaLida]) => ({ placa: placaLida })),
  ];
  for (const b of ler) {
    ts += 25_000 + Math.floor(sorte() * 40_000);
    anterior[`L|${d.aparelho}|${u.codigo}|${b.placa}`] = {
      id: `L|${d.aparelho}|${u.codigo}|${b.placa}`,
      tipo: 'leitura',
      placa: b.placa,
      unidade: u.codigo,
      aparelho: d.aparelho,
      dupla: d.dupla,
      sala: '',
      manual: false,
      removido: false,
      ts,
      lidoEm: ts,
    };
  }
  ts += 300_000;
  anterior[`U|${d.aparelho}|${u.codigo}`] = { id: `U|${d.aparelho}|${u.codigo}`, tipo: 'unidade', unidade: u.codigo, situacao: 'concluida', aparelho: d.aparelho, dupla: d.dupla, ts };
});
const { id: inventario2026 } = db.criarInventario('Inventário 2026');
db.gravarRegistros(inventario2026, anterior);
const ap2026 = apurar(db.bens(), anterior);
db.encerrar(inventario2026, {
  situacoes: ap2026.situacoes,
  unidades: [...ap2026.unidades.values()]
    .map((u) => ({
      codigo: u.codigo,
      reduzido: u.reduzido,
      nome: u.nome,
      situacao: u.situacao,
      total: u.total,
      conferidos: u.conferidos.length,
      pendentes: u.pendentes.length,
      naoEncontrados: u.naoEncontrados.length,
      vieram: u.vieram.length,
      saiu: u.saiu.length,
      novos: u.novos.length,
      substituidos: u.substituidos.length,
    }))
    .sort((a, b) => a.codigo.localeCompare(b.codigo)),
});
db.gravarLancamentos(inventario2026, { marcar: itensDeLancamento(ap2026.roteiro).map((i) => i.chave) }, 'Marina Souza', ini2026 + 20 * DIA);
// Datas de criação e encerramento de um ano atrás (o 2027 fica por último na lista).
db.conexao.prepare('UPDATE inventarios SET criado = ?, encerrado = ? WHERE id = ?').run(ini2026 - 2 * 3600_000, ini2026 + 30 * DIA, inventario2026);
db.conexao.prepare('UPDATE inventarios SET criado = ? WHERE id = ?').run(inicio - 2 * 3600_000, inventario);

// ---------- Lançamentos no sistema patrimonial: parte já feita ----------
const ap = apurar(db.bens(), registros);
const itens = itensDeLancamento(ap.roteiro);
const feitos = itens.filter((_, i) => i % 5 !== 0 && i % 7 !== 0).map((i) => i.chave);
db.gravarLancamentos(inventario, { marcar: feitos }, 'Marina Souza', Date.now() - 3600_000);

db.fechar();
// As pendências de implantação não fazem sentido numa demonstração.
writeFileSync(`${pasta}/pendencias-resolvidas.json`, JSON.stringify(['relatorio-completo', 'wifi', 'placas-reais']));
writeFileSync(`${pasta}/demo.json`, JSON.stringify({ inventario, senha: SENHA }));
console.log(`Demonstração criada em demo/dados:
  ${bens.length} bens em ${unidades.length} unidades, ${Object.keys(registros).length} registros de vistoria,
  ${feitos.length} de ${itens.length} lançamentos feitos.
  Usuários (senha ${SENHA}): ${Object.keys(usuarios).join(', ')}`);
