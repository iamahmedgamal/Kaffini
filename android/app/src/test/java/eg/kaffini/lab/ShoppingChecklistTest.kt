package eg.kaffini.lab
import org.junit.Assert.*
import org.junit.Test

class ShoppingChecklistTest {
    private val a=ShoppingChecklist.key("store_a","rice")
    private val b=ShoppingChecklist.key("store_b","rice")
    @Test fun sameIngredientDifferentStores(){assertNotEquals(a,b);assertNotEquals(ShoppingChecklist.key("ab","c"),ShoppingChecklist.key("a","bc"))}
    @Test fun staleMarksDoNotLeak(){val c=ShoppingChecklist(setOf(a,b),setOf(a,"stale"),false);assertEquals(1,c.checkedCount);assertEquals(2,c.total);assertEquals(setOf(a),c.withChecked("stale",true));assertEquals(.5f,c.progress,0f)}
    @Test fun toggleAndFilter(){val c=ShoppingChecklist(setOf(a,b),setOf(a),true);assertFalse(c.visible(a));assertTrue(c.visible(b));assertEquals(setOf(a,b),c.withChecked(b,true));assertTrue(ShoppingChecklist(setOf(a,b),setOf(a,b),false).allChecked);assertEquals(emptySet<String>(),c.withChecked(a,false))}
    @Test fun emptyIsNotCompleted(){val c=ShoppingChecklist(emptySet(),setOf(a),true);assertFalse(c.allChecked);assertEquals(0f,c.progress,0f);assertFalse(c.visible(a))}
}
