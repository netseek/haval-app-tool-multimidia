package br.com.redesurftank.havalshisuku.radar

import java.io.FilterInputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.GZIPInputStream
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeout

/** Explicit owner-requested HTTPS GET only. No URL persistence, cookies, auth headers or logging. */
internal class RadarImportDownloader(
    private val connectionFactory: (URL) -> HttpURLConnection = { it.openConnection() as HttpURLConnection },
    private val clock: () -> Long = { System.nanoTime() / 1_000_000L }
) {
    companion object {
        const val TOTAL_TIMEOUT_MS = 60_000L
        const val CONNECT_TIMEOUT_MS = 15_000
        const val READ_TIMEOUT_MS = 15_000
        const val MAX_REDIRECTS = 3
        private const val MAX_URL_CHARS = 4096
        private val REDIRECTS = setOf(301, 302, 303, 307, 308)
    }

    class Failure(val code: String, message: String) : IOException(message)

    /** Cancellation closes an active socket rather than waiting for the read timeout. */
    suspend fun download(url: String, source: RadarCamera.Source): MapaRadarCsv.Result =
        withTimeout(TOTAL_TIMEOUT_MS) {
            coroutineScope {
                val active = AtomicReference<HttpURLConnection?>()
                suspendCancellableCoroutine { continuation ->
                    val worker = launch(Dispatchers.IO) {
                        try {
                            val parsed = read(url, source, checkCancelled = { ensureActive() }, onConnection = {
                                active.set(it)
                                if (it != null) ensureActive()
                            })
                            continuation.resume(parsed)
                        } catch (cancelled: CancellationException) {
                            continuation.cancel(cancelled)
                        } catch (failure: Exception) {
                            continuation.resumeWithException(failure)
                        }
                    }
                    continuation.invokeOnCancellation {
                        runCatching { active.getAndSet(null)?.disconnect() }
                        worker.cancel()
                    }
                }
            }
        }

    /** Injectable transport permits deterministic tests without contacting any host. */
    internal fun read(url: String, source: RadarCamera.Source, checkCancelled: () -> Unit = {},
        onConnection: (HttpURLConnection?) -> Unit = {}): MapaRadarCsv.Result {
        require(source.isImported) { "Escolha uma fonte importada." }
        var next = checkedUrl(url)
        val deadline = clock() + TOTAL_TIMEOUT_MS
        var redirects = 0
        fun remaining(): Int {
            checkCancelled()
            val left = deadline - clock()
            if (left <= 0) throw Failure("timeout", "Tempo limite ao baixar a base.")
            return left.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        }
        while (true) {
            remaining()
            val connection = connectionFactory(next)
            try {
                onConnection(connection)
                remaining()
                connection.instanceFollowRedirects = false
                connection.requestMethod = "GET"
                connection.useCaches = false
                connection.connectTimeout = minOf(CONNECT_TIMEOUT_MS, remaining())
                connection.readTimeout = minOf(READ_TIMEOUT_MS, remaining())
                connection.setRequestProperty("Accept", "text/csv, text/plain, application/octet-stream")
                connection.setRequestProperty("Accept-Encoding", "gzip")
                val code = connection.responseCode
                remaining()
                if (code in REDIRECTS) {
                    if (redirects++ >= MAX_REDIRECTS) throw Failure("redirect_limit", "Redirecionamentos demais ao baixar a base.")
                    val location = connection.getHeaderField("Location")
                        ?: throw Failure("redirect_missing", "Redirecionamento sem destino.")
                    val redirected = try { checkedUrl(next.toURI().resolve(location).toString()) }
                        catch (failure: Failure) { throw failure }
                        catch (_: Exception) { throw Failure("invalid_url", "URL HTTPS inválida.") }
                    next = redirected
                    continue
                }
                if (code != HttpURLConnection.HTTP_OK) throw Failure("http_$code", "O servidor não forneceu a base (HTTP $code).")
                val encoding = connection.contentEncoding
                if (!encoding.isNullOrBlank() && !encoding.equals("identity", true) && !encoding.equals("gzip", true))
                    throw Failure("encoding", "Compressão de resposta não suportada.")
                if (connection.contentLengthLong > MapaRadarCsv.MAX_BYTES)
                    throw Failure("size_limit", "Arquivo maior que 8 MiB.")
                var bytes = 0L
                val wire = object : FilterInputStream(connection.inputStream) {
                    private fun counted(n: Int): Int {
                        remaining()
                        if (n > 0) bytes += n
                        if (bytes > MapaRadarCsv.MAX_BYTES) throw Failure("size_limit", "Arquivo maior que 8 MiB.")
                        return n
                    }
                    override fun read(): Int {
                        remaining()
                        val value = `in`.read()
                        counted(if (value < 0) -1 else 1)
                        return value
                    }
                    override fun read(b: ByteArray, off: Int, len: Int): Int {
                        remaining()
                        return counted(`in`.read(b, off, len))
                    }
                }
                val decoded = if (encoding.equals("gzip", true)) GZIPInputStream(wire) else wire
                val result = decoded.use { input -> MapaRadarCsv.parse(input, source) { remaining() } }
                if (connection.contentLengthLong >= 0 && bytes != connection.contentLengthLong)
                    throw Failure("incomplete_response", "Download incompleto; a base atual foi mantida.")
                return result
            } finally {
                onConnection(null)
                connection.disconnect()
            }
        }
    }

    private fun checkedUrl(text: String): URL {
        if (text.length > MAX_URL_CHARS) throw Failure("invalid_url", "URL HTTPS inválida.")
        val uri = try { URI(text.trim()) } catch (_: Exception) { throw Failure("invalid_url", "URL HTTPS inválida.") }
        if (!uri.scheme.equals("https", true) || uri.host.isNullOrBlank() || uri.rawUserInfo != null || uri.rawFragment != null)
            throw Failure("invalid_url", "Use uma URL HTTPS direta, sem usuário, senha ou fragmento.")
        return try { uri.toURL() } catch (_: Exception) { throw Failure("invalid_url", "URL HTTPS inválida.") }
    }
}
