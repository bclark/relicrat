package net.digitalbc.relicrat

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.content.res.Configuration
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.Settings
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.inputmethod.EditorInfo
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.content.edit
import androidx.core.graphics.Insets
import androidx.core.net.toUri
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isEmpty
import androidx.core.widget.doAfterTextChanged
import androidx.webkit.WebStorageCompat
import androidx.webkit.WebViewFeature
import java.io.ByteArrayInputStream
import java.io.File
import java.util.concurrent.Executors

/** Shows the owner's RelicRat site and supplies what a browser would: address, files, camera, printing. */
class MainActivity : ComponentActivity() {
    enum class Problem(val title: Int, val message: Int) {
        UNKNOWN_HOST(R.string.unknown_host_title, R.string.unknown_host),
        UNREACHABLE(R.string.unreachable_title, R.string.unreachable),
        TIMEOUT(R.string.timeout_title, R.string.timeout),
        CERTIFICATE(R.string.certificate_title, R.string.certificate),
        SERVER(R.string.server_error_title, R.string.server_error),
        STOPPED(R.string.stopped_title, R.string.stopped),
        OLD_WEBVIEW(R.string.old_webview_title, R.string.old_webview),
    }

    sealed interface Screen {
        data class Setup(val text: String, val message: Int? = null, val busy: Boolean = false) : Screen
        data object Opening : Screen
        data class Failed(val problem: Problem) : Screen
        data object Site : Screen
    }

    private lateinit var root: FrameLayout
    private lateinit var pages: FrameLayout
    private lateinit var cover: FrameLayout
    private var screen: Screen = Screen.Opening
    private var origin: String? = null
    private var site: WebView? = null
    private var popup: WebView? = null

    private val main = Handler(Looper.getMainLooper())
    private val background = Executors.newCachedThreadPool()
    private val downloads by lazy { Downloads(applicationContext) }
    private val photos by lazy { File(cacheDir, "photos") }
    private val settings by lazy { getSharedPreferences("server", MODE_PRIVATE) }
    private val slowOpening = Runnable {
        site?.stopLoading()
        fail(Problem.TIMEOUT)
    }

    private var save: Save? = null
    private var fileAnswer: ValueCallback<Array<Uri>>? = null
    private var photo: File? = null
    private var cameraAnswer: ((Boolean) -> Unit)? = null
    private var cameraRequest: PermissionRequest? = null

