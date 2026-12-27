package eg.kaffini.lab
import android.content.Context
import org.json.JSONObject

internal fun JSONObject.array(key:String):List<JSONObject> = optJSONArray(key)?.let{a->(0 until a.length()).map{a.getJSONObject(it)}}?:emptyList()
internal fun JSONObject.strings(key:String):List<String> = optJSONArray(key)?.let{a->(0 until a.length()).map{a.getString(it)}}?:emptyList()
internal fun JSONObject.longOrNull(key:String):Long? = if(has(key)&&!isNull(key))getLong(key) else null
internal fun JSONObject.label(ar:Boolean)=getString(if(ar)"ar" else "en")
internal class DemoData(private val context:Context) {
    private fun load(name:String)=context.assets.open(name).bufferedReader().use { JSONObject(it.readText()) }
    private val prefs=context.getSharedPreferences("kaffini_offline_lab",Context.MODE_PRIVATE)
    fun savedInput():String?=prefs.getString("planner_input",null)
    fun saveInput(json:String)=prefs.edit().putString("planner_input",json).apply()
    fun savedLanguage()=prefs.getBoolean("arabic",true)
    fun savedDark()=prefs.getBoolean("dark",false)
    fun saveAppearance(ar:Boolean,dark:Boolean)=prefs.edit().putBoolean("arabic",ar).putBoolean("dark",dark).apply()
    val demo=load("demo.json")
    val catalog=load("catalog.json")
    val photos=load("photos.json")
    val photoAssets=photos.array("assets").associateBy{it.getString("id")}
    fun recipePhoto(recipeId:String):JSONObject?=photo("recipes",recipeId)
    fun photo(group:String,id:String):JSONObject?=photos.optJSONObject("maps")?.optJSONObject(group)?.optString(id)?.let{photoAssets[it]}
    val fixtureIngredients=demo.array("ingredients").associateBy{it.getString("id")}
    val catalogIngredients=catalog.array("ingredients").associateBy{it.getString("id")}
    val legacy=demo.array("recipes").associateBy{it.getString("id")}
    val recipes=catalog.array("recipes")
    val scenarios=demo.array("scenarios").associateBy{it.getString("id")}
    init { require(demo.getString("base")=="c251b46c1323e9731a97bce8e7f4fb7b2abeee6d");require(demo.getString("dataMode")=="synthetic_only");require(scenarios.keys==setOf("base","gap","unknown"));require(recipes.size==176&&catalogIngredients.size==82) }
}
