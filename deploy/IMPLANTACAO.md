# Implantação do Argos no servidor da prefeitura

Este guia é para quem vai instalar e manter o Argos no servidor próprio da prefeitura. O Argos roda em três contêineres Docker:

| Serviço  | O que faz                                              | Exposto à internet?        |
| -------- | ------------------------------------------------------ | -------------------------- |
| `argos`  | O sistema (site e API do aplicativo)                   | Não. Só o Caddy o alcança. |
| `caddy`  | HTTPS com certificado automático (Let's Encrypt)       | Sim, portas 80 e 443       |
| `copias` | Backup diário, cifrado, para fora do servidor (restic) | Não                        |

## 1. O que é preciso

- Um servidor com Ubuntu Server 24.04 LTS: 2 vCPU, 4 GB de RAM, 40 GB de disco.
- As portas 80 e 443 abertas da internet até o servidor. Se houver firewall ou roteador na frente, é preciso encaminhar as duas portas.
- Um nome no DNS da prefeitura apontando para o IP público do servidor, por exemplo `argos.caldeirademinas.mg.gov.br` (registro A).
- Um lugar **fora deste servidor** para os backups. Pode ser outro servidor da prefeitura acessível por SFTP, ou um armazenamento S3. As cópias saem já cifradas.
- Um cofre de senhas, ou um envelope lacrado guardado com a chefia, para os segredos do passo 3.

## 2. Preparar o servidor

Entre pelo SSH com um usuário que tenha `sudo`, e não como root. Instale sua chave SSH antes. No seu computador, rode `ssh-copy-id usuario@servidor`.

```sh
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/IamCaldeira/Argos.git argos && cd argos
sudo sh deploy/endurecer-ubuntu.sh
```

O script faz quatro coisas:

- liga as atualizações de segurança automáticas;
- configura o firewall para deixar entrar só SSH, 80 e 443;
- deixa o SSH aceitar só chave, sem senha e sem login de root;
- liga o fail2ban.

**Antes de fechar a sessão, teste um novo login SSH.**

Depois, instale o Docker pelo repositório oficial, seguindo https://docs.docker.com/engine/install/ubuntu/. Em seguida, coloque seu usuário no grupo `docker`.

## 3. Configurar

```sh
cp deploy/argos.env.exemplo .env
chmod 600 .env
openssl rand -base64 32   # cole em ARGOS_CHAVE_MESTRA
openssl rand -base64 32   # cole em RESTIC_PASSWORD
nano .env                 # domínio, e-mail e destino do backup
```

Se o backup for para outro servidor por SFTP:

1. Crie a chave: `ssh-keygen -t ed25519 -f deploy/ssh/id_ed25519 -N ""`.
2. Instale a chave pública (`deploy/ssh/id_ed25519.pub`) no servidor de backup.
3. Grave a impressão digital dele: `ssh-keyscan servidor-backup > deploy/ssh/known_hosts`.

**Guarde uma cópia do `.env` no cofre.** Sem a `RESTIC_PASSWORD`, nenhum backup pode ser restaurado. Sem a `ARGOS_CHAVE_MESTRA`, os dados continuam intactos, mas a verificação em duas etapas de todos precisa ser refeita (passo 9).

## 4. Subir

```sh
docker compose up -d --build
docker compose ps          # argos deve estar "healthy"
docker compose logs caddy  # deve mostrar o certificado obtido
```

Abra `https://argos.caldeirademinas.mg.gov.br`. O cadeado deve aparecer sem aviso.

## 5. Criar o primeiro administrador

Não existe tela de "primeiro acesso" na internet. O administrador só é criado no servidor:

```sh
docker compose exec argos npm run criar-admin -- gabriel.caldeira "Gabriel Caldeira"
```

O comando mostra uma senha provisória. No primeiro login, a pessoa:

1. troca a senha;
2. ativa a verificação em duas etapas, lendo um QR code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Aegis…);
3. guarda os 8 códigos de recuperação.

Crie pelo menos **dois administradores**, para a equipe não depender de uma pessoa só. Os outros usuários são criados pelo site, em Administração › Usuários.

## 6. Aplicativo dos celulares

Gere o APK de produção já apontando para o endereço do Argos (no computador que tem a chave de assinatura, `app/android/argos-release.jks` e `keystore.properties`):

```sh
cd app
ARGOS_URL=https://argos.caldeirademinas.mg.gov.br npm run apk
```

