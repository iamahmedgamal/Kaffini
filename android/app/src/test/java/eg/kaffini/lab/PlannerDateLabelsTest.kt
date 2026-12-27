package eg.kaffini.lab
import org.junit.Assert.*
import org.junit.Test

class PlannerDateLabelsTest {
 @Test fun completeWeekAndYearBoundary(){
  assertEquals("Monday 28 December 2026",PlannerDateLabels.format(false,"2026-12-28"))
  assertEquals("Friday 1 January 2027",PlannerDateLabels.format(false,"2027-01-01"))
  val ar=PlannerDateLabels.format(true,"2027-01-01")
  assertTrue(ar.contains("الجمعة"));assertTrue(ar.contains("يناير"));assertTrue(ar.contains("2027"))
  assertEquals("2026-02-30",PlannerDateLabels.format(true,"2026-02-30"))
 }
}
