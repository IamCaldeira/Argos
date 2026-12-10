// Configuração do Argos por variáveis de ambiente. Em produção, segredos e domínio vêm só daqui:
// nada sensível fica no código nem no repositório.
//
//   ARGOS_PRODUCAO=1          liga as exigências de produção (HTTPS, cookie Secure, HSTS)
//   ARGOS_DOMINIO             domínio(s) aceitos, separados por vírgula (ex.: argos.caldeirademinas.mg.gov.br)
//   ARGOS_URL_PUBLICA         endereço que o celular usa (padrão: https://<primeiro domínio>)
//   ARGOS_CHAVE_MESTRA        32 bytes em base64; cifra os segredos da verificação em duas etapas
//   ARGOS_ATRAS_DE_PROXY=1    confia no X-Forwarded-For do proxy (Caddy) para saber o IP real
//   ARGOS_DADOS               pasta dos dados (padrão: ./dados)
//   ARGOS_PORTA               porta HTTP do Argos (padrão: 3000)
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';

export class ErroConfig extends Error {}

function lerChaveMestra(texto) {
  const chave = Buffer.from(String(texto).trim(), 'base64');
  if (chave.length !== 32)
    throw new ErroConfig('ARGOS_CHAVE_MESTRA precisa ter 32 bytes em base64. Gere com: openssl rand -base64 32');
  return chave;
}

export function lerConfig(env = process.env, padraoDados) {
  const producao = env.ARGOS_PRODUCAO === '1';
  const dataDir = env.ARGOS_DADOS || padraoDados;
  const dominios = String(env.ARGOS_DOMINIO ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  const porta = Number(env.ARGOS_PORTA) || 3000;

  let chaveMestra;
  if (env.ARGOS_CHAVE_MESTRA) chaveMestra = lerChaveMestra(env.ARGOS_CHAVE_MESTRA);
  else if (producao) throw new ErroConfig('Defina ARGOS_CHAVE_MESTRA (openssl rand -base64 32).');
  else {
    // Desenvolvimento: gera uma chave local na pasta de dados.
    mkdirSync(dataDir, { recursive: true });
    const arquivo = join(dataDir, 'chave-mestra.txt');
    if (!existsSync(arquivo)) writeFileSync(arquivo, randomBytes(32).toString('base64'), { mode: 0o600 });
    chaveMestra = lerChaveMestra(readFileSync(arquivo, 'utf8'));
  }

  if (producao && !dominios.length) throw new ErroConfig('Defina ARGOS_DOMINIO com o domínio do Argos.');
  const urlPublica = (env.ARGOS_URL_PUBLICA || (producao ? `https://${dominios[0]}` : `http://localhost:${porta}`))
    .trim()
    .replace(/\/$/, '');
  if (producao && !urlPublica.startsWith('https://'))
    throw new ErroConfig('Em produção, ARGOS_URL_PUBLICA precisa começar com https://');

  return {
    producao,
    dataDir,
    dominios,
    urlPublica,
    chaveMestra,
    porta,
    atrasDeProxy: env.ARGOS_ATRAS_DE_PROXY === '1',
  };
}
