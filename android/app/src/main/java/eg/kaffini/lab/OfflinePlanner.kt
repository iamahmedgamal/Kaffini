package eg.kaffini.lab

import com.google.gson.*
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

/** Exact bounded synthetic fixture planner. Only generated, hash-checked fixture input,
 * not a general public JSON parser. User edits are closed vocabularies and bounded integers.
 * Preserves JS monetary, menu, pantry, pack, minimum, split, and unknown semantics. */
internal object OfflinePlanner {
    private val gson = GsonBuilder().serializeNulls().create()
    private val meals = listOf("breakfast","lunch","dinner")
    private fun obj(vararg pairs: Pair<String,Any?>): Map<String,Any?> = linkedMapOf(*pairs)
    private fun JsonObject.list(key:String) = getAsJsonArray(key)?.map { it.asJsonObject }?:emptyList()
    private fun JsonObject.strings(key:String)=getAsJsonArray(key)?.map{it.asString}?.toSet()?:emptySet()
    private fun JsonObject.str(key:String)=get(key).asString
    private fun JsonObject.num(key:String)=get(key).asLong
    private fun JsonObject.nullable(key:String)=get(key)?.takeUnless{it.isJsonNull}
    private fun day(s:String):Long = SimpleDateFormat("yyyy-MM-dd",Locale.ROOT).apply {
        isLenient=false;timeZone=TimeZone.getTimeZone("UTC")
    }.parse(s)!!.time/86_400_000L
    private fun ceilDiv(n:Long,d:Long)=(n+d-1)/d
    private data class Recipe(val id:String,val servings:Long,val leftover:Long,val meals:Set<String>,val items:Map<String,Long>)
    private data class Slot(val date:String,val meal:String){val ts=day(date);fun dto()=obj("date" to date,"meal" to meal)}
    private data class Lot(val id:String,var amount:Long,val expires:Long)
    private data class Leftover(val recipe:String,var servings:Long,val expires:Long)
    private data class Offer(val id:String,val pack:Long,val unit:String,val price:Long,val stock:Long,val observed:String,val expiry:String)
    private data class Store(val id:String,val min:Long,val delivery:Long,val offers:Map<String,Offer>,val seen:Set<String>)
    private data class Line(val value:Map<String,Any?>,val cost:Long)
    private data class Cart(val store:String,val lines:List<Line>,val subtotal:Long,val delivery:Long,val minimum:Long){
        val total=subtotal+delivery
        fun dto()=obj("store" to store,"lines" to lines.map{it.value},"subtotalPiasters" to subtotal,"deliveryPiasters" to delivery,"minimumPiasters" to minimum,"totalPiasters" to total)
    }
    private data class Price(val carts:List<Cart>){val total=carts.sumOf{it.total}}
    private data class Candidate(val ids:List<String>,val price:Price,val dto:Map<String,Any?>)
    private fun compare(a:List<String>,b:List<String>):Int {for(i in 0 until minOf(a.size,b.size)){val d=a[i].compareTo(b[i]);if(d!=0)return d};return a.size.compareTo(b.size)}
    private val rank=Comparator<Candidate>{a,b->a.price.total.compareTo(b.price.total).takeIf{it!=0}?:compare(a.ids,b.ids).takeIf{it!=0}?:a.price.carts.size.compareTo(b.price.carts.size).takeIf{it!=0}?:compare(a.price.carts.map{it.store},b.price.carts.map{it.store})}
    fun calculate(inputJson:String):String {
        val input=JsonParser.parseString(inputJson).asJsonObject
        val people=input.num("people");val budget=input.num("budgetPiasters")
        require(people in 1..12 && budget in 0..100_000_000)
        val asOf=input.str("asOf");val asDay=day(asOf);val maxAge=input.nullable("maxPriceAgeDays")?.asLong?:3L
        val equipment=input.strings("equipment");val allergy=input.strings("allergies");val dislike=input.strings("dislikes")
        val ingredients=input.list("ingredients").associateBy{it.str("id")}.toSortedMap()
        require(ingredients.size<=40)
        val excluded=mutableListOf<Map<String,Any?>>()
        val eligible=input.list("recipes").mapNotNull{r->
            val id=r.str("id");val items=r.list("items").associate{it.str("ingredient") to it.num("amount")}
            val blocked=mutableSetOf<String>()
            for(i in items.keys){val ingredient=ingredients.getValue(i);if(i in dislike)blocked.add("dislike")
                if(allergy.isNotEmpty()){val declared=ingredient.nullable("allergens")
                    if(declared==null)blocked.add("unknown_allergen") else if(declared.asJsonArray.any{it.asString in allergy})blocked.add("allergen")}}
            if(!equipment.containsAll(r.strings("equipment")))blocked.add("equipment")
            val reason=listOf("allergen","unknown_allergen","dislike","equipment").firstOrNull{it in blocked}
            if(reason!=null){excluded.add(obj("recipe" to id,"reason" to reason));null}
            else Recipe(id,r.num("servings"),(r.nullable("leftoverDays")?.asLong?:0L),r.strings("meals"),items)
        }.sortedBy{it.id}
        val slots=input.list("slots").map{Slot(it.str("date"),it.str("meal"))}.sortedWith(compareBy<Slot>{it.ts}.thenBy{meals.indexOf(it.meal)})
        require(slots.size in 1..21 && slots.distinct().size==slots.size && slots.all{it.meal in meals && it.ts in asDay..asDay+6})
        val unavailable=mutableListOf<Map<String,Any?>>()
        val unknownIds=mutableSetOf<String>()
        val stores=input.list("stores").map{s->
            val id=s.str("id");val seen=s.list("offers").map{it.str("ingredient")}.toSet()
            val offers=s.list("offers").mapNotNull{o->
                val ingredient=o.str("ingredient")
                val reason=if(listOf("packAmount","unit","pricePiasters","observedOn","validThrough").any{o.nullable(it)==null}) "incomplete_offer"
                else if(day(o.str("observedOn"))>asDay)"future_price" else if(day(o.str("validThrough"))<asDay)"expired_price"
                else if(asDay-day(o.str("observedOn"))>maxAge)"stale_price" else if(o.nullable("stockPacks")==null)"unknown_stock"
                else if(o.num("stockPacks")==0L)"out_of_stock" else null
                if(reason!=null){unavailable.add(obj("store" to id,"ingredient" to ingredient,"reason" to reason));if(reason!="out_of_stock")unknownIds.add(ingredient);null}
                else Offer(ingredient,o.num("packAmount"),o.str("unit"),o.num("pricePiasters"),o.num("stockPacks"),o.str("observedOn"),o.str("validThrough"))
            }.associateBy{it.id};Store(id,s.num("minimumPiasters"),s.num("deliveryPiasters"),offers,seen)
        }.sortedBy{it.id}
        val pantry=input.list("pantry").map{Lot(it.str("ingredient"),it.num("amount"),day(it.str("expiresOn")))}.sortedWith(compareBy<Lot>{it.expires}.thenBy{it.id}.thenBy{it.amount})
        val bySlot=slots.map{s->eligible.filter{s.meal in it.meals}}
        val missingSlots=slots.filterIndexed{i,_->bySlot[i].isEmpty()}.map{it.dto()}
        val missingIngredients=sortedSetOf<String>();var missingInputs=false;var evaluated=0;var nodes=0;var limited=false
        var combinations=1L
        for(list in bySlot){combinations=minOf(20_001L,combinations*list.size)}
        val beam=slots.size>6&&combinations>20_000
        var rankedPrefixes=0
        val beamWidth=48
        val top=mutableListOf<Candidate>();var bestSingle:Candidate?=null;var bestSplit:Candidate?=null
        fun finish(status:String,classification:String,best:Candidate?,minimum:Long?,gap:Long?,guidance:List<String>):String {
            val diag=obj("excludedRecipes" to excluded.sortedBy{it["recipe"].toString()},"unavailableOffers" to unavailable.sortedWith(compareBy<Map<String,Any?>>{it["store"].toString()}.thenBy{it["ingredient"].toString()}.thenBy{it["reason"].toString()}),"missingSlots" to missingSlots,"missingIngredients" to missingIngredients.toList(),"missingInputs" to missingInputs,"evaluatedMenus" to evaluated,"splitNodes" to nodes,"searchComplete" to (!limited&&!beam)).toMutableMap()
            if(beam){diag["searchMode"]="bounded_beam";diag["beamWidth"]=beamWidth;diag["rankedPrefixes"]=rankedPrefixes;diag["candidateWithinBudget"]=best?.let{it.price.total<=budget}?:false}
            return gson.toJson(obj("asOf" to asOf,"budgetPiasters" to budget,"people" to people,"requestedSlots" to slots.map{it.dto()},"diagnostics" to diag,"syntheticOnly" to true,"status" to status,"classification" to classification,"best" to best?.dto,"bestSingle" to bestSingle?.dto,"bestSplit" to bestSplit?.dto,"alternatives" to top.drop(1).map{it.dto},"minimumFeasiblePiasters" to minimum,"budgetGapPiasters" to gap,"guidance" to guidance))
        }
        if(missingSlots.isNotEmpty())return finish("no_feasible_menu","infeasible",null,null,null,listOf("change_equipment_or_meal_scope","never_relax_allergy"))
        fun line(s:Store,id:String,need:Long):Line? {val o=s.offers[id]?:return null;val packs=ceilDiv(need,o.pack);if(packs>o.stock)return null;val bought=packs*o.pack;val cost=packs*o.price
            return Line(obj("ingredient" to id,"packAmount" to o.pack,"unit" to o.unit,"pricePiasters" to o.price,"stockPacks" to o.stock,"observedOn" to o.observed,"validThrough" to o.expiry,"need" to need,"packs" to packs,"bought" to bought,"unused" to bought-need,"costPiasters" to cost),cost)}
        fun cart(s:Store,lines:List<Line>):Cart? {val subtotal=lines.sumOf{it.cost};return if(lines.isEmpty()||subtotal<s.min)null else Cart(s.id,lines.toList(),subtotal,s.delivery,s.min)}
        data class Need(val plan:List<Map<String,Any?>>,val shopping:Map<String,Long>,val used:Map<String,Long>,val leftoverServings:Long)
        fun prepare(choices:List<Recipe>):Need {
            val lots=pantry.map{it.copy()};val leftovers=mutableListOf<Leftover>();val shopping=sortedMapOf<String,Long>();val used=sortedMapOf<String,Long>();val plan=mutableListOf<Map<String,Any?>>()
            for((i,r) in choices.withIndex()){val slot=slots[i];var remaining=people;var reused=0L
                for(l in leftovers){if(l.recipe==r.id&&l.expires>=slot.ts&&l.servings>0){val n=minOf(remaining,l.servings);l.servings-=n;remaining-=n;reused+=n;if(remaining==0L)break}}
                val batches=ceilDiv(remaining,r.servings)
                if(batches>0){val surplus=batches*r.servings-remaining;if(surplus>0&&r.leftover>0&&"fridge" in equipment)leftovers.add(Leftover(r.id,surplus,slot.ts+r.leftover))
                    for((id,perBatch) in r.items){var amount=perBatch*batches
                        for(l in lots){if(l.id!=id||l.expires<slot.ts||l.amount<=0||amount==0L)continue;val n=minOf(l.amount,amount);l.amount-=n;amount-=n;used[id]=(used[id]?:0)+n}
                        if(amount>0)shopping[id]=(shopping[id]?:0)+amount}}
                plan.add(obj("date" to slot.date,"meal" to slot.meal,"recipe" to r.id,"servings" to people,"batches" to batches,"reusedServings" to reused,"newServings" to remaining))
            }
            return Need(plan,shopping,used,leftovers.filter{it.expires>=slots.last().ts}.sumOf{it.servings})
        }
        fun evaluate(choices:List<Recipe>){
            if(evaluated>=20_000){limited=true;return};evaluated++
            val need=prepare(choices);val plan=need.plan;val shopping=need.shopping;val used=need.used
            val items=shopping.entries.toList();val matrix=stores.map{s->items.map{line(s,it.key,it.value)}}
            var single:Price?=if(items.isEmpty())Price(emptyList()) else null;var split:Price?=null
            if(items.isNotEmpty()) for((i,s) in stores.withIndex()){val ls=matrix[i];if(ls.all{it!=null})cart(s,ls.filterNotNull())?.let{c->val q=Price(listOf(c));if(single==null||q.total<single!!.total)single=q}}
            if(items.isNotEmpty()&&input.nullable("allowTwoStores")?.asBoolean==true)for(a in stores.indices)for(b in a+1 until stores.size){
                val A=stores[a];val B=stores[b];val options=matrix[a].zip(matrix[b]);if(options.any{it.first==null&&it.second==null})continue
                val suffix=LongArray(options.size+1);for(i in options.indices.reversed())suffix[i]=suffix[i+1]+minOf(options[i].first?.cost?:Long.MAX_VALUE,options[i].second?.cost?:Long.MAX_VALUE)
                val left=mutableListOf<Line>();val right=mutableListOf<Line>()
                fun walk(i:Int,lc:Long,rc:Long){
                    if(limited)return;if(++nodes>250_000){limited=true;return}
                    if(split!=null&&lc+rc+suffix[i]+A.delivery+B.delivery>=split!!.total)return
                    if(i==options.size){val c=cart(A,left);val d=cart(B,right);if(c!=null&&d!=null){val q=Price(listOf(c,d));if(split==null||q.total<split!!.total)split=q};return}
                    val (x,y)=options[i]
                    fun l(){if(x!=null){left.add(x);walk(i+1,lc+x.cost,rc);left.removeAt(left.lastIndex)}}
                    fun r(){if(y!=null){right.add(y);walk(i+1,lc,rc+y.cost);right.removeAt(right.lastIndex)}}
                    if(y==null||(x!=null&&x.cost<=y.cost)){l();if(!limited)r()}else{r();if(!limited)l()}
                };walk(0,0,0);if(limited)break
            }
            fun qty(m:Map<String,Long>)=m.map{(id,n)->obj("ingredient" to id,"amount" to n,"unit" to ingredients.getValue(id).str("unit"))}
            fun candidate(p:Price,comparison:Boolean=false):Candidate {val dto=obj("plan" to plan,"pantryUsed" to qty(used),"shoppingNeeds" to qty(shopping),"leftoverServings" to need.leftoverServings,"totalPiasters" to p.total,"carts" to p.carts.map{it.dto()}).toMutableMap();if(comparison)dto["comparison"]=obj("singlePiasters" to single?.total,"twoStorePiasters" to split?.total);return Candidate(choices.map{it.id},p,dto)}
            single?.let{val q=candidate(it);if(bestSingle==null||rank.compare(q,bestSingle!!)<0)bestSingle=q}
            split?.let{val q=candidate(it);if(bestSplit==null||rank.compare(q,bestSplit!!)<0)bestSplit=q}
            val p=if(single!=null&&split!=null){if(single!!.total<=split!!.total)single else split}else single?:split
            val q=p?.let{candidate(it,true)}
            if(q!=null&&(top.size<3||rank.compare(q,top.last())<0)){top.add(q);top.sortWith(rank);if(top.size>3)top.removeAt(top.lastIndex)}
            else for((id,n) in shopping){if(stores.none{line(it,id,n)!=null})missingIngredients.add(id);if(stores.isEmpty()||stores.any{id !in it.seen}||id in unknownIds)missingInputs=true}
        }
        val choices=mutableListOf<Recipe>()
        fun walk(i:Int){if(limited)return;if(i==bySlot.size){evaluate(choices);return};for(r in bySlot[i]){choices.add(r);walk(i+1);choices.removeAt(choices.lastIndex);if(limited)break}}
        if(beam){
            data class Prefix(val choices:List<Recipe>,val missing:Int,val cost:Long,val distinct:Int)
            val prefixRank=Comparator<Prefix>{a,b->a.missing.compareTo(b.missing).takeIf{it!=0}?:a.cost.compareTo(b.cost).takeIf{it!=0}?:b.distinct.compareTo(a.distinct).takeIf{it!=0}?:compare(a.choices.map{it.id},b.choices.map{it.id})}
            var prefixes=listOf(Prefix(emptyList(),0,0,0))
            for(i in bySlot.indices){
                val next=mutableListOf<Prefix>()
                for(prefix in prefixes)for(r in bySlot[i]){
                    val seq=prefix.choices+r;val need=prepare(seq);var missing=0;var cost=0L
                    for((id,n) in need.shopping){val best=stores.mapNotNull{line(it,id,n)}.minOfOrNull{it.cost};if(best==null)missing++ else cost+=best}
                    rankedPrefixes++;next.add(Prefix(seq,missing,cost,seq.map{it.id}.toSet().size))
                }
                prefixes=next.sortedWith(prefixRank).take(beamWidth)
            }
            for(prefix in prefixes){evaluate(prefix.choices);if(limited)break}
        }else walk(0)
        val best=top.firstOrNull()
        if(beam)return finish("search_limited",if(best!=null&&best.price.total<=budget)"feasible" else "not_computable",best,null,null,listOf("no_proven_minimum","change_meal_scope_only_by_choice"))
        if(limited)return finish("search_limited","not_computable",best,null,null,listOf("reduce_meal_scope","no_proven_minimum"))
        if(best==null)return finish("no_priced_plan",if(missingInputs)"not_computable" else "infeasible",null,null,null,listOf("verify_prices_stock_and_minimums","change_equipment_or_meal_scope","never_relax_allergy"))
        val gap=maxOf(0,best.price.total-budget)
        return finish(if(gap>0)"over_budget" else "within_budget",if(gap>0)"infeasible" else "feasible",best,best.price.total,gap,if(gap>0)listOf("increase_budget_by_gap","provide_verified_pantry_or_reduce_meal_scope","never_relax_allergy")else emptyList())
    }
}
