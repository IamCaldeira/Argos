package br.gov.mg.caldeirademinas.argos;

import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.camera.core.CameraControl;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.MeteringPoint;
import androidx.camera.view.PreviewView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import io.capawesome.capacitorjs.plugins.mlkit.barcodescanning.BarcodeScanner;
import java.util.concurrent.TimeUnit;

// Toque para focar: o leitor de placas (ML Kit) não oferece foco, mas deixa o controle da câmera público.
// Foca e mede a luz no ponto tocado; depois de alguns segundos a câmera volta ao foco automático contínuo.
@CapacitorPlugin(name = "Foco")
public class FocoPlugin extends Plugin {

    @PluginMethod
    public void focar(PluginCall call) {
        Double x = call.getDouble("x");
        Double y = call.getDouble("y");
        Double largura = call.getDouble("largura");
        Double altura = call.getDouble("altura");
        if (x == null || y == null || largura == null || altura == null || largura <= 0 || altura <= 0) {
            call.reject("Ponto de foco inválido.");
            return;
        }
        getActivity()
            .runOnUiThread(() -> {
                try {
                    CameraControl controle = BarcodeScanner.getCameraControl();
                    WebView pagina = getBridge().getWebView();
                    PreviewView previa = acharPrevia((ViewGroup) pagina.getParent());
                    if (controle == null || previa == null) {
                        call.reject("A câmera não está ligada.");
                        return;
                    }
                    // A página informa o ponto em pixels CSS; converte para pixels da imagem da câmera.
                    int[] posPagina = new int[2];
                    int[] posPrevia = new int[2];
                    pagina.getLocationOnScreen(posPagina);
                    previa.getLocationOnScreen(posPrevia);
                    float px = (float) (x * pagina.getWidth() / largura) + posPagina[0] - posPrevia[0];
                    float py = (float) (y * pagina.getHeight() / altura) + posPagina[1] - posPrevia[1];
                    MeteringPoint ponto = previa.getMeteringPointFactory().createPoint(px, py);
                    FocusMeteringAction acao = new FocusMeteringAction.Builder(
                        ponto,
                        FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE
                    )
                        .setAutoCancelDuration(5, TimeUnit.SECONDS)
                        .build();
                    controle.startFocusAndMetering(acao);
                    call.resolve();
                } catch (Exception erro) {
                    call.reject("Não foi possível focar: " + erro.getMessage());
                }
            });
    }

    // O ML Kit põe a imagem da câmera (PreviewView) atrás da página, no mesmo grupo de telas.
    private PreviewView acharPrevia(ViewGroup grupo) {
        if (grupo == null) return null;
        for (int i = 0; i < grupo.getChildCount(); i++) {
            View filho = grupo.getChildAt(i);
            if (filho instanceof PreviewView) return (PreviewView) filho;
        }
        return null;
    }
}
