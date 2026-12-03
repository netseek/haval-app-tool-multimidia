package br.com.redesurftank.havalshisuku.radar

import java.util.zip.GZIPInputStream
import org.junit.Assert.*
import org.junit.Test

class OtherRadarMetadataTest {
    @Test fun legacySourceSDecodesRawOtherWithoutAssumingDirectionOrHeaderMetadata() {
        val cached = RadarFile.decodeText("# impulse-radar v1 source=s updated=legacy\n-20,-46,60,180,1,2\n")!!
        assertEquals(RadarCamera.Source.OTHER, cached.source)
        assertNull(cached.otherMetadata) // Legacy provenance is applied by Repository, not the decoder.
        val camera = cached.cameras.single()
        assertNull(camera.sourceName); assertFalse(camera.useDirection)
        assertEquals(180f, camera.bearing!!, 0f); assertTrue(camera.bidirectional)
        assertNull(camera.enforcedBearing); assertFalse(camera.effectiveBidirectional)
        assertEquals(RadarCamera.Source.OTHER, RadarCamera.Source.fromCode("s"))
    }

    @Test fun nameAndConfirmationRoundTripInOneCacheWithoutExtendingTheLegacyOtherRows() {
        val metadata = OtherRadarMetadata.create("Base São Paulo – teste", true)
        val camera = RadarCamera(-23.123456789, -46.123456789, 60, 30.4f, RadarCamera.Source.OTHER,
            true, 2, RadarCamera.DirectionBasis.LEGACY)
        val contents = RadarFile.Contents(RadarCamera.Source.OTHER, "synthetic", listOf(camera), metadata)
        val bytes = RadarFile.encode(contents)
        val text = GZIPInputStream(bytes.inputStream()).bufferedReader().use { it.readText() }
        assertTrue(text.startsWith("# impulse-radar v1 source=s "))
        assertTrue(text.lineSequence().first().contains("name64="))
        assertFalse(text.lineSequence().first().contains(metadata.name))
        assertEquals(6, text.lineSequence().drop(1).first().split(',').size)
        val decoded = RadarFile.decode(bytes.inputStream())!!
        assertEquals(contents, decoded)
        assertEquals(metadata, decoded.otherMetadata)
        val restored = decoded.cameras.single()
        assertEquals(camera.lat, restored.lat, 0.0); assertEquals(camera.lon, restored.lon, 0.0)
        assertEquals(camera.bearing, restored.bearing); assertEquals(camera.bidirectional, restored.bidirectional)
        assertEquals(camera.kind, restored.kind); assertNull(restored.sourceName)
        assertFalse(restored.useDirection); assertNull(restored.enforcedBearing)
    }

    @Test fun namesAllowSpacesAndAccentsButRejectEmptyOversizedOrControlCharacterValues() {
        assertTrue(OtherRadarMetadata.isValidName("Base São Paulo"))
        val chosen = OtherRadarMetadata.create("Base São Paulo")
        assertEquals("Base São Paulo", chosen.name); assertFalse(chosen.useDirection)
        assertEquals(60, OtherRadarMetadata.MAX_NAME_LENGTH)
        assertTrue(OtherRadarMetadata.isValidName("a".repeat(60)))
        for (name in listOf("", " ", "a".repeat(61), "a\nb", "a\rb", "a\tb", "a\u0000b", "a\u2028b", "a\u2029b")) {
            assertFalse(name, OtherRadarMetadata.isValidName(name))
            try { OtherRadarMetadata.create(name); fail("Invalid metadata accepted") }
            catch (_: IllegalArgumentException) { }
        }
    }
}
