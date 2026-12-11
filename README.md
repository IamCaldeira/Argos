<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="marca/argos-animada-escura.svg" />
    <img src="marca/argos-animada.svg" width="420" alt="Argos: vistoria patrimonial" />
  </picture>
</p>

<h1 align="center">Argos</h1>
<p align="center"><em>Cem olhos, sem perdas</em></p>

## Por que ele existe

Na mitologia grega, Argos Panoptes era o guardião de cem olhos, e dormia com alguns deles sempre abertos. O nome serve bem para quem cuida do patrimônio de uma prefeitura.

Hoje, uma vistoria de bens móveis começa com uma listagem impressa e uma prancheta. A dupla vai de unidade em unidade, de sala em sala, procurando cada plaqueta na lista, olhando se a cadeira, o computador ou o armário está onde deveria estar e anotando tudo à mão: este está aqui, este não achei, este é de outra secretaria, este não tem placa, este ganhou uma placa nova que levamos na bolsa. Cada anotação vai para a margem de uma folha que já está cheia de rasuras.

O trabalho de verdade começa quando a dupla volta. É preciso passar a limpo o que foi escrito na correria, decifrar a letra do colega, descobrir se o "10991" era mesmo 10991, conferir de novo o que ficou em dúvida e corrigir à mão os erros que aparecem nesse caminho. Os bens de outra unidade ficam espalhados pelas anotações, e juntá-los num relatório depende da memória de quem estava lá. O sistema patrimonial não importa dados, então no fim tudo é digitado outra vez, item por item, com mais chances de errar.

Um erro de digitação nessa cadeia pode transformar um bem encontrado em um bem "não localizado", e um bem que só mudou de sala vira uma divergência a investigar no ano seguinte.

O Argos nasceu para trocar esse caderno por um aplicativo. A dupla lê a plaqueta com a câmera do celular, e o aparelho responde na hora: verde quando o bem confere com a unidade, amarelo quando ele pertence a outro local, vermelho quando não foi possível ler. Placa nova e substituição de placa se registram ali mesmo, no lugar onde o bem está. Nada precisa ser passado a limpo, porque nada foi escrito à mão. No fim do dia, os dados voltam para o computador, que gera um roteiro organizado para o lançamento no sistema patrimonial, com as transferências, os cadastros novos, as substituições e os bens reencontrados já separados.

Não troca o trabalho de quem faz a vistoria. Tira dele a parte que mais cansa e mais erra, que é copiar.

## Como funciona

A base de bens da prefeitura inteira fica no servidor do Argos, acessado pelo site. Antes de sair, a pessoa entra no aplicativo com o próprio usuário e baixa a base, e a partir daí a vistoria acontece sem precisar de internet. Quando a dupla volta, o celular envia o que foi lido, e o Argos apura tudo: o que foi conferido, o que está pendente, o que veio de outra unidade, o que é novo e o que foi substituído.

Quando uma unidade é vistoriada por mais de uma dupla, os dados se juntam no servidor, e cada leitura guarda quem a fez e quando.

## No servidor (produção)

Em produção, o Argos roda no servidor da prefeitura com Docker, atrás do Caddy, que cuida do HTTPS com certificado automático, e com backup diário cifrado para fora do servidor. O passo a passo para a TI está em [deploy/IMPLANTACAO.md](deploy/IMPLANTACAO.md). Em resumo:

```
cp deploy/argos.env.exemplo .env      (domínio, chave mestra, destino do backup)
docker compose up -d --build
docker compose exec argos npm run criar-admin -- <login> "<Nome>"
```

## No computador (desenvolvimento)

Para testar no próprio computador, no Windows, dê dois cliques em `iniciar-argos.bat`. Ele abre o terminal do Argos com a logo, liga o servidor e abre o site no navegador. Se o Argos já estiver aberto, só abre o site de novo. Pelo terminal, o equivalente é:

```
npm install      (só na primeira vez)
npm start
npm run criar-admin -- <login> "<Nome>"     (só na primeira vez)
```

Abra http://localhost:3000. A tela segue a ordem do trabalho: um aviso de pendências no topo, depois o envio do relatório "Itens por Placa - Completa - Patrimonial" em PDF, a criação do inventário com o QR code de pareamento, o andamento de cada unidade, os relatórios e a comparação entre inventários.

O envio pode ser mensal, só com as aquisições do mês, ou completo, com a base inteira. O completo também dá baixa nos bens que sumiram, mas só nas secretarias presentes no arquivo. Antes de gravar, o Argos mostra uma prévia e confere o total com o da última página do relatório, e guarda uma cópia de segurança em `dados/copias/`.

Os dados ficam na pasta `dados/`, que não vai para o GitHub.

### Usuários

Não existe tela de primeiro acesso: o primeiro administrador é criado no servidor, com `npm run criar-admin`. Depois, cada pessoa entra com o próprio login, e o administrador cadastra as outras em Administração › Usuários. Há quatro perfis:

- **Vistoriador** usa só o aplicativo: baixa a base e envia as leituras. Não entra no site.
- **Consulta** vê o painel, as unidades, os relatórios e as comparações pelo site, mas não altera nada.
- **Operador do patrimônio** envia a base, abre e encerra inventários, conclui unidades e também usa o aplicativo.
- **Administrador** faz tudo isso e também cuida dos usuários e dos celulares conectados.