Depois publique no servidor, para que os celulares vejam **Atualizar** na tela inicial e qualquer pessoa possa baixar em `https://argos.caldeirademinas.mg.gov.br/app/Argos.apk`:

```sh
# no computador: leve os dois arquivos para a pasta do Argos no servidor
scp entregas/Argos.apk entregas/versao.json usuario@servidor:~/argos/
# no servidor, na pasta do compose.yaml: copie para o volume de dados
docker compose exec argos mkdir -p /dados/app
docker compose cp Argos.apk argos:/dados/app/Argos.apk
docker compose cp versao.json argos:/dados/app/versao.json
```

Copie o `Argos.apk` antes do `versao.json`: o aviso só aparece quando os dois estão lá. A cada versão nova, suba `version` em `app/package.json` antes de gerar o APK.

A chave de assinatura não está no git nem no backup do servidor: guarde uma cópia dela em lugar seguro. Perder a chave obriga a desinstalar o aplicativo em todos os celulares.

Cada pessoa entra no aplicativo com o próprio usuário. Use o perfil Vistoriador para quem só usa o celular. O aplicativo só aceita HTTPS.

## 7. Backup

O backup roda sozinho todo dia às 3h. Ele guarda 7 cópias diárias, 5 semanais e 12 mensais, e aos domingos confere 10% dos dados guardados.

- **Testar agora:** `docker compose exec copias sh /scripts/copias.sh`
- **Ver as cópias:** `docker compose exec copias restic snapshots`
- **Testar a restauração (uma vez por mês):** `sh deploy/testar-restauracao.sh`. O script baixa a última cópia e confere se o banco abre íntegro.
- **Alerta:** crie um verificador gratuito em https://healthchecks.io e coloque o endereço em `COPIAS_AVISO_URL`. Se o backup falhar ou deixar de rodar, você recebe um e-mail.

O Argos grava a cada 15 minutos uma cópia consistente do banco em `copia-para-backup/`, e é ela que vai para o backup. Por isso, o backup das 3h tem no máximo 15 minutos de defasagem.

## 8. Atualizar o Argos

```sh
docker compose exec copias sh /scripts/copias.sh   # backup antes
git pull
docker compose up -d --build
```

## 9. Recuperar o acesso

Se ninguém consegue entrar como administrador (senha esquecida ou celular do autenticador perdido), rode:

```sh
docker compose exec argos npm run senha -- gabriel.caldeira --admin
```

O comando gera uma senha provisória e zera a verificação em duas etapas dessa pessoa, que configura tudo de novo no próximo login.

Pelo site, um administrador faz o mesmo por qualquer usuário: o ícone da chave, em Usuários.

## 10. Desastre: restaurar em outro servidor

1. Prepare o servidor novo (passos 2 a 4) com o **mesmo `.env`** guardado no cofre.
2. Pare o Argos e restaure os dados:
   ```sh
   docker compose stop argos
   docker run --rm --env-file .env -v argos_dados:/dados -v "$PWD/deploy/ssh:/root/.ssh:ro" \
     restic/restic:0.17.3 restore latest --tag argos --target /
   docker compose run --rm --no-deps --entrypoint cp argos \
     /dados/copia-para-backup/argos.db /dados/argos.db
   docker compose up -d
   ```
3. Confira os dados pelo site.

## Por que é seguro

- **Rede:** só o Caddy fica exposto, e só por HTTPS. O HTTP só redireciona. O HSTS obriga o navegador a usar HTTPS.
- **Contêineres:**
  - rodam sem root;
  - o sistema de arquivos é só leitura e o contêiner não tem capacidades extras do Linux;
  - há limite de memória e de processos.
- **Login:**
  - senhas com scrypt;
  - cookie `__Host-` com Secure, HttpOnly e SameSite=Strict;
  - sessão expira com 2 h sem uso;
  - 5 erros bloqueiam o usuário por 15 minutos, e 20 erros do mesmo IP bloqueiam o IP.
- **Duas etapas:** obrigatória para administradores. O segredo fica cifrado com a chave mestra, que não está no banco.
- **Celulares:** cada aparelho tem o próprio token, que pode ser desconectado sozinho em Usuários › Celulares conectados.
- **Registro de ações:** guarda quem fez o quê, quando e de qual IP. Nunca guarda senhas.
- **Backup:** cifrado antes de sair do servidor, guardado fora dele, e a restauração é testável.
