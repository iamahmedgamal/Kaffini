package eg.kaffini.lab

import org.junit.Assert.*
import org.junit.Test

class NativeRecipeBrowseTest {
    private fun match(query:String="",meal:String="",max:Int=0,minutes:Int?=15,meals:List<String> =listOf("breakfast","dinner"))=
        NativeRecipeBrowse.matches("فُول بالليمون وإِفطار","Fava beans with lemon",meals,minutes,query,meal,max)
    @Test fun matchesBothLanguagesAndArabicDiacritics(){
        assertTrue(match("فول"));assertTrue(match("افطار"));assertTrue(match("FAVA"));assertFalse(match("سمك"))
    }
    @Test fun matchesActualMealTagsOnly(){
        assertTrue(match(meal="breakfast"));assertTrue(match(meal="dinner"));assertFalse(match(meal="lunch"));assertFalse(match(meal="dessert"));assertFalse(match(meal="breakfast",meals=emptyList()))
    }
    @Test fun estimatedTimeBoundaryAndUnknown(){
        assertTrue(match(max=15));assertFalse(match(max=15,minutes=16));assertFalse(match(max=15,minutes=null));assertFalse(match(max=15,minutes=0));assertTrue(match(minutes=null));assertFalse(match(max=22))
    }
    @Test fun combinesSearchMealTimeWithoutRelaxing(){
        assertTrue(match("lemon","dinner",30));assertFalse(match("lemon","lunch",30));assertFalse(match("lemon","dinner",15,minutes=20));assertFalse(match("fish","dinner",30))
    }
}