    private val askCamera = registerForActivityResult(ActivityResultContracts.RequestPermission(), ::cameraAnswered)
    private val takePhoto = registerForActivityResult(TakePhoto()) { taken ->
        val file = photo
        photo = null
        if (taken && file != null && file.length() > 0) {
            answerFiles(listOf(photoUri(file)))
        } else {
            file?.delete()
            answerFiles(emptyList())
        }
    }
    private val chooseFiles = registerForActivityResult(ChooseFiles()) { chosen ->
        answerFiles(chosen.filter { it.isFromAnotherApp(packageName) })
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        WebView.setWebContentsDebuggingEnabled(applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0)
        // A new page has no photos in use.
        photos.deleteRecursively()

        pages = FrameLayout(this)
        cover = FrameLayout(this)
        root = FrameLayout(this).apply {
            addView(pages, MATCH_PARENT, MATCH_PARENT)
            addView(cover, MATCH_PARENT, MATCH_PARENT)
        }
        setContentView(root)
        keepClearOfSystemBars()
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = goBack()
        })

        origin = settings.getString(ORIGIN, null)?.let { (ServerAddress.parse(it) as? ServerAddress.Result.Valid)?.origin }
        resumeSave(savedInstanceState)
        if (origin == null) {
            show(Screen.Setup(savedInstanceState?.getString(TYPED).orEmpty()))
        } else {
            offerShortcut()
            open()
        }
        if (savedInstanceState == null) handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    /** The launcher shortcut only opens the question. Nothing else is read from an intent. */
    private fun handle(intent: Intent) {
        if (intent.action == CHANGE_SERVER && origin != null) confirmChange()
    }

    override fun onStart() {
        super.onStart()
        site?.onResume()
        popup?.onResume()
    }

    override fun onStop() {
        // Hides the page, which stops its camera. Permission questions only pause the app and must not do this.
        popup?.onPause()
        site?.onPause()
        CookieManager.getInstance().flush()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        save?.takeIf { it.dialogOpen }?.let {
            outState.putString(SAVE_ID, it.id)
            outState.putString(SAVE_ORIGIN, it.origin)
        }
        (screen as? Screen.Setup)?.let { outState.putString(TYPED, it.text) }
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        answerFiles(emptyList())
        // An open save dialog answers the next activity, which then needs the file.
        if (isFinishing || save?.dialogOpen != true) dropSave()
        closePopup()
        removeSite()
        background.shutdown()
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // The page stays as it is. The app's own screens are drawn again in the new colors and sizes.
        enableEdgeToEdge()
        window.setBackgroundDrawableResource(R.color.page)
        listOfNotNull(site, popup).forEach { it.settings.textZoom = textZoom() }
        if (screen != Screen.Site) show(screen)
    }

    private fun textZoom() = (resources.configuration.fontScale * 100).toInt()

    private fun keepClearOfSystemBars() {
        val covered = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val space = insets.getInsets(covered)
            view.setPadding(space.left, space.top, space.right, space.bottom)
            // Zeroed rather than consumed, so WebView hears about every change.
            WindowInsetsCompat.Builder(insets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build()
        }
    }

    // Native screens

    private fun show(next: Screen) {
        val focused = (cover.findFocus() as? EditText)?.selectionStart
        val changed = next::class != screen::class || cover.isEmpty()
        screen = next
        cover.removeAllViews()
        cover.setBackgroundColor(getColor(R.color.page))
        val covered = next != Screen.Site
        cover.visibility = if (covered) View.VISIBLE else View.GONE
        pages.importantForAccessibility =
            if (covered) View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        when (next) {
            is Screen.Setup -> showSetup(next, focused)
            is Screen.Failed -> showProblem(next.problem)
            Screen.Opening -> layoutInflater.inflate(R.layout.opening, cover)
            Screen.Site -> (popup ?: site)?.requestFocus()
        }
        if (changed && covered) ViewCompat.setAccessibilityPaneTitle(cover, getString(R.string.app_name))
    }

    private fun showSetup(state: Screen.Setup, cursor: Int?) {
        layoutInflater.inflate(R.layout.setup, cover)
        val address = cover.findViewById<EditText>(R.id.address)
        val message = cover.findViewById<TextView>(R.id.message)
        val connect = cover.findViewById<Button>(R.id.connect)
        address.setText(state.text)
        address.isEnabled = !state.busy
        connect.isEnabled = !state.busy
        if (state.busy) connect.setText(R.string.connecting)
        address.doAfterTextChanged { typed ->
            (screen as? Screen.Setup)?.let { screen = it.copy(text = typed.toString()) }
        }
        connect.setOnClickListener { connect(address.text.toString()) }
        address.setOnEditorActionListener { _, action, _ ->
            if (action == EditorInfo.IME_ACTION_GO) connect(address.text.toString())
            action == EditorInfo.IME_ACTION_GO
        }
        // After a problem the next step is to correct the address.
        if (!state.busy && (cursor != null || state.message != null)) {
            address.requestFocus()
            address.setSelection((cursor ?: address.length()).coerceAtMost(address.length()))
        }
        // Set after the view is on screen, so TalkBack reads it out.
        state.message?.let { text ->
            message.post {
                message.setText(text)
                message.visibility = View.VISIBLE
                message.requestRectangleOnScreen(Rect(0, 0, message.width, message.height))
            }
        }
    }

    private fun showProblem(problem: Problem) {
        layoutInflater.inflate(R.layout.problem, cover)
        cover.findViewById<TextView>(R.id.title).setText(problem.title)
        cover.findViewById<TextView>(R.id.message).setText(problem.message)
        cover.findViewById<TextView>(R.id.server).text = getString(R.string.server_line, origin)
        cover.findViewById<Button>(R.id.retry).setOnClickListener { open() }
        cover.findViewById<Button>(R.id.change).setOnClickListener { confirmChange() }
    }

    // Choosing a server

    private fun connect(typed: String) {
        if ((screen as? Screen.Setup)?.busy != false) return
        val wanted = when (val result = ServerAddress.parse(typed)) {
            is ServerAddress.Result.Valid -> result.origin
            is ServerAddress.Result.Invalid -> return show(Screen.Setup(typed, message(result.problem)))
        }
        show(Screen.Setup(typed, busy = true))
        background.execute {
            val answer = ServerCheck.ask(wanted)
            main.post {
                if (isDestroyed) return@post
                if (answer != ServerCheck.Answer.RELICRAT) {
                    show(Screen.Setup(typed, message(answer)))
                } else {
                    settings.edit { putString(ORIGIN, wanted) }
                    origin = wanted
                    offerShortcut()
                    open()
                }
            }
        }
    }

    private fun message(problem: ServerAddress.Problem) = when (problem) {
        ServerAddress.Problem.EMPTY -> R.string.address_empty
        ServerAddress.Problem.SCHEME -> R.string.address_scheme
        ServerAddress.Problem.CLEARTEXT -> R.string.address_cleartext
        ServerAddress.Problem.CREDENTIALS -> R.string.address_credentials
        ServerAddress.Problem.EXTRA -> R.string.address_extra
        ServerAddress.Problem.INVALID -> R.string.address_invalid
    }

    private fun message(answer: ServerCheck.Answer) = when (answer) {
        ServerCheck.Answer.OTHER_ADDRESS -> R.string.wrong_address
        ServerCheck.Answer.NOT_READY -> R.string.not_ready
        ServerCheck.Answer.UNKNOWN_HOST -> R.string.unknown_host
        ServerCheck.Answer.UNREACHABLE -> R.string.unreachable
        ServerCheck.Answer.TIMEOUT -> R.string.timeout
        ServerCheck.Answer.CERTIFICATE -> R.string.certificate
        ServerCheck.Answer.RELICRAT, ServerCheck.Answer.OTHER_SITE -> R.string.not_relicrat
    }

    /** A shortcut built here opens the running app. One declared in the manifest would destroy the page first. */
    private fun offerShortcut() {
        val intent = Intent(CHANGE_SERVER, null, this, MainActivity::class.java)
        getSystemService(ShortcutManager::class.java)?.dynamicShortcuts = listOf(
            ShortcutInfo.Builder(this, "change-server")
                .setShortLabel(getString(R.string.change_server))
                .setIcon(Icon.createWithResource(this, R.mipmap.ic_launcher))
                .setIntent(intent)
                .build(),
        )
    }

    private var changeQuestion: AlertDialog? = null

    private fun confirmChange() {
        if (changeQuestion?.isShowing == true) return
        changeQuestion = AlertDialog.Builder(this)
            .setTitle(R.string.change_title)
            .setMessage(R.string.change_message)
            .setPositiveButton(R.string.change_server) { _, _ -> forgetServer() }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    private fun forgetServer() {
        val old = origin.orEmpty()
        origin = null
        settings.edit { remove(ORIGIN) }
        getSystemService(ShortcutManager::class.java)?.removeAllDynamicShortcuts()
        answerFiles(emptyList())
        dropSave()
        closePopup()
        site?.clearCache(true)
        removeSite()
        photos.deleteRecursively()
        show(Screen.Setup(old, busy = true))
        val done = {
            CookieManager.getInstance().flush()
            if (!isDestroyed && origin == null) show(Screen.Setup(old))
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DELETE_BROWSING_DATA)) {
            WebStorageCompat.deleteBrowsingData(WebStorage.getInstance(), mainExecutor) { done() }
        } else {
            WebStorage.getInstance().deleteAllData()
            CookieManager.getInstance().removeAllCookies { done() }
        }
    }

    // The site

    private fun open() {
        val address = origin ?: return
        show(Screen.Opening)
        main.removeCallbacks(slowOpening)
        main.postDelayed(slowOpening, OPENING_LIMIT_MS)
        val view = site ?: newWebView(address, SiteClient(address)).also {
            site = it
            pages.addView(it, 0, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        }
        if (view.url != null) return view.reload()
        ifCurrent(view) { load(view, address) }
    }

    private fun load(view: WebView, address: String) = view.loadUrl("$address/")

    /**
     * The site gives every request a time limit through these two functions. Without the first nobody can sign in,
     * without the second barcode and title lookups fail. Asking for them, not for a version number, lets every
     * WebView in that works, whoever built it.
     */
    private fun ifCurrent(view: WebView, proceed: () -> Unit) {
        view.evaluateJavascript("typeof AbortSignal.timeout === 'function' && typeof AbortSignal.any === 'function'") { answer ->
            if (view !== site) return@evaluateJavascript
            if (answer == "true" && PageBridge.available()) return@evaluateJavascript proceed()
            removeSite()
            fail(Problem.OLD_WEBVIEW)
        }
    }

    private fun opened() {
        if (screen != Screen.Opening) return
        main.removeCallbacks(slowOpening)
        show(Screen.Site)
    }

    private fun fail(problem: Problem) {
        main.removeCallbacks(slowOpening)
        if (origin != null) show(Screen.Failed(problem))
    }

    private fun goBack() {
        val page = site
        val small = popup
        when {
            small != null -> if (small.canGoBack()) small.goBack() else closePopup()
            screen is Screen.Setup || page == null || !page.canGoBack() -> moveTaskToBack(true)
            else -> {
                if (screen is Screen.Failed) {
                    show(Screen.Opening)
                    main.postDelayed(slowOpening, OPENING_LIMIT_MS)
                }
                page.goBack()
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled") // The owner's own site needs it, and only its pages open here.
    private fun newWebView(address: String, client: SiteClient): WebView = WebView(this).apply {
        setBackgroundColor(getColor(R.color.page))
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // The scanner starts its own muted preview after the permission question.
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            textZoom = textZoom()
            setGeolocationEnabled(false)
            setSupportMultipleWindows(true)
        }
        webViewClient = client
        webChromeClient = SiteChrome(address)
        setDownloadListener { url, _, _, _, _ -> download(this, url, address) }
        PageBridge(address, ::printPage, { name, type, data -> prepare(address, null) { keep(it, name, type, data) } }) { tooLarge ->
            toast(if (tooLarge) R.string.save_too_large else R.string.save_failed)
        }.install(this)
        val reveal = Runnable { evaluateJavascript(REVEAL_FIELD, null) }
        addOnLayoutChangeListener { _, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom ->
            val resized = right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop
            if (resized && ViewCompat.getRootWindowInsets(root)?.isVisible(WindowInsetsCompat.Type.ime()) == true) {
                removeCallbacks(reveal)
                // The page takes on its new size a moment later.
                postDelayed(reveal, 250)
            }
        }
    }

    private fun removeSite() {
        site?.let { pages.removeView(it); it.destroy() }
        site = null
        main.removeCallbacks(slowOpening)
    }

    private fun closePopup() {
        val view = popup ?: return
        popup = null
        pages.removeView(view)
        view.destroy()
        site?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_AUTO
        if (screen == Screen.Site) site?.requestFocus()
    }

    private fun openInBrowser(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, url.toUri()).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            toast(R.string.no_app)
        } catch (_: SecurityException) {
            toast(R.string.no_app)
        }
    }

    private inner class SiteClient(private val address: String) : WebViewClient() {
        /** The page being opened, so a certificate error on it can be told from one on a small part of a page. */
        @Volatile private var opening: String? = null

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            val destination = ServerAddress.destination(url, address)
            if (destination == ServerAddress.Destination.APP) return false
            if (request.isForMainFrame) {
                if (destination == ServerAddress.Destination.BROWSER) openInBrowser(url)
                leftBehind(view)
            }
            return true
        }

        /** After a redirect to somewhere else, an empty new window or an unfinished first page would remain. */
        private fun leftBehind(view: WebView) {
            if (view === popup) {
                if (view.visibility != View.VISIBLE) main.post { if (view === popup) closePopup() }
            } else if (screen == Screen.Opening) {
                fail(Problem.SERVER)
            }
        }

        /** Called once an answer has arrived, so after any redirect. */
        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (view === popup && ServerAddress.originOf(url) == address) {
                view.visibility = View.VISIBLE
                view.requestFocus()
                site?.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            }
        }

        /** Refuses direct requests to other origins. Android doesn't ask again when the server redirects a part of a page. See ADR 0014. */
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url.toString()
            if (request.isForMainFrame) opening = url
            val scheme = request.url.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return null
            if (ServerAddress.originOf(url) == address) return null
            return WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            opening = null
            if (view === site) opened()
        }

        override fun onPageFinished(view: WebView, url: String) {
            opening = null
            if (view === site) opened()
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) return
            pageFailed(view, when (error.errorCode) {
                ERROR_HOST_LOOKUP -> Problem.UNKNOWN_HOST
                ERROR_TIMEOUT -> Problem.TIMEOUT
                ERROR_FAILED_SSL_HANDSHAKE -> Problem.CERTIFICATE
                else -> Problem.UNREACHABLE
            })
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (!request.isForMainFrame) return
            // RelicRat explains its own problems on a page. These come from whatever stands in front of it, often blank.
            if (response.statusCode >= 500 || response.statusCode == 401 || view === popup) pageFailed(view, Problem.SERVER)
        }

        @SuppressLint("WebViewClientOnReceivedSslError") // Always refused.
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (error.url == opening) pageFailed(view, Problem.CERTIFICATE)
        }

        private fun pageFailed(view: WebView, problem: Problem) {
            if (view === site) {
                // A certificate problem is also reported as a failed connection. Keep the useful reason.
                if (screen != Screen.Failed(Problem.CERTIFICATE)) fail(problem)
            } else if (view === popup) {
                main.post { if (view === popup) closePopup() }
                AlertDialog.Builder(this@MainActivity).setMessage(R.string.page_failed).setPositiveButton(R.string.ok, null).show()
            }
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === popup) {
                closePopup()
            } else if (view === site) {
                answerFiles(emptyList())
                closePopup()
                removeSite()
                fail(Problem.STOPPED)
            }
            return true
        }
    }

    private inner class SiteChrome(private val address: String) : WebChromeClient() {
        // Console messages can hold addresses and collection details, so they never reach the system log.
        override fun onConsoleMessage(message: ConsoleMessage) = true

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, resultMsg: Message): Boolean {
            if (!isUserGesture || view !== site || popup != null) return false
            // Shown only once a page of this server appears in it. Links elsewhere go to the browser instead.
            val child = newWebView(address, SiteClient(address))
            popup = child
            child.visibility = View.INVISIBLE
            pages.addView(child, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            (resultMsg.obj as WebView.WebViewTransport).webView = child
            resultMsg.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) {
            if (window === popup) closePopup()
        }

        override fun onShowFileChooser(view: WebView, answer: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            answerFiles(emptyList())
            fileAnswer = answer
            val types = params.acceptTypes.flatMap { it.split(',') }.map { it.trim() }.filter { it.isNotEmpty() }
            val images = types.isNotEmpty() && types.all { it.startsWith("image/") }
            val request = ChooseFiles.Request(if (images) types else emptyList(), params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
            if (images && packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) choosePhoto(request) else launchFor(chooseFiles, request)
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            val wantsVideoOnly = request.resources.contentEquals(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
            if (!wantsVideoOnly || ServerAddress.originOf(request.origin.toString()) != address || cameraRequest != null) {
                request.deny()
                return
            }
            cameraRequest = request
            withCamera { allowed ->
                // The page may have stopped waiting in the meantime.
                if (cameraRequest === request) {
                    cameraRequest = null
                    if (allowed) request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else request.deny()
                }
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (cameraRequest === request) cameraRequest = null
        }
    }

    // Camera permission

    private fun withCamera(answer: (Boolean) -> Unit) {
        when {
            checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED -> answer(true)
            cameraAnswer != null -> answer(false)
            else -> {
                cameraAnswer = answer
                askCamera.launch(Manifest.permission.CAMERA)
            }
        }
    }

    private fun cameraAnswered(allowed: Boolean) {
        val answer = cameraAnswer
        cameraAnswer = null
        // Android stops asking after a second refusal. A refusal it would explain came before that.
        val mayExplain = shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
        val refusedForGood = !allowed && !mayExplain && settings.getBoolean(CAMERA_REFUSED, false)
        if (allowed) settings.edit { remove(CAMERA_REFUSED) } else if (mayExplain) settings.edit { putBoolean(CAMERA_REFUSED, true) }
        answer?.invoke(allowed)
        if (refusedForGood && answer != null) {
            AlertDialog.Builder(this)
                .setTitle(R.string.camera_off_title)
                .setMessage(R.string.camera_off)
                .setPositiveButton(R.string.open_settings) { _, _ ->
                    try {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:$packageName".toUri()))
                    } catch (_: ActivityNotFoundException) {
                        toast(R.string.no_app)
                    }
                }
                .setNegativeButton(R.string.not_now, null)
                .show()
        }
    }

    // Choosing files

    /** The page can ask again only after it has an answer, so every path ends here. */
    private fun answerFiles(chosen: List<Uri>) {
        fileAnswer?.onReceiveValue(chosen.toTypedArray().takeIf { it.isNotEmpty() })
        fileAnswer = null
    }

    private fun choosePhoto(request: ChooseFiles.Request) {
        val choices = arrayOf(getString(R.string.take_photo), getString(R.string.choose_photo))
        AlertDialog.Builder(this)
            .setTitle(R.string.add_photo)
            .setItems(choices) { _, choice -> if (choice == 0) takePhotoWithPermission() else launchFor(chooseFiles, request) }
            .setNegativeButton(R.string.cancel) { _, _ -> answerFiles(emptyList()) }
            .setOnCancelListener { answerFiles(emptyList()) }
            .show()
    }

    private fun takePhotoWithPermission() = withCamera { allowed ->
        if (allowed) {
            photos.mkdirs()
            val file = File(photos, "photo-${System.currentTimeMillis()}.jpg")
            photo = file
            launchFor(takePhoto, photoUri(file))
        } else {
            answerFiles(emptyList())
            toast(R.string.camera_denied)
        }
    }

    private fun photoUri(file: File) = FileProvider.getUriForFile(this, "$packageName.files", file)

    private fun <T> launchFor(launcher: ActivityResultLauncher<T>, input: T) {
        try {
            launcher.launch(input)
        } catch (_: ActivityNotFoundException) {
            answerFiles(emptyList())
            toast(R.string.no_app)
        }
    }

    // Saving files

    private fun download(view: WebView, url: String, address: String) {
        if (view === popup && view.visibility != View.VISIBLE) closePopup()
        if (ServerAddress.originOf(url) == address) prepare(address, R.string.downloading) { fetch(it, url) } else toast(R.string.save_failed)
    }

    private fun prepare(address: String, notice: Int?, get: Downloads.(Save) -> Downloads.Offer) {
        if (address != origin) return
        if (save != null) return toast(R.string.save_busy)
        val current = Save(address)
        save = current
        notice?.let(::toast)
        background.execute {
            val offer = runCatching { downloads.get(current) }
            // Dropping removes the file too, but this thread may have written it after that.
            if (current.dropped) downloads.discard(current)
            main.post {
                if (current !== save) return@post
                offer.onSuccess {
                    current.dialogOpen = true
                    try {
                        saveDialog(current).launch(it)
                    } catch (_: ActivityNotFoundException) {
                        dropSave()
                        toast(R.string.no_app)
                    }
                }.onFailure {
                    dropSave()
                    toast(if (it is Downloads.TooLarge) R.string.save_too_large else R.string.save_failed)
                }
            }
        }
    }

    /** Each save has its own key, so a late answer can't be taken for the answer to a newer one. */
    private fun saveDialog(current: Save): ActivityResultLauncher<Downloads.Offer> =
        activityResultRegistry.register("save-${current.id}", SaveFile()) { saveChosen(current, it) }

    /** After Android recreated the app under an open save dialog, its answer still arrives here. */
    private fun resumeSave(state: Bundle?) {
        val id = state?.getString(SAVE_ID)
        if (id != null && origin != null && state.getString(SAVE_ORIGIN) == origin) {
            save = Save(origin.orEmpty(), id).apply { dialogOpen = true }
        }
        downloads.discardAllBut(save)
        save?.let(::saveDialog)
    }

    private fun saveChosen(current: Save, destination: Uri?) {
        if (current !== save) return
        current.dialogOpen = false
        if (destination == null) return dropSave()
        if (!destination.isFromAnotherApp(packageName)) {
            dropSave()
            return toast(R.string.save_failed)
        }
        current.writing = true
        background.execute {
            val result = runCatching { downloads.saveTo(current, destination) }
            main.post {
                if (current !== save) return@post
                save = null
                toast(if (result.isSuccess) R.string.saved else R.string.save_failed)
            }
        }
    }

    /** Forgets the current file. Whatever still arrives for it is ignored without a word. */
    private fun dropSave() {
        val current = save ?: return
        save = null
        current.dropped = true
        if (!current.writing) downloads.discard(current)
    }

    private fun printPage(view: WebView) {
        val name = getString(R.string.app_name)
        try {
            getSystemService(PrintManager::class.java)
                .print(name, view.createPrintDocumentAdapter(name), PrintAttributes.Builder().build())
        } catch (_: RuntimeException) {
            toast(R.string.print_failed)
        }
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()

    companion object {
        const val CHANGE_SERVER = "net.digitalbc.relicrat.CHANGE_SERVER"
        private const val ORIGIN = "origin"
        private const val CAMERA_REFUSED = "camera_refused"
        private const val SAVE_ID = "save_id"
        private const val SAVE_ORIGIN = "save_origin"
        private const val TYPED = "typed"
        /** Turning the phone with the keyboard open can leave the field being typed in below the keyboard. */
        private const val REVEAL_FIELD = """(() => {
            const field = document.activeElement;
            if (!field || !field.matches('input, textarea, select, [contenteditable]')) return;
            const box = field.getBoundingClientRect();
            if ((box.top < 0 || box.bottom > innerHeight) && box.height <= innerHeight) field.scrollIntoView({block: 'center'});
        })()"""
        private const val OPENING_LIMIT_MS = 30_000L
    }
}
