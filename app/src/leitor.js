// Leitor de códigos de barras. No aplicativo usa o ML Kit (nativo); no navegador, o ZXing (reserva e testes).
import { Capacitor } from '@capacitor/core';
import { BarcodeScanner, BarcodeFormat } from '@capacitor-mlkit/barcode-scanning';

const FORMATOS_PLACA = ['Code128', 'Code39', 'Code93', 'ITF', 'Codabar', 'EAN13', 'EAN8'];
const FORMATOS_ML = [
  BarcodeFormat.Code128,
  BarcodeFormat.Code39,
  BarcodeFormat.Code93,
  BarcodeFormat.Itf,
  BarcodeFormat.Codabar,
  BarcodeFormat.Ean13,
  BarcodeFormat.Ean8,
];

export const nativo = Capacitor.isNativePlatform();

export function criarLeitor() {
  let parar = async () => {};
  let lanterna = async () => {};
  let ativo = false;

  // modo: 'placa' ou 'qr'. video: elemento usado só no navegador.
  async function iniciar({ modo, video, aoLer, aoErro }) {
    await pararTudo();
    ativo = true;
    try {
      return await (nativo ? iniciarNativo({ modo, aoLer, aoErro }) : iniciarNavegador({ modo, video, aoLer, aoErro }));
    } catch (erro) {
      await pararTudo(); // não deixa o leitor "ligado" se a câmera não abriu
      throw erro;
    }
  }

  async function iniciarNativo({ modo, aoLer, aoErro }) {
    const permissao = await BarcodeScanner.requestPermissions();
    if (permissao.camera !== 'granted' && permissao.camera !== 'limited')
      throw Object.assign(new Error('Permita o uso da câmera.'), { name: 'NotAllowedError' });
    const escuta = await BarcodeScanner.addListener('barcodesScanned', ({ barcodes }) => {
      const lido = barcodes.find((b) => b.rawValue ?? b.displayValue);
      if (lido) aoLer((lido.rawValue ?? lido.displayValue).trim());
    });
    const erro = await BarcodeScanner.addListener('scanError', (e) => aoErro?.(new Error(e.message)));
    document.documentElement.classList.add('camera-nativa');
    parar = async () => {
      document.documentElement.classList.remove('camera-nativa');
      await escuta.remove();
      await erro.remove();
      await BarcodeScanner.stopScan().catch(() => {});
    };
    await BarcodeScanner.startScan({ formats: modo === 'qr' ? [BarcodeFormat.QrCode] : FORMATOS_ML, autoZoom: true });
    lanterna = async () => BarcodeScanner.toggleTorch();
    const { available } = await BarcodeScanner.isTorchAvailable().catch(() => ({ available: false }));
    return { lanterna: available };
  }

  async function iniciarNavegador({ modo, video, aoLer, aoErro }) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Câmera indisponível neste navegador.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    video.srcObject = stream;
    await video.play();
    const [faixa] = stream.getVideoTracks();
    ZXingWASM.prepareZXingModule({
      overrides: { locateFile: (p, prefixo) => (p.endsWith('.wasm') ? './zxing_reader.wasm' : prefixo + p) },
    });
    const tela = document.createElement('canvas');
    const contexto = tela.getContext('2d', { willReadFrequently: true });
    let candidato = '';
    let rodando = true;

    const passo = async () => {
      if (!rodando) return;
      try {
        const { videoWidth: vw, videoHeight: vh, clientWidth: cw, clientHeight: ch } = video;
        if (vw && cw && !document.hidden) {
          // QR code: imagem inteira. Placa: só o retângulo de mira, para não ler a placa do lado.
          const escala = Math.max(cw / vw, ch / vh);
          const w = modo === 'qr' ? vw : (0.9 * cw) / escala;
          const h = modo === 'qr' ? vh : (0.3 * ch) / escala;
          tela.width = Math.round(w);
          tela.height = Math.round(h);
          contexto.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, tela.width, tela.height);
          const [achado] = await ZXingWASM.readBarcodes(contexto.getImageData(0, 0, tela.width, tela.height), {
            formats: modo === 'qr' ? ['QRCode'] : FORMATOS_PLACA,
            tryHarder: true,
            maxNumberOfSymbols: 1,
          });
          const texto = achado?.isValid ? achado.text.trim() : '';
          // Só aceita quando duas imagens seguidas dão o mesmo texto.
          if (texto && texto === candidato) aoLer(texto);
          candidato = texto;
        }
      } catch (erro) {
        aoErro?.(erro);
      }
      setTimeout(passo, 120);
    };
    passo();
    parar = async () => {
      rodando = false;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
    lanterna = async () => faixa.applyConstraints({ advanced: [{ torch: !faixa.getSettings().torch }] });
    return { lanterna: Boolean(faixa.getCapabilities?.().torch) };
  }

  async function pararTudo() {
    if (!ativo) return;
    ativo = false;
    await parar();
  }

  return {
    iniciar,
    parar: pararTudo,
    lanterna: () => lanterna(),
    get ativo() {
      return ativo;
    },
  };
}
