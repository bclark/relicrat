package net.digitalbc.relicrat

import android.webkit.WebView
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject

/**
 * WebView has no window.print() and cannot save blob: links, so a small script passes those two
 * requests to the app. Only the main frame of the owner's server can reach it, and it can only ask
 * for the print dialog or offer a file, which the owner then saves or refuses.
 */
class PageBridge(
    private val origin: String,
    private val onPrint: (WebView) -> Unit,
    private val onFile: (name: String, type: String, base64: String) -> Unit,
    private val onFailure: (tooLarge: Boolean) -> Unit,
) {
    fun install(view: WebView) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(view, "relicratApp", setOf(origin)) { source, message, sender, isMainFrame, _ ->
                // The type comes before the data: reading a binary message as text throws.
                if (isMainFrame && ServerAddress.originOf(sender.toString()) == origin && message.type == WebMessageCompat.TYPE_STRING) {
                    message.data?.takeIf { it.length <= MAX_MESSAGE }?.let { receive(source, it) }
                }
            }
            WebViewCompat.addDocumentStartJavaScript(view, SCRIPT, setOf(origin))
        }
    }

    private fun receive(view: WebView, text: String) {
        val message = runCatching { JSONObject(text) }.getOrNull() ?: return
        when (message.optString("kind")) {
            "print" -> onPrint(view)
            "file" -> onFile(message.optString("name"), message.optString("type"), message.optString("data"))
            "too-large" -> onFailure(true)
            "failed" -> onFailure(false)
        }
    }

    companion object {
        const val MAX_FILE = 10 * 1024 * 1024
        private const val MAX_MESSAGE = MAX_FILE / 3 * 4 + 4096

        fun available() = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
            WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)

        // fetch() holds on to the blob at once, so the page may revoke its address right after the click.
        private val SCRIPT = """
            (() => {
              const app = window.relicratApp;
              if (window !== window.top || !app) return;
              const send = message => app.postMessage(JSON.stringify(message));
              const save = async link => {
                const name = link.download;
                try {
                  const blob = await (await fetch(link.href)).blob();
                  if (blob.size > $MAX_FILE) { send({kind: 'too-large'}); return; }
                  const reader = new FileReader();
                  reader.onerror = () => send({kind: 'failed'});
                  reader.onload = () => send({kind: 'file', name, type: blob.type, data: reader.result.split(',')[1] || ''});
                  reader.readAsDataURL(blob);
                } catch { send({kind: 'failed'}); }
              };
              const clicked = event => {
                const link = event.target instanceof Element && event.target.closest('a[download]');
                if (!link || !link.href.startsWith('blob:') || event.defaultPrevented) return;
                event.preventDefault();
                void save(link);
              };
              document.addEventListener('click', clicked);
              const click = HTMLElement.prototype.click;
              HTMLAnchorElement.prototype.click = function () {
                if (!this.isConnected) this.addEventListener('click', clicked, {once: true});
                click.call(this);
              };
              window.print = () => send({kind: 'print'});
            })();
        """.trimIndent()
    }
}
