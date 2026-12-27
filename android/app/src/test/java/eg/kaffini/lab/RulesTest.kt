package eg.kaffini.lab
import org.junit.Assert.*
import org.junit.Test
class RulesTest {
 @Test fun amountFormatting(){assertEquals("158",Rules.money(15800));assertEquals("0.01",Rules.money(1));assertEquals("158.05",Rules.money(15805));assertEquals("—",Rules.money(null))}
 @Test fun noFakeUnknown(){assertNull(Rules.remaining(18000,null));assertNull(Rules.gap(18000,null));assertNull(Rules.progress(18000,null))}
 @Test fun exactBudget(){assertEquals(2200L,Rules.remaining(18000,15800));assertEquals(0L,Rules.gap(18000,15800));assertEquals(15700L,Rules.gap(100,15800));assertEquals(0L,Rules.remaining(100,15800));assertEquals(1f,Rules.progress(100,15800)!!,0.00001f);assertEquals(.8777778f,Rules.progress(18000,15800)!!,.00001f)}
 @Test fun invalidMoney(){assertThrows(IllegalArgumentException::class.java){Rules.money(-1)};assertNull(Rules.progress(0,15800))}
}
