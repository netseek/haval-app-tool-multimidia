package br.com.redesurftank.havalshisuku.radar.review

import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Handler
import android.os.Looper
import br.com.redesurftank.havalshisuku.hud.HudOverlayController
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.Executor
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** Durable writes are FIFO and bounded, off the Radar/GPS looper. No diagnostic capture dependency. */
class RadarReviewRecorder(
    private val store: () -> ReviewStore,
    private val executor: Executor = ThreadPoolExecutor(1, 1, 30L, TimeUnit.SECONDS,
        ArrayBlockingQueue(128), { runnable -> Thread(runnable, "RadarReviewStorage").apply { isDaemon = true } },
        ThreadPoolExecutor.AbortPolicy()).apply { allowCoreThreadTimeOut(true) }
) {
    fun record(value: ReviewObservation, onSaved: (Boolean) -> Unit = {}) =
        submit({ store().saveObservation(value) }, onSaved)

    /** A user discard wins over a pending post-trigger update; missing data is not recreated. */
    fun update(value: ReviewObservation, onSaved: (Boolean) -> Unit = {}) =
        submit({ store().updateObservation(value); Unit }, onSaved)

    private fun submit(write: () -> Unit, onSaved: (Boolean) -> Unit) {
        try {
            executor.execute {
                val saved = runCatching { write() }.isSuccess
                runCatching { onSaved(saved) }
            }
        } catch (_: RuntimeException) { runCatching { onSaved(false) } }
    }
}

/** Sonification uses an existing stream without requesting focus or stopping RadarSoundPlayer. */
internal object RadarReviewFeedback {
    enum class Result { SAVED, INCOMPLETE, FAILED, DISABLED, DEMO }
    private val main = Handler(Looper.getMainLooper())

    fun show(result: Result) {
        main.post {
            val message = when (result) {
                Result.SAVED -> "Ponto salvo"
                Result.INCOMPLETE -> "Salvo sem GPS"
                Result.FAILED -> "Falha ao salvar"
                Result.DISABLED -> "Ligue o radar"
                Result.DEMO -> "Encerre o teste"
            }
            HudOverlayController.showReviewNotice(message)
            val tone = runCatching { ToneGenerator(AudioManager.STREAM_NOTIFICATION, 65) }.getOrNull() ?: return@post
            val signal = when (result) {
                Result.SAVED -> ToneGenerator.TONE_PROP_ACK
                Result.INCOMPLETE -> ToneGenerator.TONE_PROP_PROMPT
                Result.FAILED, Result.DISABLED, Result.DEMO -> ToneGenerator.TONE_PROP_NACK
            }
            val started = runCatching { tone.startTone(signal, 180) }.getOrDefault(false)
            if (started) main.postDelayed({ runCatching { tone.release() } }, 250L)
            else runCatching { tone.release() }
        }
    }
}
