package eg.kaffini.lab

/** Current-basket state. A tick never changes prices, stock or checkout. */
internal class ShoppingChecklist(private val currentKeys:Set<String>, selected:Set<String>, private val remainingOnly:Boolean) {
    private val checked=currentKeys.intersect(selected)
    val total get()=currentKeys.size
    val checkedCount get()=checked.size
    val progress get()=if(total==0) 0f else checkedCount.toFloat()/total
    val allChecked get()=total>0 && checkedCount==total
    fun isChecked(key:String)=key in checked
    fun visible(key:String)=key in currentKeys && (!remainingOnly || !isChecked(key))
    fun withChecked(key:String,value:Boolean):Set<String> = when {
        key !in currentKeys -> checked
        value -> checked+key
        else -> checked-key
    }
    companion object {
        fun key(store:String,ingredient:String)="${store.length}:$store$ingredient"
    }
}
