package eg.kaffini.lab

import java.text.Normalizer
import java.util.Locale

/** Browse-only filtering of existing catalog fields; not a planner or allergy decision. */
internal object NativeRecipeBrowse {
    val mealTypes=listOf("breakfast","lunch","dinner")
    val timeLimits=listOf(0,15,30,45,60)
    private fun normalized(s:String)=Normalizer.normalize(s,Normalizer.Form.NFD)
        .replace(Regex("\\p{M}+"),"").replace('ى','ي').replace("ـ","").trim().lowercase(Locale.ROOT)
    fun matches(arTitle:String,enTitle:String,meals:List<String>,estimatedMinutes:Int?,query:String,meal:String,maxMinutes:Int):Boolean {
        if(meal.isNotEmpty()&&meal !in mealTypes)return false
        if(maxMinutes !in timeLimits)return false
        if(meal.isNotEmpty()&&meal !in meals)return false
        if(maxMinutes>0&&(estimatedMinutes==null||estimatedMinutes<=0||estimatedMinutes>maxMinutes))return false
        val q=normalized(query)
        return q.isEmpty()||normalized(arTitle).contains(q)||normalized(enTitle).contains(q)
    }
}