Ao cadastrar alguém ou redefinir uma senha, o Argos mostra uma senha provisória uma única vez, e a pessoa cria a própria senha no primeiro login, no site ou no aplicativo. A senha precisa ter pelo menos 10 caracteres, com letras e números.

Administradores precisam ativar a **verificação em duas etapas** no primeiro login: leem um QR code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Aegis…) e guardam 8 códigos de recuperação, que servem uma vez cada se o celular for perdido. Os outros perfis podem ativá-la pelo menu do usuário.

Cinco tentativas erradas bloqueiam o login por 15 minutos, e 20 erros vindos do mesmo endereço bloqueiam esse endereço. A sessão do site termina depois de 2 horas sem uso ou 12 horas depois do login. Entradas, mudanças de usuários, celulares conectados, envios da base e do inventário ficam no registro de ações, com o IP, na mesma página.

Se ninguém conseguir entrar como administrador, rode no servidor:

```
npm run senha -- <login> --admin
(em produção: docker compose exec argos npm run senha -- <login> --admin)
```

O comando mostra uma senha provisória, torna esse usuário administrador e zera a verificação em duas etapas dele.

Cada celular conectado aparece em Usuários › Celulares conectados. Se um aparelho for perdido, desconecte só ele ali. Desativar um usuário ou redefinir a senha dele também desconecta os celulares dessa pessoa.

## No celular

Instale o `Argos.apk` (o Android pede para permitir apps de fontes desconhecidas).

1. Toque em Sincronizar e entre com seu usuário. Na primeira vez, informe o endereço do Argos ou leia o QR code que aparece no site, em Inventário. Se a senha for provisória, o aplicativo pede para criar a sua.
2. Informe os nomes da dupla e escolha a unidade.
3. Leia só a placa que está dentro da mira, uma de cada vez (o aplicativo espera 2 segundos entre uma placa e outra). Verde confere, azul é placa nova (sem cadastro na base ou cadastrada nesta vistoria), amarelo é de outra unidade ou baixada, vermelho não foi lido e pode ser digitado.
4. Com internet, o que foi registrado vai sozinho ao Argos (a cada minuto e logo depois das leituras). O botão Enviar ao Argos continua para mandar na hora.

Na câmera: toque para focar, use a pinça para dar zoom, e o contador no canto mostra quantos bens já foram conferidos e quantos faltam (toque nele para ver a lista). Leu a placa errada? Toque em **Desfazer** no card. Código de barras riscado? Em Digitar número, toque em **Ler o número impresso na placa**: o aplicativo lê o número com a câmera e sugere as placas que existem na base. Ao marcar um bem como regular ou péssimo, o card oferece **Foto do estado**, que sai no relatório da unidade. Cadastro de item novo exige foto.

No menu: **Resumo do dia** (o que a dupla fez hoje), **Alto contraste** (para usar no sol) e **PIN de bloqueio** (o aplicativo pede o PIN ao abrir e ao voltar depois de 2 minutos fora; quem esquecer o PIN sai do usuário e entra de novo com a senha, sem perder o que não foi enviado). Quando o servidor tem uma versão nova, a tela inicial mostra **Atualizar**.

O celular continua conectado até alguém tocar em Sair, no menu, ou até ficar 30 dias sem usar o Argos. Sem internet, o site baixa um arquivo de sincronia e o celular salva um arquivo para enviar depois.

### Gerar o APK de produção

```
cd app
npm install
npm run apk              (ARGOS_URL=https://seu-dominio npm run apk já deixa o endereço preenchido)
```

Sai em `entregas/Argos.apk`, com `entregas/versao.json`. A versão vem do `version` de `app/package.json`: suba o número a cada versão nova (1.0.0 → 1.0.1), senão os celulares não veem a atualização. Para os celulares receberem o aviso, copie os dois arquivos para `dados/app/` no servidor (veja deploy/IMPLANTACAO.md).

O APK é assinado com a chave da prefeitura: `app/android/argos-release.jks` e a senha em `app/android/keystore.properties`. Esses dois arquivos não vão para o git. **Guarde uma cópia deles fora deste computador** (pendrive no cofre, gerenciador de senhas). Sem eles não dá para atualizar o aplicativo já instalado: seria preciso desinstalar em todos os celulares, e o que não foi enviado se perderia.

Precisa do Android Studio, e a variável `JAVA_HOME` deve apontar para a pasta `jbr` dele. Para testar no computador, `gradlew.bat assembleDebug` em `app/android` gera um APK de teste (assinatura diferente: não instala por cima do de produção).

## Testes

```
npm test
```

## Limites desta versão

O aplicativo só fala com o Argos por HTTPS (a exceção é `localhost`, para testes). Só funciona em Android. A leitura do número impresso, o toque para focar e o zoom só existem no aplicativo, não na versão de navegador.

## Marca e ícones

A logo e suas variações ficam em `marca/`. Para gerar os SVG de novo, rode `node marca/gerar-marca.mjs`, e para os ícones e a tela de abertura do Android, `node marca/gerar-icones.mjs`.

Os ícones da interface são do [Font Awesome Free](https://fontawesome.com/), com ícones sob CC BY 4.0, fontes sob SIL OFL 1.1 e código sob MIT.

O desenho completo do sistema está em [docs/superpowers/specs/2026-12-08-vistoria-offline-design.md](docs/superpowers/specs/2026-12-08-vistoria-offline-design.md).
