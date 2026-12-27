package eg.kaffini.lab

import com.google.gson.*

/** Shared form-to-solver boundary; only supported synthetic source inputs, no silent truncation. */
internal object PlannerInputRules {
    val days=listOf("2026-12-26","2026-12-27","2026-12-28","2026-12-29","2026-12-30","2026-12-31","2027-01-01")
    val meals=setOf("breakfast","lunch","dinner")
    val equipment=setOf("stove","oven","fridge")
    val allergens=setOf("fava","wheat","gluten","egg","milk","sesame","fish","peanut","soy","tree_nut","shellfish","mustard","celery","sulfites","lupin")
    fun decimalText(raw:String)=buildString { raw.forEach{c->val digit=Character.digit(c,10);when{digit>=0->append(digit);c=='.'||c=='٫'||c==','->append('.');else->append(c)}}}
    fun budget(raw:String):Long?=runCatching{
        val x=decimalText(raw.trim());require(x.matches(Regex("[0-9]{1,7}(\\.[0-9]{1,2})?")))
        x.toBigDecimal().movePointRight(2).longValueExact().also{require(it in 0..100_000_000)}
    }.getOrNull()
    fun build(base:String,budgetRaw:String,people:Int,slots:Set<String>,devices:Set<String>,allergies:Set<String>,dislikes:Set<String>,pantry:String,split:Boolean,demoPrices:Boolean):String {
        val piasters=requireNotNull(budget(budgetRaw));require(people in 1..12);require(slots.size in 1..21);require(equipment.containsAll(devices));require(allergens.containsAll(allergies))
        val o=JsonParser.parseString(base).asJsonObject
        val ingredientUnits=o.getAsJsonArray("ingredients").associate{val item=it.asJsonObject;item["id"].asString to item["unit"].asString}
        require(ingredientUnits.keys.containsAll(dislikes))
        val lot=JsonParser.parseString(pantry).asJsonArray
        require(lot.size()<=12)
        for(x in lot){val l=x.asJsonObject;require(l.keySet()==setOf("ingredient","amount","unit","expiresOn"));require(l["unit"].asString==ingredientUnits[l["ingredient"].asString]);val n=l["amount"].asBigDecimal.longValueExact();require(n in 1..1_000_000);require(l["expiresOn"].asString in days)}
        fun strings(v:Set<String>)=JsonArray().apply{v.sorted().forEach{add(it)}}
        val selected=JsonArray()
        for(key in slots.sorted()){val parts=key.split(':');require(parts.size==2&&parts[0] in days&&parts[1] in meals);selected.add(JsonObject().apply{addProperty("date",parts[0]);addProperty("meal",parts[1])})}
        o.addProperty("budgetPiasters",piasters);o.addProperty("people",people);o.add("slots",selected);o.add("equipment",strings(devices));o.add("allergies",strings(allergies));o.add("dislikes",strings(dislikes));o.add("pantry",lot);o.addProperty("allowTwoStores",split)
        if(!demoPrices)o.add("stores",JsonArray())
        return o.toString()
    }
}
