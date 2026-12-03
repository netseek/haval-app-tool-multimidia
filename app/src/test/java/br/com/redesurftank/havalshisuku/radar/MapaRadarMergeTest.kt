package br.com.redesurftank.havalshisuku.radar

import org.junit.Assert.*
import org.junit.Test

class MapaRadarMergeTest {
    private fun camera(m:Double,source:RadarCamera.Source=RadarCamera.Source.OSM,bearing:Float?=0f,both:Boolean=false,limit:Int?=60,kind:Int?=null)=
        RadarCamera(-23+m/111_320.0,-46.0,limit,bearing,source,both,kind,
            directionBasis=RadarCamera.DirectionBasis.TRAFFIC)
    private fun manual(m:Double,bearing:Float?=0f,both:Boolean=false,limit:Int?=80,kind:Int=1)=camera(m,RadarCamera.Source.MAPARADAR,bearing,both,limit,kind)
    @Test fun establishedPositionAndLimitArePreservedAndBothObservationsRetained() {
        val b=camera(0.0);val m=manual(10.0);val r=MapaRadarMerge.merge(listOf(b),listOf(m))
        val merged=r.cameras.single()
        assertEquals(b.lat,merged.lat,0.0);assertEquals(b.lon,merged.lon,0.0)
        assertEquals(60,merged.limitKmh);assertEquals(RadarCamera.Source.MAPARADAR,merged.source)
        assertEquals((b.observations+m.observations).toSet(),merged.observations.toSet())
        assertEquals(1,r.matched);assertEquals(1,r.limitConflicts)
        assertEquals(60,b.limitKmh);assertEquals(80,m.limitKmh)
    }
    @Test fun unrestrictedImportDoesNotEraseKnownDirectionAndMissingLimitsAreFilled() {
        val r=MapaRadarMerge.merge(listOf(camera(0.0)),listOf(manual(0.0,bearing=null,limit=null)))
        assertEquals(60,r.cameras.single().limitKmh);assertEquals(0f,r.cameras.single().enforcedBearing!!,0f)
        assertEquals(0,r.limitConflicts)
        val filled=MapaRadarMerge.merge(listOf(camera(0.0,limit=null)),listOf(manual(0.0)))
        assertEquals(80,filled.cameras.single().limitKmh);assertEquals(0,filled.limitConflicts)
    }
    @Test fun oppositeSingleDirectionsAndOutsideRadiusRemainSeparate() {
        assertEquals(2,MapaRadarMerge.merge(listOf(camera(0.0)),listOf(manual(0.0,180f))).cameras.size)
        assertEquals(2,MapaRadarMerge.merge(listOf(camera(0.0)),listOf(manual(31.0))).cameras.size)
        assertEquals(2,MapaRadarMerge.merge(listOf(camera(0.0)),listOf(manual(0.0,31f))).cameras.size)
    }
    @Test fun nearestOneToOneDoesNotCreateTransitiveClusters() {
        val base=listOf(camera(0.0),camera(25.0));val imported=listOf(manual(10.0),manual(15.0),manual(70.0))
        val r=MapaRadarMerge.merge(base,imported)
        assertEquals(2,r.matched);assertEquals(3,r.cameras.size)
        assertEquals(setOf(base[0].lat,base[1].lat,imported[2].lat),r.cameras.map { it.lat }.toSet())
        assertEquals(listOf(1,2,2),r.cameras.map { it.observations.size }.sorted())
        assertEquals(2,MapaRadarMerge.merge(listOf(camera(0.0)),listOf(manual(10.0),manual(20.0))).cameras.size)
    }
    @Test fun compatibleBidirectionalCoverageIsNotLost() {
        val r=MapaRadarMerge.merge(listOf(camera(0.0,bearing=180f,both=true)),listOf(manual(0.0)))
        assertEquals(1,r.matched);assertTrue(r.cameras.single().bidirectional)
        assertEquals(2,MapaRadarMerge.merge(listOf(camera(0.0,bearing=90f,both=true)),listOf(manual(0.0))).cameras.size)
    }
    @Test fun distinctKnownCategoriesDoNotCollapseAndEmptyImportPreservesBase() {
        val b=listOf(camera(0.0,kind=1));assertEquals(2,MapaRadarMerge.merge(b,listOf(manual(0.0,kind=2))).cameras.size)
        assertSame(b,MapaRadarMerge.merge(b,emptyList()).cameras)
    }
    @Test fun csvOrderCannotLetFartherRecordStealTheClosestMatch() {
        val b=listOf(camera(0.0),camera(57.0));val m=listOf(manual(29.0),manual(58.0))
        val forward=MapaRadarMerge.merge(b,m);val reversed=MapaRadarMerge.merge(b,m.reversed())
        assertEquals(2,forward.matched);assertEquals(forward,reversed)
    }
}
