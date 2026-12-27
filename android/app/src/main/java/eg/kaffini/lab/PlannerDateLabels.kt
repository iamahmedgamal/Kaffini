package eg.kaffini.lab

import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** Render the literal ISO plan day in AR/EN on API 23+; never alter solver dates. */
internal object PlannerDateLabels {
    fun format(ar:Boolean,iso:String):String {
        if(!iso.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")))return iso
        val utc=TimeZone.getTimeZone("UTC")
        val input=SimpleDateFormat("yyyy-MM-dd",Locale.US).apply{isLenient=false;timeZone=utc}
        val value=runCatching{input.parse(iso)}.getOrNull()?:return iso
        val output=SimpleDateFormat("EEEE d MMMM yyyy",if(ar)Locale("ar","EG")else Locale.US).apply{timeZone=utc}
        return output.format(value).map{c->val n=Character.digit(c,10);if(n>=0)('0'.code+n).toChar()else c}.joinToString("")
    }
}
