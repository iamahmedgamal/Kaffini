package eg.kaffini.lab

internal enum class NativePriceMode { FICTIONAL, PANTRY_ONLY, MISSING }

/** The native planner is fixture-only. Current merchant or live evidence must never be inferred. */
internal data class NativePriceEvidence(val mode:NativePriceMode,val fixtureDate:String?){
    companion object {
        fun evaluate(totalPiasters:Long?,cartCount:Int?,fixtureDate:String?):NativePriceEvidence {
            val date=fixtureDate?.takeIf{it.matches(Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}"))}
            val mode=when {
                totalPiasters==0L&&cartCount==0->NativePriceMode.PANTRY_ONLY
                totalPiasters!=null&&totalPiasters>0&&cartCount!=null&&cartCount>0->NativePriceMode.FICTIONAL
                else->NativePriceMode.MISSING
            }
            return NativePriceEvidence(mode,date)
        }
    }
}
