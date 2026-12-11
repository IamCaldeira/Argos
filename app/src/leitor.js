// Leitor de códigos de barras. No aplicativo usa o ML Kit (nativo); no navegador, o ZXing (reserva e testes).
import { Capacitor, registerPlugin } from '@capacitor/core';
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

// Plugin do próprio aplicativo (FocoPlugin.java): foca a câmera no ponto tocado.
const Foco = registerPlugin('Foco');
// Plugin do próprio aplicativo (TextoPlugin.java): lê o número impresso na imagem da mira.
const Texto = registerPlugin('Texto');

// A câmera nativa enxerga a tela inteira. Fica só com o código cujo centro está dentro da mira
// (com uma folga pequena) e, havendo mais de um, com o mais perto do centro dela.
// O plugin dá os cantos em pixels do aparelho; a mira está em pixels CSS.
export function maisPertoDaMira(codigos, mira, escala = window.devicePixelRatio || 1) {
  const folga = 0.08 * Math.min(mira.width, mira.height);
  const cx = mira.left + mira.width / 2;
  const cy = mira.top + mira.height / 2;
  let melhor = null;
  let menor = Infinity;
  for (const codigo of codigos) {
    const cantos = codigo.cornerPoints;
    if (!cantos?.length) continue; // sem posição, não dá para saber se está na mira
    const x = cantos.reduce((s, [px]) => s + px, 0) / cantos.length / escala;
    const y = cantos.reduce((s, [, py]) => s + py, 0) / cantos.length / escala;
    const dentro =
      x >= mira.left - folga && x <= mira.right + folga && y >= mira.top - folga && y <= mira.bottom + folga;
    const distancia = Math.hypot(x - cx, y - cy);
    if (dentro && distancia < menor) [melhor, menor] = [codigo, distancia];
  }
  return melhor;
}

export function criarLeitor() {
  let parar = async () => {};
  let lanterna = async () => {};
  let focar = async () => {};
  let zoom = null; // { min, max, atual, definir(r) } quando a câmera permite
  let lerTexto = null;
  let ativo = false;

  // modo: 'placa' ou 'qr'. video: elemento usado só no navegador. mira: retângulo da tela onde a placa deve estar.
  async function iniciar({ modo, video, mira, aoLer, aoErro }) {
    await pararTudo();
    ativo = true;
    try {
      return await (nativo
        ? iniciarNativo({ modo, mira, aoLer, aoErro })
        : iniciarNavegador({ modo, video, aoLer, aoErro }));
    } catch (erro) {
      await pararTudo(); // não deixa o leitor "ligado" se a câmera não abriu
      throw erro;
    }
  }

  async function iniciarNativo({ modo, mira, aoLer, aoErro }) {
    const permissao = await BarcodeScanner.requestPermissions();
    if (permissao.camera !== 'granted' && permissao.camera !== 'limited')
      throw Object.assign(new Error('Permita o uso da câmera.'), { name: 'NotAllowedError' });
    const escuta = await BarcodeScanner.addListener('barcodesScanned', ({ barcodes }) => {
      const comTexto = barcodes.filter((b) => b.rawValue ?? b.displayValue);
      const lido = modo === 'qr' || !mira ? comTexto[0] : maisPertoDaMira(comTexto, mira.getBoundingClientRect());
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
    focar = async (x, y) => Foco.focar({ x, y, largura: window.innerWidth, altura: window.innerHeight });
    if (mira)
      lerTexto = async () => {
        const r = mira.getBoundingClientRect();
        const { linhas } = await Texto.lerNaMira({
          x: r.left,
          y: r.top,
          largura: r.width,
          altura: r.height,
          larguraTela: window.innerWidth,
          alturaTela: window.innerHeight,
        });
        return linhas ?? [];
      };
    try {
      const [{ zoomRatio: min }, { zoomRatio: max }, { zoomRatio: atual }] = await Promise.all([
        BarcodeScanner.getMinZoomRatio(),
        BarcodeScanner.getMaxZoomRatio(),
        BarcodeScanner.getZoomRatio(),
      ]);
      if (max > min) zoom = { min, max, atual, definir: (r) => BarcodeScanner.setZoomRatio({ zoomRatio: r }) };
    } catch {
      zoom = null;
    }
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
    const capacidades = faixa.getCapabilities?.() ?? {};
    if (capacidades.zoom?.max > capacidades.zoom?.min)
      zoom = {
        min: capacidades.zoom.min,
        max: capacidades.zoom.max,
        atual: faixa.getSettings().zoom ?? capacidades.zoom.min,
        definir: (r) => faixa.applyConstraints({ advanced: [{ zoom: r }] }),
      };
    focar = async (x, y) => {
      // Navegadores que aceitam ponto de foco (Chrome no Android); nos outros, não faz nada.
      if (!faixa.getCapabilities?.().focusMode?.includes('single-shot')) return;
      const r = video.getBoundingClientRect();
      const ponto = { x: (x - r.left) / r.width, y: (y - r.top) / r.height };
      await faixa.applyConstraints({ advanced: [{ focusMode: 'single-shot', pointsOfInterest: [ponto] }] });
    };
    return { lanterna: Boolean(faixa.getCapabilities?.().torch) };
  }

  async function pararTudo() {
    if (!ativo) return;
    ativo = false;
    focar = async () => {};
    zoom = null;
    lerTexto = null;
    await parar();
  }

  return {
    iniciar,
    parar: pararTudo,
    lanterna: () => lanterna(),
    focar: (x, y) => focar(x, y),
    // Zoom com pinça: null se a câmera não tiver zoom.
    get zoom() {
      return zoom;
    },
    // Ler o número impresso (só no aplicativo): null no navegador.
    get lerTexto() {
      return lerTexto;
    },
    get ativo() {
      return ativo;
    },
  };
}
