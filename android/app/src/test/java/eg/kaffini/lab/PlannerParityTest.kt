package eg.kaffini.lab
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
class PlannerParityTest {
 @Test fun exactCurrentJsResultParity(){
  val cases=JsonParser.parseString(File(requireNotNull(System.getProperty("kaffini.parity"))).readText()).asJsonArray
  assertEquals(65,cases.size())
  for(c in cases){val o=c.asJsonObject;assertEquals(o["id"].asString,o["result"],JsonParser.parseString(OfflinePlanner.calculate(o["input"].toString())))}
 }
}
