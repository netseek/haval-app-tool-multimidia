package br.com.redesurftank.havalshisuku.radar

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.StringReader

class MapaRadarCsvTest {
    private val header = "X,Y,TYPE,SPEED,DirType,Direction\n"
    private fun parse(rows: String) = MapaRadarCsv.parse(ByteArrayInputStream((header + rows).toByteArray()))
    private fun rejected(text: String) {
        try { MapaRadarCsv.parse(ByteArrayInputStream(text.toByteArray())); fail("must reject") }
        catch (_: MapaRadarCsv.InvalidFile) { }
    }
    @Test fun coordinatesTypesLimitsAndBothDirectionsArePreserved() {
        val p = parse("-46.5,-23.5,1,60,1,54\n-46.6,-23.6,2,0,2,360\n-46.7,-23.7,3,40,0,0")
        assertEquals(2, p.cameras.size); assertEquals(1,p.fixedRows); assertEquals(1,p.redLightRows);assertEquals(1,p.ignoredRows)
        val c=p.cameras[0];assertEquals(-23.5,c.lat,0.0);assertEquals(-46.5,c.lon,0.0);assertEquals(60,c.limitKmh)
        assertEquals(54f,c.bearing!!,0f);assertFalse(c.bidirectional);assertEquals(1,c.kind)
        assertEquals(RadarCamera.DirectionBasis.TRAFFIC,c.directionBasis)
        assertEquals(54f,c.enforcedBearing!!,0f)
        assertNull(p.cameras[1].limitKmh);assertEquals(0f,p.cameras[1].bearing!!,0f);assertTrue(p.cameras[1].bidirectional)
    }
    @Test fun bomCrLfQuotesBlankLimitAndUnrestrictedDirectionWork() {
        val bytes=("\uFEFFx,y,type,speed,dirtype,direction\r\n\"-46.5\", \"-23.5\",1,,0,\r\n").toByteArray()
        val c=MapaRadarCsv.parse(ByteArrayInputStream(bytes)).cameras.single()
        assertNull(c.limitKmh);assertNull(c.bearing);assertFalse(c.bidirectional)
        assertEquals(RadarCamera.DirectionBasis.TRAFFIC,c.directionBasis)
    }
    @Test fun exactAlertDuplicatesAreRemovedButDifferentCategoriesAndDirectionsRemain() {
        val p=parse("-46,-23,1,60,1,0\n-46,-23,1,60,1,0\n-46,-23,2,60,1,0\n-46,-23,1,60,1,180")
        assertEquals(3,p.cameras.size);assertEquals(1,p.duplicateRows)
    }
    @Test fun anyInvalidSupportedRowRejectsWholeImport() {
        for(row in listOf("NaN,-23,1,60,1,0","-46,Infinity,1,60,1,0","181,-23,1,60,1,0",
            "-46,-91,1,60,1,0","-46,-23,1,-1,1,0","-46,-23,1,151,1,0","-46,-23,1,60,3,0",
            "-46,-23,1,60,1,","-46,-23,1,60,2,NaN","-46,-23,1,60,1,361","-46,-23,1,60,1,0,extra")) {
            rejected(header+"-46,-23,1,60,1,0\n"+row)
        }
    }
    @Test fun wrongEmptyUnsupportedAndOversizedFilesAreRejected() {
        rejected("");rejected("lat,lon\n-23,-46");rejected(header);rejected(header+"-46,-23,3,50,1,0")
        rejected(header+"1".repeat(1025))
        val many=header+"\n".repeat(MapaRadarCsv.MAX_ROWS+1)
        try { MapaRadarCsv.parse(StringReader(many));fail("row cap") } catch (_:MapaRadarCsv.InvalidFile) { }
    }
    @Test fun cancellationPropagatesWithoutReturningPartialResult() {
        try { MapaRadarCsv.parse(ByteArrayInputStream((header+"-46,-23,1,60,1,0").toByteArray())) { throw java.util.concurrent.CancellationException() };fail() }
        catch (_:java.util.concurrent.CancellationException) { }
    }
    @Test fun byteLimitAndMalformedUtf8AreRejected() {
        // Unsupported rows still consume the byte budget, before the row/line limits.
        val row="0".repeat(100)+",0,3,0,0,0\n"
        val text=header+row.repeat(MapaRadarCsv.MAX_BYTES/row.length+1)
        try { MapaRadarCsv.parse(ByteArrayInputStream(text.toByteArray()));fail("byte cap") }
        catch (error:MapaRadarCsv.InvalidFile) { assertTrue(error.message!!.contains("8 MiB")) }
        val broken=header.toByteArray()+byteArrayOf(0xc3.toByte(),0x28)
        try { MapaRadarCsv.parse(ByteArrayInputStream(broken));fail("invalid encoding") }
        catch (_:java.nio.charset.MalformedInputException) { }
    }
    @Test fun cacheRoundTripAndStrictManualFlagsDoNotChangeLegacyFourColumns() {
        val m=parse("-46,-23,2,60,2,30").cameras.single()
        val data=RadarFile.Contents(RadarCamera.Source.MAPARADAR,"2026-11-08T00:00:00Z",listOf(m))
        assertEquals(data,RadarFile.decode(ByteArrayInputStream(RadarFile.encode(data))))
        val h="# impulse-radar v1 source=m updated=now\n"
        for(row in listOf("NaN,-46,60,30,1,1","-23,-46,60,NaN,1,1","-23,-46,60,30,9,1","-23,-46,60,,1,2","-23,-46,60,30,0,9","-23,-46,60,30"))assertNull(RadarFile.decodeText(h+row))
        assertNull(RadarFile.decodeText(h+"-23,-46,60,30,0,1,NOT_A_BASIS"))
        assertNull(RadarFile.decodeText(h+"-23,-46,60,30,0,1,OSM_ORIENTATION"))
        val old=RadarCamera(-23.0,-46.0,60,30f,RadarCamera.Source.OSM)
        val raw=java.util.zip.GZIPInputStream(ByteArrayInputStream(RadarFile.encode(RadarFile.Contents(RadarCamera.Source.OSM,"now",listOf(old))))).bufferedReader().readText()
        assertEquals("# impulse-radar v1 source=o updated=now\n-23.000000,-46.000000,60,30\n",raw)
    }
    @Test fun manualCachePreservesPrecisionAndMergeAcrossReload() {
        val m=parse("-46.123456789,-23.123456789,1,60,1,30.4").cameras.single()
        val data=RadarFile.Contents(RadarCamera.Source.MAPARADAR,"now",listOf(m))
        val decoded=RadarFile.decode(ByteArrayInputStream(RadarFile.encode(data)))!!
        assertEquals(data,decoded)
        val base=listOf(m.copy(source=RadarCamera.Source.OSM,bearing=0f,kind=null))
        assertEquals(MapaRadarMerge.merge(base,listOf(m)),MapaRadarMerge.merge(base,decoded.cameras))
    }
}
