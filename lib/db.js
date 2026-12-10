// Banco local (SQLite) com a base de bens, os inventários e o que veio dos celulares.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export function abrirBase(pasta) {
  mkdirSync(pasta, { recursive: true });
  const db = new DatabaseSync(join(pasta, 'argos.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS bens (codigo TEXT PRIMARY KEY, dados TEXT NOT NULL, baixado INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS envios (data INTEGER, tipo TEXT, total INTEGER, novos INTEGER, atualizados INTEGER, baixas INTEGER);
    CREATE TABLE IF NOT EXISTS inventarios (id TEXT PRIMARY KEY, nome TEXT, criado INTEGER, encerrado INTEGER, foto_final TEXT);
    CREATE TABLE IF NOT EXISTS registros (inventario TEXT, id TEXT, ts INTEGER, dados TEXT, PRIMARY KEY (inventario, id));
    CREATE TABLE IF NOT EXISTS lancamentos (inventario TEXT, chave TEXT, em INTEGER, quem TEXT, PRIMARY KEY (inventario, chave));
  `);

  const transacao = (fn) => {
    db.exec('BEGIN');
    try {
      const saida = fn();
      db.exec('COMMIT');
      return saida;
    } catch (erro) {
      db.exec('ROLLBACK');
      throw erro;
    }
  };
  const inventario = (l) => l && { id: l.id, nome: l.nome, criado: l.criado, encerrado: l.encerrado };

  return {
    conexao: db,
    fechar: () => db.close(),

    bens: () =>
      db
        .prepare('SELECT dados, baixado FROM bens')
        .all()
        .map((l) => ({ ...JSON.parse(l.dados), baixado: Boolean(l.baixado) })),

    gravarBens(salvar, baixar, envio) {
      const upsert = db.prepare(
        'INSERT INTO bens (codigo, dados, baixado) VALUES (?, ?, 0) ON CONFLICT(codigo) DO UPDATE SET dados = excluded.dados, baixado = 0',
      );
      const baixa = db.prepare('UPDATE bens SET baixado = 1 WHERE codigo = ?');
      transacao(() => {
        for (const bem of salvar) upsert.run(bem.codigo, JSON.stringify(bem));
        for (const bem of baixar) baixa.run(bem.codigo);
        db.prepare('INSERT INTO envios VALUES (?, ?, ?, ?, ?, ?)').run(
          Date.now(),
          envio.tipo,
          envio.total,
          envio.novos,
          envio.atualizados,
          baixar.length,
        );
      });
    },

    envios: () => db.prepare('SELECT * FROM envios ORDER BY data DESC').all(),

    // Cópia consistente do banco inteiro (o arquivo vivo pode estar no meio de uma gravação).
    // Grava num temporário e renomeia, para o backup nunca pegar uma cópia pela metade.
    copiaPara(destino) {
      mkdirSync(dirname(destino), { recursive: true });
      const temporario = `${destino}.${randomBytes(4).toString('hex')}.tmp`;
      db.prepare('VACUUM INTO ?').run(temporario);
      renameSync(temporario, destino);
      return destino;
    },

    copiaDeSeguranca() {
      const copias = join(pasta, 'copias');
      mkdirSync(copias, { recursive: true });
      const nome = `argos-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(2).toString('hex')}.db`;
      db.prepare('VACUUM INTO ?').run(join(copias, nome));
      for (const velha of readdirSync(copias).sort().slice(0, -30)) rmSync(join(copias, velha));
    },

    criarInventario(nome) {
      const id = randomBytes(6).toString('hex');
      db.prepare('INSERT INTO inventarios (id, nome, criado) VALUES (?, ?, ?)').run(id, nome, Date.now());
      return { id, nome };
    },
    inventarios: () => db.prepare('SELECT * FROM inventarios ORDER BY criado DESC, rowid DESC').all().map(inventario),
    inventario: (id) => inventario(db.prepare('SELECT * FROM inventarios WHERE id = ?').get(id)),
    inventarioAberto: () =>
      inventario(
        db.prepare('SELECT * FROM inventarios WHERE encerrado IS NULL ORDER BY criado DESC, rowid DESC').get(),
      ),
    encerrar(id, fotoFinal) {
      db.prepare('UPDATE inventarios SET encerrado = ?, foto_final = ? WHERE id = ?').run(
        Date.now(),
        JSON.stringify(fotoFinal),
        id,
      );
    },
    fotoFinal: (id) =>
      JSON.parse(db.prepare('SELECT foto_final FROM inventarios WHERE id = ?').get(id)?.foto_final ?? 'null'),

    // O que já foi lançado no sistema patrimonial: chave do item -> { em, quem }.
    lancamentos: (id) =>
      new Map(
        db
          .prepare('SELECT chave, em, quem FROM lancamentos WHERE inventario = ?')
          .all(id)
          .map((l) => [l.chave, { em: l.em, quem: l.quem }]),
      ),
    gravarLancamentos(id, { marcar = [], desmarcar = [] }, quem, em = Date.now()) {
      const inserir = db.prepare(
        'INSERT INTO lancamentos (inventario, chave, em, quem) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING',
      );
      const apagar = db.prepare('DELETE FROM lancamentos WHERE inventario = ? AND chave = ?');
      transacao(() => {
        for (const chave of marcar) inserir.run(id, chave, em, quem);
        for (const chave of desmarcar) apagar.run(id, chave);
      });
    },

    registros: (id) =>
      Object.fromEntries(
        db
          .prepare('SELECT id, dados FROM registros WHERE inventario = ?')
          .all(id)
          .map((l) => [l.id, JSON.parse(l.dados)]),
      ),
    gravarRegistros(inventarioId, registros) {
      const upsert = db.prepare(`INSERT INTO registros VALUES (?, ?, ?, ?)
        ON CONFLICT(inventario, id) DO UPDATE SET ts = excluded.ts, dados = excluded.dados WHERE excluded.ts >= registros.ts`);
      transacao(() => {
        for (const r of Object.values(registros)) upsert.run(inventarioId, r.id, r.ts, JSON.stringify(r));
      });
    },
  };
}
