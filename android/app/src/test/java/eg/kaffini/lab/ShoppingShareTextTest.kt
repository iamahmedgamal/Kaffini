package eg.kaffini.lab

import org.junit.Assert.*
import org.junit.Test

class ShoppingShareTextTest {
    private val rice=ShoppingShareLine("Rice","g",300,1,500,200,true)
    private val milk=ShoppingShareLine("Milk","ml",500,2,250,0,false)
    private val groups=listOf(ShoppingShareGroup("Fictional store A",listOf(rice)),ShoppingShareGroup("Fictional store B",listOf(milk)))
    @Test fun fullListRetainsQuantitiesAndTickStatus(){
        val result=ShoppingShareText.build(false,"2026-12-28",groups,false)!!
        assertTrue(result.contains("Fictional planning example"));assertTrue(result.contains("[x] Rice"));assertTrue(result.contains("Need 300 g · Buy 1 × 500 g · Left 200 g"));assertTrue(result.contains("[ ] Milk"));assertFalse(result.contains("EGP"));assertFalse(result.contains("price"))
    }
    @Test fun remainingOmitsCompletedGroups(){
        val result=ShoppingShareText.build(false,"2026-12-28",groups,true)!!
        assertFalse(result.contains("store A"));assertFalse(result.contains("Rice"));assertTrue(result.contains("Remaining items"));assertTrue(result.contains("Need 500 ml · Buy 2 × 250 ml · Left 0 ml"))
    }
    @Test fun emptyOrFullyCompletedReturnsNull(){
        assertNull(ShoppingShareText.build(false,"2026-12-28",emptyList(),false))
        assertNull(ShoppingShareText.build(false,"2026-12-28",listOf(groups.first()),true))
    }
    @Test fun arabicLabelsEnglishDigitsAndSingleLineInputs(){
        val result=ShoppingShareText.build(true,"2026-12-28",listOf(ShoppingShareGroup("متجر افتراضي أ",listOf(rice.copy(name="رز\nسائب",unit="جم")))),false)!!
        assertTrue(result.contains("مثال تخطيطي تجريبي"));assertTrue(result.contains("رز سائب"));assertTrue(result.contains("300 جم"));assertFalse(result.contains("٣٠٠"))
    }
}
