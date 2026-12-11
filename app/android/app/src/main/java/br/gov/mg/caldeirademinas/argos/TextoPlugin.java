package br.gov.mg.caldeirademinas.argos;

import android.graphics.Bitmap;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.camera.view.PreviewView;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

// Lê o número impresso na placa quando o código de barras está riscado ou desbotado.
// Usa a imagem que a câmera do leitor já está mostrando, recortada no retângulo da mira.
@CapacitorPlugin(name = "Texto")
public class TextoPlugin extends Plugin {

    private TextRecognizer reconhecedor;

    @PluginMethod
    public void lerNaMira(PluginCall call) {
        Double x = call.getDouble("x");
        Double y = call.getDouble("y");
        Double w = call.getDouble("largura");
        Double h = call.getDouble("altura");
        Double telaW = call.getDouble("larguraTela");
        Double telaH = call.getDouble("alturaTela");
        if (x == null || y == null || w == null || h == null || telaW == null || telaH == null || telaW <= 0 || telaH <= 0) {
            call.reject("Área de leitura inválida.");
            return;
        }
        getActivity()
            .runOnUiThread(() -> {
                Bitmap imagem;
                try {
                    WebView pagina = getBridge().getWebView();
                    PreviewView previa = FocoPlugin.acharPrevia((ViewGroup) pagina.getParent());
                    Bitmap quadro = previa == null ? null : previa.getBitmap();
                    if (quadro == null) {
                        call.reject("A câmera não está ligada.");
                        return;
                    }
                    // Pixels CSS da página → pixels da imagem mostrada (mesma conta do toque para focar).
                    int[] posPagina = new int[2];
                    int[] posPrevia = new int[2];
                    pagina.getLocationOnScreen(posPagina);
                    previa.getLocationOnScreen(posPrevia);
                    double ex = pagina.getWidth() / telaW;
                    double ey = pagina.getHeight() / telaH;
                    double fx = (double) quadro.getWidth() / previa.getWidth();
                    double fy = (double) quadro.getHeight() / previa.getHeight();
                    int esq = limitar((int) Math.round((x * ex + posPagina[0] - posPrevia[0]) * fx), quadro.getWidth());
                    int topo = limitar((int) Math.round((y * ey + posPagina[1] - posPrevia[1]) * fy), quadro.getHeight());
                    int dir = limitar((int) Math.round(((x + w) * ex + posPagina[0] - posPrevia[0]) * fx), quadro.getWidth());
                    int baixo = limitar((int) Math.round(((y + h) * ey + posPagina[1] - posPrevia[1]) * fy), quadro.getHeight());
                    imagem = (dir - esq > 20 && baixo - topo > 20)
                        ? Bitmap.createBitmap(quadro, esq, topo, dir - esq, baixo - topo)
                        : quadro;
                } catch (Exception erro) {
                    call.reject("Não foi possível pegar a imagem da câmera: " + erro.getMessage());
                    return;
                }
                if (reconhecedor == null) reconhecedor = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                reconhecedor
                    .process(InputImage.fromBitmap(imagem, 0))
                    .addOnSuccessListener(texto -> {
                        JSArray linhas = new JSArray();
                        for (Text.TextBlock bloco : texto.getTextBlocks()) {
                            for (Text.Line linha : bloco.getLines()) linhas.put(linha.getText());
                        }
                        JSObject resposta = new JSObject();
                        resposta.put("linhas", linhas);
                        call.resolve(resposta);
                    })
                    .addOnFailureListener(erro -> call.reject("Não foi possível ler o texto: " + erro.getMessage()));
            });
    }

    private static int limitar(int valor, int maximo) {
        return Math.max(0, Math.min(valor, maximo));
    }

    @Override
    protected void handleOnDestroy() {
        if (reconhecedor != null) reconhecedor.close();
    }
}
