package eg.kaffini.lab

import org.junit.Assert.*
import org.junit.Test

class NativePriceEvidenceTest {
    @Test fun fictionalPositiveBasketNeverVerified(){
        val evidence=NativePriceEvidence.evaluate(3400,1,"2026-12-26")
        assertEquals(NativePriceMode.FICTIONAL,evidence.mode)
        assertEquals("2026-12-26",evidence.fixtureDate)
    }
    @Test fun onlyDefiniteEmptyBasketCountsAsPantryZero(){
        assertEquals(NativePriceMode.PANTRY_ONLY,NativePriceEvidence.evaluate(0,0,"2026-12-26").mode)
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(0,1,"2026-12-26").mode)
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(0,null,"2026-12-26").mode)
    }
    @Test fun missingOrInconsistentAmountsRemainUnavailable(){
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(null,null,null).mode)
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(null,0,"").mode)
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(500,0,"2026-12-26").mode)
        assertEquals(NativePriceMode.MISSING,NativePriceEvidence.evaluate(-1,1,"2026-12-26").mode)
    }
    @Test fun fixtureDatePresentOnlyAsIsoShape(){
        assertNull(NativePriceEvidence.evaluate(100,1,"today").fixtureDate)
        assertNull(NativePriceEvidence.evaluate(100,1,"2026-2-1").fixtureDate)
        assertEquals("2026-12-28",NativePriceEvidence.evaluate(100,1,"2026-12-28").fixtureDate)
    }
}
