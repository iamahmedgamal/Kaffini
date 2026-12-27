package eg.kaffini.lab
import com.google.gson.JsonParser
import java.io.File
fun main(args:Array<String>){
 val cases=JsonParser.parseString(File(args.single()).readText()).asJsonArray
 var pass=0
 for(c in cases){val o=c.asJsonObject;val got=JsonParser.parseString(OfflinePlanner.calculate(o["input"].toString()));val expected=o["result"]
  if(got!=expected){System.err.println("FAIL "+o["id"]);val g=got.asJsonObject;val e=expected.asJsonObject;for(k in e.keySet())if(g[k]!=e[k])System.err.println("  "+k+" expected="+e[k].toString().take(700)+" got="+g[k].toString().take(700));error("parity")};pass++}
 println("PASS "+pass+"/"+cases.size()+" full-result exact JavaScript/Kotlin synthetic parity cases")
}
