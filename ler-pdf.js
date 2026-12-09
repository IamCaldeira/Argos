// Uso: node ler-pdf.js [arquivo.pdf] [página]   (lê uma página; o padrão é a primeira)
import { readFile } from 'node:fs/promises';
import { readPage } from './lib/pdf.js';

const [path = 'arquivos-teste/GABINETE.pdf', page = '1'] = process.argv.slice(2);
const { totalPaginas, item } = await readPage(await readFile(path), Number(page));
console.log(`Página ${page} de ${totalPaginas}`);
console.log(JSON.stringify(item, null, 2));
