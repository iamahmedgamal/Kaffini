package eg.kaffini.lab
import com.google.gson.JsonParser
import org.junit.Assert.*
import org.junit.Test
import java.io.File
class PlannerInputRulesTest {
 private val base get()=JsonParser.parseString(File(requireNotNull(System.getProperty("kaffini.parity"))).readText()).asJsonArray[0].asJsonObject["input"].toString()
 private fun input(budget:String,slots:Set<String>,prices:Boolean=true,people:Int=2)=PlannerInputRules.build(base,budget,people,slots,setOf("stove","fridge"),emptySet(),emptySet(),"[]",true,prices)
 @Test fun editableBudgetAndPeople(){
  val slots=setOf("2026-12-26:breakfast","2027-01-01:lunch")
  val first=JsonParser.parseString(OfflinePlanner.calculate(input("١٫٥٠",slots,people=3))).asJsonObject
  assertEquals(150L,first["budgetPiasters"].asLong);assertEquals(3L,first["people"].asLong);assertEquals(2,first.getAsJsonArray("requestedSlots").size());assertEquals("over_budget",first["status"].asString)
  val second=JsonParser.parseString(OfflinePlanner.calculate(input("100000",slots,people=3))).asJsonObject
  assertEquals("within_budget",second["status"].asString);assertEquals(first["minimumFeasiblePiasters"],second["minimumFeasiblePiasters"])
 }
 @Test fun noFakePriceOrDroppedSlots(){
  val six=PlannerInputRules.days.flatMap{d->PlannerInputRules.meals.map{"$d:$it"}}.toSet()
  val unknown=JsonParser.parseString(OfflinePlanner.calculate(input("180",six,false))).asJsonObject
  assertEquals(21,unknown.getAsJsonArray("requestedSlots").size());assertEquals("not_computable",unknown["classification"].asString);assertTrue(unknown["minimumFeasiblePiasters"].isJsonNull)
  assertThrows(IllegalArgumentException::class.java){input("180",six+"2027-01-02:breakfast")}
 }
 @Test fun completeWeeklyCandidate(){
  val slots=PlannerInputRules.days.flatMap{d->PlannerInputRules.meals.map{"$d:$it"}}.toSet()
  val r=JsonParser.parseString(OfflinePlanner.calculate(input("2000",slots))).asJsonObject
  assertEquals(21,r.getAsJsonArray("requestedSlots").size());assertEquals(21,r.getAsJsonObject("best").getAsJsonArray("plan").size())
  assertEquals("feasible",r["classification"].asString);assertTrue(r["minimumFeasiblePiasters"].isJsonNull);assertTrue(r["budgetGapPiasters"].isJsonNull)
 }
 @Test fun invalidInputsFailClosed(){
  for(s in listOf("","NaN","-1","1.555","1e3","1000000.01"))assertNull(PlannerInputRules.budget(s))
  assertThrows(IllegalArgumentException::class.java){input("100",setOf("2027-01-02:lunch"))}
  assertThrows(IllegalArgumentException::class.java){input("100",emptySet())}
 }
}
