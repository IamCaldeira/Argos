<p align="center">
  <img src="marca/argos-animada.svg" width="420" alt="Argos: vistoria patrimonial" />
</p>

<h1 align="center">Argos</h1>
<p align="center"><em>Cem olhos, sem perdas</em></p>

Vistoria de bens móveis da Prefeitura de Caldeira de Minas: a base e os relatórios ficam no computador; a vistoria é feita no celular, sem internet.

Desenho completo: [docs/superpowers/specs/2026-12-08-vistoria-offline-design.md](docs/superpowers/specs/2026-12-08-vistoria-offline-design.md)

## No computador

No Windows, dê dois cliques em `iniciar-argos.bat`: ele abre o terminal do Argos com a logo e liga o servidor. Ou, pelo terminal:

```
npm install      (só na primeira vez)
npm start
```

Abra http://localhost:3000. A tela tem, em ordem:

1. **Pendências** (aviso grande no topo) até serem resolvidas.
2. **Base de bens:** envie o PDF "Itens por Placa - Completa - Patrimonial".
   - _Mensal:_ só acrescenta e atualiza (aquisições do mês).
   - _Completo:_ base inteira; também dá baixa nos bens ausentes, só nas secretarias presentes no arquivo.
   - Antes de gravar mostra uma prévia; o total é conferido com o da última página; é feita cópia de segurança em `dados/copias/`.
3. **Inventário:** crie um (só um aberto por vez). O QR code serve para parear o celular.
4. **Andamento das unidades**, **relatórios** (roteiro de lançamento em Excel e PDF; relatório da unidade com termo em PDF) e **comparação** entre inventários.

Os dados ficam em `dados/` (banco `argos.db`, fotos, chave do celular).

## No celular (APK)

Instale `entregas/Argos.apk` (permita "instalar apps de fontes desconhecidas"). Com o celular na **mesma rede Wi-Fi** do computador:

1. **Sincronizar** e ler o QR code da tela do computador.
2. Informar os nomes da dupla e escolher a unidade.
3. Ler as placas. Verde: confere. Amarelo: de outra unidade (ou sem cadastro). Vermelho: não leu (dá para digitar).
4. Ao voltar ao Departamento: **Enviar ao computador**.

Sem Wi-Fi: o computador baixa um arquivo de sincronia e o celular salva um arquivo para enviar ("Sem Wi-Fi? Usar arquivo").

### Gerar o APK de novo

```
cd app
npm install
npm run build          (junta o código em app/www)
npx cap sync android
cd android
gradlew.bat assembleDebug     (precisa do Android Studio; JAVA_HOME = pasta jbr dele)
```

O arquivo sai em `app/android/app/build/outputs/apk/debug/`.

## Testes

```
npm test
```

## Limites desta versão

- Sem login: quem estiver na rede com o aplicativo e a chave (QR code) acessa a vistoria. A comunicação na rede local **não é criptografada**.
- O APK é de depuração (assinado com a chave deste computador): para atualizar um celular, gere o APK nesta mesma máquina.
- Só Android.

## Marca e ícones

- A logo aprovada e suas variações (principal, com slogan, completa, só o nome, símbolo e ícone do app) ficam em `marca/`. Para gerar os SVG de novo: `node marca/gerar-marca.mjs`. Para gerar os ícones e a tela de abertura do Android: `node marca/gerar-icones.mjs`.
- Os ícones da interface são do [Font Awesome Free](https://fontawesome.com/) (ícones sob CC BY 4.0, fontes sob SIL OFL 1.1, código sob MIT). O projeto não usa emojis.
