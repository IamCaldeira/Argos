// Confere uma cópia restaurada do backup: o banco abre, está íntegro e tem dados.
//   npm run verificar-copia -- <pasta restaurada>
// Usado pelo deploy/testar-restauracao.sh. Sai com erro se algo estiver errado.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const pasta = process.argv[2];
const banco = pasta && join(pasta, 'copia-para-backup', 'argos.db');
if (!banco || !existsSync(banco)) {
  console.error(`Não achei ${banco ?? '<pasta>/copia-para-backup/argos.db'}.`);
  process.exit(1);
}
const db = new DatabaseSync(banco, { readOnly: true });
const integridade = db.prepare('PRAGMA integrity_check').get();
const conta = (tabela) => {
  try {
    return db.prepare(`SELECT COUNT(*) AS n FROM ${tabela}`).get().n;
  } catch {
    return 0;
  }
};
const resumo = {
  integridade: Object.values(integridade)[0],
  bens: conta('bens'),
  inventarios: conta('inventarios'),
  registros: conta('registros'),
  usuarios: conta('usuarios'),
  fotos: existsSync(join(pasta, 'fotos'))
    ? readdirSync(join(pasta, 'fotos'), { recursive: true }).filter((f) => String(f).endsWith('.jpg')).length
    : 0,
};
db.close();
console.log(resumo);
if (resumo.integridade !== 'ok' || !resumo.usuarios) {
  console.error('A cópia restaurada NÃO está boa.');
  process.exit(1);
}
console.log('Cópia restaurada conferida: o banco abre, está íntegro e tem dados.');
