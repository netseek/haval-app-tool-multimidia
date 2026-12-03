package br.com.redesurftank.havalshisuku.radar.review

import br.com.redesurftank.havalshisuku.radar.RadarCamera
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class ReviewOverlayTest {
    private val osm = RadarCamera(-15.8, -47.9, 60, 90f, RadarCamera.Source.OSM)
    private val antt = osm.copy(lat = -15.8001, source = RadarCamera.Source.ANTT)
    private fun correction(operation: String, cameras: List<RadarCamera>, id: String = UUID.randomUUID().toString()) =
        ReviewCorrection(id, 1, 1000, operation, cameras.map { ReviewCamera.from(it) },
            if (operation == "relocate") -15.81 else null, if (operation == "relocate") -47.91 else null)

    @Test fun disablingAnEquipmentAffectsOnlyExplicitConfirmedOrigins() {
        val otherLane = osm.copy(lon = -47.90001, bearing = 270f)
        val value = correction("disable", listOf(osm, antt))
        val result = ReviewOverlay.apply(listOf(osm, antt, otherLane), listOf(value))
        assertEquals(listOf(otherLane), result.cameras)
        assertTrue(result.pendingIds.isEmpty())
    }
    @Test fun relocationReplacesCoordinatesAndRetainsRawProvenanceSeparately() {
        val value = correction("relocate", listOf(osm, antt))
        val result = ReviewOverlay.apply(listOf(osm, antt), listOf(value))
        assertEquals(2, result.cameras.size)
        assertTrue(result.cameras.all { it.lat == value.lat && it.lon == value.lon && it.origins.isEmpty() })
        val originals = result.originalsByEffectiveKey.values.flatten()
        assertEquals(setOf(ReviewCamera.keyOf(osm), ReviewCamera.keyOf(antt)), originals.map { it.key }.toSet())
        assertEquals(-15.8, originals.first { it.source == "o" }.lat, 0.0)
    }
    @Test fun revocationRestoresUnmodifiedRecords() {
        val value = correction("disable", listOf(osm)).copy(operation = "revoke", revision = 2)
        val result = ReviewOverlay.apply(listOf(osm), listOf(value))
        assertEquals(listOf(osm), result.cameras)
        assertTrue(result.pendingIds.isEmpty())
    }
    @Test fun oneMissingOrDisabledSourceMakesTheWholeEquipmentCorrectionPending() {
        val value = correction("disable", listOf(osm, antt))
        val result = ReviewOverlay.apply(listOf(osm), listOf(value))
        assertEquals(listOf(osm), result.cameras)
        assertEquals(setOf(value.id), result.pendingIds)
    }
    @Test fun changedRecordIsPendingWithoutSearchingForANearbyReplacement() {
        val value = correction("disable", listOf(osm))
        val moved = osm.copy(lat = osm.lat + 0.000001)
        val result = ReviewOverlay.apply(listOf(moved), listOf(value))
        assertEquals(listOf(moved), result.cameras)
        assertEquals(setOf(value.id), result.pendingIds)
    }
    @Test fun duplicateRawIdentityIsAmbiguousEvenWhenRecordsAreIdentical() {
        val value = correction("disable", listOf(osm))
        val result = ReviewOverlay.apply(listOf(osm, osm), listOf(value))
        assertEquals(2, result.cameras.size)
        assertEquals(setOf(value.id), result.pendingIds)
    }
    @Test fun overlappingActiveCorrectionsRemainPendingInsteadOfChoosingByOrder() {
        val disable = correction("disable", listOf(osm))
        val relocate = correction("relocate", listOf(osm))
        for (values in listOf(listOf(disable, relocate), listOf(relocate, disable))) {
            val result = ReviewOverlay.apply(listOf(osm), values)
            assertEquals(listOf(osm), result.cameras)
            assertEquals(setOf(disable.id, relocate.id), result.pendingIds)
        }
    }
    @Test fun optionalImportsUseTheirOwnIdentityAndArePendingWhenDisabled() {
        val maparadar = optionalImport(RadarCamera.Source.MAPARADAR)
        val other = optionalImport(RadarCamera.Source.OTHER).copy(sourceName = "Base de teste")
        val targets = listOf(maparadar, other)
        val value = correction("disable", targets)
        val present = ReviewOverlay.apply(listOf(osm) + targets, listOf(value))
        assertEquals(listOf(osm), present.cameras)
        assertTrue(present.pendingIds.isEmpty())
        val disabled = ReviewOverlay.apply(listOf(osm, maparadar), listOf(value))
        assertEquals(listOf(osm, maparadar), disabled.cameras)
        assertEquals(setOf(value.id), disabled.pendingIds)
    }

    @Test fun labelAndDirectionOptInDoNotChangeIdentity() {
        val origin = optionalImport(RadarCamera.Source.OTHER).copy(sourceName = "Base de teste")
        val changed = origin.copy(sourceName = "Nome atualizado", useDirection = !origin.useDirection)
        val result = ReviewOverlay.apply(listOf(changed), listOf(correction("disable", listOf(origin))))
        assertTrue(result.cameras.isEmpty())
        assertTrue(result.pendingIds.isEmpty())
        assertEquals("Base de teste", ReviewCamera.from(origin).sourceName)
        assertEquals(origin.useDirection, ReviewCamera.from(origin).useDirection)
    }

    private fun optionalImport(source: RadarCamera.Source) =
        antt.copy(source = source, directionBasis = RadarCamera.DirectionBasis.TRAFFIC, useDirection = false)

    @Test fun originalDirectionConventionAndSpeedArePartOfTheIdentity() {
        val value = correction("disable", listOf(osm))
        for (changed in listOf(osm.copy(limitKmh = 80), osm.copy(directionBasis = RadarCamera.DirectionBasis.TRAFFIC))) {
            val result = ReviewOverlay.apply(listOf(changed), listOf(value))
            assertEquals(listOf(changed), result.cameras)
            assertEquals(setOf(value.id), result.pendingIds)
        }
    }
    @Test fun convergingEffectiveKeysKeepEveryConfirmedOriginalForFutureCapture() {
        val second = osm.copy(lat = -15.82)
        val firstValue = correction("relocate", listOf(osm))
        val secondValue = correction("relocate", listOf(second))
        val result = ReviewOverlay.apply(listOf(osm, second), listOf(firstValue, secondValue))
        val effective = result.cameras.first()
        assertEquals(setOf(ReviewCamera.keyOf(osm), ReviewCamera.keyOf(second)),
            result.originalsByEffectiveKey.getValue(ReviewCamera.keyOf(effective)).map { it.key }.toSet())
    }
    @Test fun unknownOperationOrInvalidRelocationNeverRemovesAnAlert() {
        for (value in listOf(correction("unexpected", listOf(osm)),
            correction("relocate", listOf(osm)).copy(lat = Double.NaN))) {
            val result = ReviewOverlay.apply(listOf(osm), listOf(value))
            assertEquals(listOf(osm), result.cameras)
            assertEquals(setOf(value.id), result.pendingIds)
        }
    }
    @Test fun noActiveCorrectionsReuseTheRawListWithoutBuildingAliases() {
        val raw = listOf(osm, antt)
        val result = ReviewOverlay.apply(raw, listOf(correction("disable", listOf(osm)).copy(operation = "revoke")))
        assertSame(raw, result.cameras)
        assertTrue(result.originalsByEffectiveKey.isEmpty())
    }
    @Test fun anUnchangedCameraAtTheRelocationDestinationKeepsItsOwnIdentity() {
        val destination = osm.copy(lat = -15.81, lon = -47.91)
        val result = ReviewOverlay.apply(listOf(osm, destination), listOf(correction("relocate", listOf(osm))))
        assertEquals(setOf(ReviewCamera.keyOf(osm), ReviewCamera.keyOf(destination)),
            result.originalsByEffectiveKey.getValue(ReviewCamera.keyOf(destination)).map { it.key }.toSet())
    }

    @Test fun speedCorrectionPreservesOriginalIdentityAndDoesNotAffectNeighbor() {
        val neighbor = osm.copy(bearing = 270f)
        val value = correction("speed", listOf(osm, antt)).copy(newLimitKmh = 40)
        val result = ReviewOverlay.apply(listOf(osm, antt, neighbor), listOf(value))
        assertTrue(result.pendingIds.isEmpty())
        assertEquals(listOf(40, 40, 60), result.cameras.map { it.limitKmh })
        assertEquals(osm.lat, result.cameras.first().lat, 0.0)
        assertEquals(listOf(ReviewCamera.from(osm)), result.originalsByEffectiveKey[ReviewCamera.keyOf(result.cameras.first())])
        assertEquals(listOf(osm, antt, neighbor), ReviewOverlay.apply(listOf(osm, antt, neighbor), listOf(value.copy(operation = "revoke", newLimitKmh = null))).cameras)
    }
    @Test fun relocationAndSpeedAreAppliedTogetherAndInvalidSpeedRemainsPending() {
        val value = correction("relocate", listOf(osm)).copy(newLimitKmh = 80)
        val result = ReviewOverlay.apply(listOf(osm), listOf(value))
        assertEquals(-15.81, result.cameras.single().lat, 0.0)
        assertEquals(80, result.cameras.single().limitKmh)
        val invalid = value.copy(newLimitKmh = 0)
        assertEquals(setOf(value.id), ReviewOverlay.apply(listOf(osm), listOf(invalid)).pendingIds)
        assertEquals(listOf(osm), ReviewOverlay.apply(listOf(osm), listOf(invalid)).cameras)
        val changedBase = osm.copy(limitKmh = 50)
        assertEquals(setOf(value.id), ReviewOverlay.apply(listOf(changedBase), listOf(value)).pendingIds)
    }
}
