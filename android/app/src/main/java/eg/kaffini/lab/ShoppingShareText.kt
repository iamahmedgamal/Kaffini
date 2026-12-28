package eg.kaffini.lab

internal data class ShoppingShareLine(val name:String,val unit:String,val need:Int,val packs:Int,val packAmount:Int,val leftover:Int,val checked:Boolean)
internal data class ShoppingShareGroup(val fictionalStore:String,val lines:List<ShoppingShareLine>)

/** Quantity-only, fictional-fixture list, without account fields or prices. */
internal object ShoppingShareText {
    private fun clean(s:String)=s.replace(Regex("[\\p{Cntrl}\\r\\n]+")," ").trim()
    fun build(ar:Boolean,fixtureDate:String,groups:List<ShoppingShareGroup>,onlyRemaining:Boolean):String?{
        val visible=groups.map{it.copy(lines=it.lines.filter{line->!onlyRemaining||!line.checked})}.filter{it.lines.isNotEmpty()}
        if(visible.isEmpty())return null
        return buildString {
            appendLine(if(ar)"كفّيني | قائمة الشرا" else "Kaffini | Shopping list")
            appendLine(if(ar)"مثال تخطيطي تجريبي، مش عرض متجر أو طلب شراء." else "Fictional planning example; not a store offer or purchase order.")
            appendLine((if(ar)"تاريخ المثال: " else "Fixture date: ")+clean(fixtureDate))
            appendLine(if(onlyRemaining){if(ar)"البنود اللي لسه ناقصة" else "Remaining items"}else{if(ar)"كل البنود" else "All items"})
            for(group in visible){
                appendLine()
                appendLine(clean(group.fictionalStore))
                for(l in group.lines){
                    appendLine((if(l.checked)"[x] " else "[ ] ")+clean(l.name))
                    val u=clean(l.unit)
                    appendLine(if(ar)"محتاج ${l.need} $u · اشتري ${l.packs} × ${l.packAmount} $u · هيفضل ${l.leftover} $u" else "Need ${l.need} $u · Buy ${l.packs} × ${l.packAmount} $u · Left ${l.leftover} $u")
                }
            }
        }.trimEnd()
    }
}
