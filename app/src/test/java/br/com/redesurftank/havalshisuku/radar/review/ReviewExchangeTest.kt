package br.com.redesurftank.havalshisuku.radar.review

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class ReviewExchangeTest {
    private fun fixture(name: String): ByteArray = requireNotNull(javaClass.getResourceAsStream("/radar-review/$name")).use { it.readBytes() }

    @Test fun browserFixtureIsAcceptedIncludingFloat32IdentityAndNullPosition() {
        val input = fixture("review-v1.json")
        val root = JSONObject(input.toString(Charsets.UTF_8))
        val cameras = root.getJSONArray("cameras")
        for (i in 0 until cameras.length()) ReviewJson.readCamera(cameras.getJSONObject(i))
        val observations = root.getJSONArray("observations")
        val decoded = (0 until observations.length()).map { ReviewJson.readObservation(observations.getJSONObject(it)) }
        assertTrue(decoded.any { it.position == null })
        val angular = (0 until cameras.length()).map { ReviewJson.readCamera(cameras.getJSONObject(it)) }
            .first { it.bearing == 20.005f }
        assertTrue(angular.key.contains("|2000|"))
        val exported = ReviewJson.encodeReview(decoded, (0 until cameras.length()).map { ReviewJson.readCamera(cameras.getJSONObject(it)) },
            ReviewJson.decodeCorrections(input), 10_000)
        assertEquals(root.getJSONArray("observations").length(), JSONObject(exported.toString(Charsets.UTF_8)).getJSONArray("observations").length())
        assertEquals(2, ReviewJson.decodeCorrections(fixture("corrections-v1.json")).size)
    }

    @Test fun excessiveNestingAndTrailingInputAreRejectedBeforeRecursiveParsing() {
        assertThrows(IllegalArgumentException::class.java) { ReviewJson.decodeCorrections(("[".repeat(1000) + "]".repeat(1000)).toByteArray()) }
        assertThrows(IllegalArgumentException::class.java) { ReviewJson.decodeCorrections(fixture("corrections-v1.json") + " garbage".toByteArray()) }
        assertThrows(IllegalArgumentException::class.java) { ReviewJson.decodeCorrections(byteArrayOf(0xC3.toByte(), 0x28)) }
        val missingHeader = JSONObject(fixture("corrections-v1.json").toString(Charsets.UTF_8)).also { it.remove("exportedAtMs") }
        assertThrows(IllegalArgumentException::class.java) { ReviewJson.decodeCorrections(missingHeader.toString().toByteArray()) }
        val lenientBypass = "{schema:'impulse.radar.corrections',version:1,exportedAtMs:0,pad:'\"',deep:" +
            "[".repeat(1000) + "]".repeat(1000) + ",pad2:'\"',corrections:[]}"
        assertThrows(IllegalArgumentException::class.java) { ReviewJson.decodeCorrections(lenientBypass.toByteArray()) }
    }

    @Test fun speedExchangeUsesV2AndRejectsDowngradedEnvelope() {
        val original = ReviewJson.decodeCorrections(fixture("corrections-v1.json")).first()
        val value = original.copy(operation = "speed", lat = null, lon = null, newLimitKmh = 40)
        val encoded = ReviewJson.encodeCorrections(listOf(value), 1000)
        val root = JSONObject(encoded.toString(Charsets.UTF_8))
        assertEquals(2, root.getInt("version"))
        assertEquals(listOf(value), ReviewJson.decodeCorrections(encoded))
        root.put("version", 1)
        try { ReviewJson.decodeCorrections(root.toString().toByteArray()); fail("v1 cannot carry speed") }
        catch (_: IllegalArgumentException) { }
        for (speed in listOf(0, 301)) {
            try { ReviewJson.encodeCorrections(listOf(value.copy(newLimitKmh = speed)), 1000); fail("invalid speed") }
            catch (_: IllegalArgumentException) { }
        }
    }
}
