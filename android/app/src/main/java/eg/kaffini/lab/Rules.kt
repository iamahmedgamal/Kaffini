package eg.kaffini.lab

object Rules {
    fun money(value: Long?): String = value?.let { require(it >= 0); if(it % 100 == 0L) (it/100).toString() else "${it/100}.${(it%100).toString().padStart(2,'0')}" } ?: "—"
    fun remaining(budget: Long, total: Long?): Long? = total?.let { (budget-it).coerceAtLeast(0) }
    fun gap(budget: Long, total: Long?): Long? = total?.let { (it-budget).coerceAtLeast(0) }
    fun progress(budget: Long,total: Long?): Float?= if(total==null || budget<=0) null else (total.toDouble()/budget).coerceIn(0.0,1.0).toFloat()
}
