package eg.kaffini.lab

import android.os.Bundle
import android.content.Intent
import android.graphics.BitmapFactory
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject

private val Olive=Color(0xFF324B32)
private val Cream=Color(0xFFF9F2E3)
private val Light=lightColorScheme(primary=Olive,onPrimary=Cream,background=Cream,onBackground=Color(0xFF252A22),surface=Color(0xFFFFF9EE),onSurface=Color(0xFF252A22),surfaceVariant=Color(0xFFE7E8D5),onSurfaceVariant=Color(0xFF5B6254),error=Color(0xFFB94135),outline=Color(0xFFD7CBB6))
private val Dark=darkColorScheme(primary=Color(0xFFAFC6A0),onPrimary=Color(0xFF141A14),background=Color(0xFF141A14),onBackground=Color(0xFFF5EDDE),surface=Color(0xFF1D241C),onSurface=Color(0xFFF5EDDE),surfaceVariant=Color(0xFF263C2A),onSurfaceVariant=Color(0xFFBAC7B2),error=Color(0xFFF2A79D),outline=Color(0xFF455143))
private fun t(ar:Boolean,a:String,e:String)=if(ar)a else e
private fun unit(ar:Boolean,u:String)=when(u){"g"->t(ar,"جم","g");"ml"->t(ar,"مل","ml");else->t(ar,"قطعة","item(s)")}
private fun meal(ar:Boolean,m:String)=when(m){"breakfast"->t(ar,"فطار","Breakfast");"lunch"->t(ar,"غدا","Lunch");else->t(ar,"عشا","Dinner")}
private fun date(ar:Boolean,iso:String):String=PlannerDateLabels.format(ar,iso)
private fun money(ar:Boolean,p:Long?)=if(p==null)"—" else Rules.money(p)+" "+t(ar,"ج.م","EGP")
private fun allergy(ar:Boolean,k:String)=if(!ar)k else when(k){"milk"->"لبن";"egg"->"بيض";"wheat"->"قمح";"gluten"->"جلوتين";"sesame"->"سمسم";"fish"->"سمك";"fava"->"فول";"peanut"->"فول سوداني";"soy"->"صويا";"tree_nut"->"مكسرات";"shellfish"->"محار وقشريات";"mustard"->"خردل";"celery"->"كرفس";"sulfites"->"كبريتيت";"lupin"->"ترمس";else->k}

class MainActivity:ComponentActivity(){
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
        setContent {
            var data by remember { mutableStateOf<DemoData?>(null) }
            var failed by remember { mutableStateOf(false) }
            LaunchedEffect(Unit){data=withContext(Dispatchers.IO){runCatching{DemoData(this@MainActivity)}.getOrNull()};failed=data==null}
            if(data!=null) Kaffini(data!!)
            else MaterialTheme(colorScheme=Light){Box(Modifier.fillMaxSize().background(Cream).safeDrawingPadding().padding(24.dp),contentAlignment=Alignment.Center){Column(horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.spacedBy(16.dp)){Image(painterResource(R.drawable.kaffini_mark_light),null,Modifier.size(64.dp));if(!failed)CircularProgressIndicator();Text(if(failed)"بيانات التطبيق مش متاحة · Data unavailable" else "بنجهّز دفتر الأكل · Preparing your planner")}}}
        }
    }
}
@Composable private fun Kaffini(data:DemoData){
    var ar by rememberSaveable{mutableStateOf(data.savedLanguage())}
    var dark by rememberSaveable{mutableStateOf(data.savedDark())}
    var route by rememberSaveable{mutableStateOf(if(data.savedInput()==null)"welcome" else "start")}
    var recipeId by rememberSaveable{mutableStateOf("")}
    var recipeFrom by rememberSaveable{mutableStateOf("plan")}
    var query by rememberSaveable{mutableStateOf("")}
    var recipeMeal by rememberSaveable{mutableStateOf("")}
    var recipeMaxMinutes by rememberSaveable{mutableStateOf(0)}
    val base=data.scenarios.getValue("base").getJSONObject("input")
    var inputText by rememberSaveable{mutableStateOf(data.savedInput()?:base.toString())}
    var resultText by rememberSaveable{mutableStateOf<String?>(null)}
    var shoppingTicks by rememberSaveable{mutableStateOf(arrayListOf<String>())}
    var remainingOnly by rememberSaveable{mutableStateOf(false)}
    var busy by remember{mutableStateOf(false)}
    var formError by remember{mutableStateOf(false)}
    val scope=rememberCoroutineScope()
    val formState=rememberSaveableStateHolder()
    val result=resultText?.let{JSONObject(it)}
    val input=JSONObject(inputText)
    LaunchedEffect(ar,dark){data.saveAppearance(ar,dark)}
    fun compute(json:String){
        if(busy)return
        busy=true;formError=false
        scope.launch {
            val calculated=withContext(Dispatchers.Default){runCatching{OfflinePlanner.calculate(json)}.getOrNull()}
            busy=false
            if(calculated==null){formError=true;return@launch}
            inputText=json;resultText=calculated;shoppingTicks=arrayListOf();remainingOnly=false;data.saveInput(json);route="plan"
        }
    }
    BackHandler(enabled=route!="welcome"){route=if(route=="recipe")recipeFrom else if(route=="start")"welcome" else if(route=="plan"||result==null)"start" else "plan"}
    MaterialTheme(colorScheme=if(dark)Dark else Light){
        CompositionLocalProvider(LocalLayoutDirection provides if(ar)LayoutDirection.Rtl else LayoutDirection.Ltr){
            Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding()){
                Row(Modifier.fillMaxWidth().heightIn(min=60.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){
                    if(route=="recipe")TextButton(onClick={route=recipeFrom},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"رجوع","Back"))}
                    else Row(verticalAlignment=Alignment.CenterVertically){Image(painterResource(if(dark)R.drawable.kaffini_mark_dark else R.drawable.kaffini_mark_light),contentDescription=null,modifier=Modifier.size(34.dp));Spacer(Modifier.width(7.dp));Text(t(ar,"كفّيني","Kaffini"),fontSize=24.sp,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)}
                    Spacer(Modifier.weight(1f))
                    if(route=="welcome"||route=="start")TextButton(onClick={route="settings"},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"الإعدادات","Settings"))}
                }
                Banner(t(ar,"حساب فعلي على أسعار تجريبية فقط · مش أسعار السوق","Real calculation with fictional prices only · not market prices"))
                if(route=="recipes"){
                    val filtered=remember(query,recipeMeal,recipeMaxMinutes,data){data.recipes.filter{r->
                        NativeRecipeBrowse.matches(r.label(true),r.label(false),r.strings("meals"),(r.opt("cookMinutesEstimate") as? Number)?.toInt(),query,recipeMeal,recipeMaxMinutes)
                    }}
                    LazyColumn(Modifier.weight(1f).fillMaxWidth(),contentPadding=PaddingValues(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                        item(key="browse-controls"){
                            Column(verticalArrangement=Arrangement.spacedBy(10.dp)){
                                Title(t(ar,"دفتر الوصفات","Recipe notebook"))
                                Text(t(ar,"${data.recipes.size} وصفة تجريبية مش مراجعة في المطبخ. مفيش أسعار أو تغذية مؤكدة.","${data.recipes.size} draft recipes, not kitchen-tested. No verified prices or nutrition."),fontSize=13.sp,lineHeight=19.sp)
                                OutlinedTextField(query,{query=it},modifier=Modifier.fillMaxWidth(),label={Text(t(ar,"ابحث باسم الأكلة","Find a recipe"))},singleLine=true)
                                RecipeBrowseFilter(ar,recipeMeal,recipeMaxMinutes,{recipeMeal=it},{recipeMaxMinutes=it})
                                Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
                                    Text(t(ar,"${filtered.size} من ${data.recipes.size} وصفة","${filtered.size} of ${data.recipes.size} recipes"),Modifier.weight(1f),fontSize=14.sp,fontWeight=FontWeight.Medium)
                                    if(query.isNotBlank()||recipeMeal.isNotEmpty()||recipeMaxMinutes>0)TextButton(onClick={query="";recipeMeal="";recipeMaxMinutes=0},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"امسح الفلاتر","Clear filters"))}
                                }
                                Text(t(ar,"الفلترة للتصفح بس، ومش بتغيّر قيود الحساسية أو خطة الميزانية.","Browse filters do not change allergy or budget-plan constraints."),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
                                if(filtered.isEmpty())Banner(t(ar,"مفيش وصفات مطابقة. جرّب اسم تاني أو امسح الفلاتر.","No matching recipes. Try another name or clear filters."))
                            }
                        }
                        items(filtered,key={it.getString("id")}){r->
                            val minutes=(r.opt("cookMinutesEstimate") as? Number)?.toInt()
                            val duration=if(minutes!=null&&minutes>0)t(ar,"حوالي $minutes دقيقة طبخ","About $minutes min cooking")else t(ar,"وقت الطبخ غير معروف","Cooking time unavailable")
                            val role=if(r.optString("recipeRole")=="light")t(ar,"خفيفة، مش وجبة كاملة","Light; not a complete meal")else null
                            val types=r.strings("meals").filter{it in NativeRecipeBrowse.mealTypes}.map{meal(ar,it)}.joinToString(" · ")
                            Line(r.label(ar),t(ar,"${r.getInt("servings")} حصة","${r.getInt("servings")} servings"),listOfNotNull(types.takeIf{it.isNotBlank()},duration,role).joinToString(" · ")){recipeId=r.getString("id");recipeFrom="recipes";route="recipe"}
                        }
                    }
                } else key(route,recipeId){
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=16.dp),verticalArrangement=Arrangement.spacedBy(16.dp)){
                        when(route){
                            "welcome"->{Title(t(ar,"أكل البيت على قد الميزانية","Make your food budget work"));Text(t(ar,"حدد المبلغ وعدد الناس والوجبات، واعرف هتحتاج تشتري إيه قبل ما تنزل.","Set your budget, people and meals. Know what you need before shopping."),fontSize=17.sp,lineHeight=25.sp);Banner(t(ar,"تقدر تستخدم الحسابات على الجهاز من غير حساب. المزامنة وتسجيل الدخول الحقيقي مش متاحين في النسخة الداخلية.","You can calculate locally without an account. Real sign-in and sync are not available in this internal build."));Primary(t(ar,"ابدأ على الجهاز","Start on this device")){route="start"}}
                            "start"->formState.SaveableStateProvider("editable-planner"){PlannerSetup(ar,data,JSONObject(data.savedInput()?:base.toString()),data.savedInput()!=null,busy,formError,{compute(it)})}
                            "plan"->if(result!=null)Plan(ar,result,data,{route="shopping"},{route="start"},{recipeId=it;recipeFrom="plan";route="recipe"})else Primary(t(ar,"احسب خطتك","Calculate your plan")){route="start"}
                            "shopping"->if(result!=null)Shopping(ar,result,data,shoppingTicks.toSet(),remainingOnly,{shoppingTicks=ArrayList(it)},{remainingOnly=it})else Primary(t(ar,"احسب خطتك","Calculate your plan")){route="start"}
                            "pantry"->if(result!=null){Pantry(ar,input,result,data);Primary(t(ar,"عدّل المخزون وأعد الحساب","Edit pantry and recalculate")){route="start"}}else Primary(t(ar,"احسب خطتك","Calculate your plan")){route="start"}
                            "recipe"->Recipe(ar,recipeId,recipeFrom,data)
                            "settings"->{Title(t(ar,"الإعدادات","Settings"));Line(t(ar,"اللغة","Language"),if(ar)"العربية" else "English"){ar=!ar};Line(t(ar,"المظهر","Appearance"),if(dark)t(ar,"داكن","Dark")else t(ar,"فاتح","Light")){dark=!dark};Line(t(ar,"حسابك","Your account"),t(ar,"على الجهاز فقط","Local only"));Text(t(ar,"الحسابات المحلية شغالة. تسجيل الدخول والمزامنة لسه مش متاحين.","Local planning works. Sign-in and sync are not available yet."),color=MaterialTheme.colorScheme.onSurfaceVariant);Primary(t(ar,"ارجع لإعداد الخطة","Back to planner")){route="start"}}
                        }
                    }
                }
                if(route!="start"&&route!="welcome"&&route!="recipe"&&result!=null) Rail(ar,route){route=it}
            }
        }
    }
}
@Composable private fun RecipeBrowseFilter(ar:Boolean,selectedMeal:String,minutes:Int,onMeal:(String)->Unit,onMinutes:(Int)->Unit){
    var mealMenu by remember{mutableStateOf(false)}
    var timeMenu by remember{mutableStateOf(false)}
    fun mealLabel(id:String)=if(id.isBlank())t(ar,"كل الوجبات","All meals")else meal(ar,id)
    fun timeLabel(time:Int)=if(time==0)t(ar,"أي وقت","Any time")else t(ar,"حتى $time دقيقة","Up to $time min")
    Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(8.dp)){
        Box(Modifier.weight(1f)){
            OutlinedButton(onClick={mealMenu=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(mealLabel(selectedMeal))}
            DropdownMenu(expanded=mealMenu,onDismissRequest={mealMenu=false}){
                (listOf("")+NativeRecipeBrowse.mealTypes).forEach{id->DropdownMenuItem(text={Text(mealLabel(id))},onClick={mealMenu=false;onMeal(id)})}
            }
        }
        Box(Modifier.weight(1f)){
            OutlinedButton(onClick={timeMenu=true},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(timeLabel(minutes))}
            DropdownMenu(expanded=timeMenu,onDismissRequest={timeMenu=false}){
                NativeRecipeBrowse.timeLimits.forEach{limit->DropdownMenuItem(text={Text(timeLabel(limit))},onClick={timeMenu=false;onMinutes(limit)})}
            }
        }
    }
    if(minutes>0)Text(t(ar,"مدة الطبخ تقديرية، مش إجمالي وقت التحضير.","Estimated cooking time, not total preparation time."),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
}
@Composable private fun Banner(text:String){Text(text,modifier=Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal=16.dp,vertical=9.dp),fontSize=14.sp,lineHeight=20.sp,color=MaterialTheme.colorScheme.onSurfaceVariant,fontWeight=FontWeight.Medium)}
@Composable private fun Title(text:String){Text(text,fontSize=25.sp,lineHeight=33.sp,fontWeight=FontWeight.Bold)}
@Composable private fun Heading(text:String){Text(text,fontSize=20.sp,lineHeight=28.sp,fontWeight=FontWeight.SemiBold)}
@Composable private fun Line(title:String,detail:String,secondary:String?=null,onClick:(()->Unit)?=null){
    Column(Modifier.fillMaxWidth().then(if(onClick!=null)Modifier.clickable(onClick=onClick)else Modifier).padding(vertical=6.dp)){
        Row(Modifier.fillMaxWidth().heightIn(min=48.dp),verticalAlignment=Alignment.CenterVertically){
            Text(title,Modifier.weight(1f),fontSize=16.sp,lineHeight=23.sp,fontWeight=FontWeight.Medium)
            Spacer(Modifier.width(10.dp))
            Text(detail,Modifier.widthIn(max=116.dp),fontSize=14.sp,lineHeight=20.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
        if(secondary!=null)Text(secondary,fontSize=13.sp,lineHeight=19.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
        HorizontalDivider(color=MaterialTheme.colorScheme.outline,modifier=Modifier.padding(top=8.dp))
    }
}
@Composable private fun Amount(value:Long?,ar:Boolean,size:Int=40){Text(money(ar,value),style=TextStyle(fontSize=size.sp,lineHeight=(size+9).sp,fontWeight=FontWeight.SemiBold,textDirection=TextDirection.Ltr),maxLines=2)}
@Composable private fun Primary(label:String,action:()->Unit){Button(onClick=action,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth().heightIn(min=52.dp)){Text(label,fontSize=16.sp)}}
@Composable private fun Rail(ar:Boolean,route:String,nav:(String)->Unit){
    HorizontalDivider(color=MaterialTheme.colorScheme.outline)
    Row(Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surface).padding(horizontal=2.dp,vertical=4.dp)){
        listOf("plan" to t(ar,"الخطة","Plan"),"shopping" to t(ar,"التسوق","Shop"),"pantry" to t(ar,"الموجود","Pantry"),"recipes" to t(ar,"وصفات","Recipes"),"settings" to t(ar,"إعدادات","Settings")).forEach{(id,label)->
            val active=route==id
            Column(Modifier.weight(1f).heightIn(min=58.dp).selectable(selected=active,role=Role.Tab,onClick={nav(id)}).padding(2.dp),horizontalAlignment=Alignment.CenterHorizontally,verticalArrangement=Arrangement.Center){
                Box(Modifier.width(22.dp).height(3.dp).background(if(active)MaterialTheme.colorScheme.primary else Color.Transparent))
                Spacer(Modifier.height(5.dp));Text(label,fontSize=13.sp,lineHeight=18.sp,fontWeight=if(active)FontWeight.Bold else FontWeight.Normal,color=if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
private fun lookupEquipment(ar:Boolean,id:String)=when(id){"stove"->t(ar,"بوتاجاز","Stove");"oven"->t(ar,"فرن","Oven");else->t(ar,"تلاجة","Fridge")}
@Composable private fun EquipmentChoice(ar:Boolean,data:DemoData,id:String,checked:Boolean,change:()->Unit){
    val asset=data.photo("equipment",id);val context=LocalContext.current
    val bitmap=remember(asset,context){asset?.optString("id")?.let{runCatching{context.assets.open("photos/$it.webp").use{BitmapFactory.decodeStream(it)?.asImageBitmap()}}.getOrNull()}}
    Surface(shape=RoundedCornerShape(10.dp),color=if(checked)MaterialTheme.colorScheme.surfaceVariant else MaterialTheme.colorScheme.surface,modifier=Modifier.fillMaxWidth().selectable(checked,role=Role.Checkbox,onClick=change)){
        Row(Modifier.padding(10.dp),verticalAlignment=Alignment.CenterVertically){if(bitmap!=null){Image(bitmap,asset!!.getString(if(ar)"altAr" else "altEn"),Modifier.size(78.dp,60.dp),contentScale=ContentScale.Fit);Spacer(Modifier.width(12.dp))};Text(lookupEquipment(ar,id),Modifier.weight(1f),fontWeight=FontWeight.Medium);Checkbox(checked,onCheckedChange=null)}
    }
}
@Composable private fun CheckRow(label:String,selected:Boolean,enabled:Boolean=true,onToggle:()->Unit){
    Row(Modifier.fillMaxWidth().heightIn(min=48.dp).selectable(selected,enabled=enabled,role=Role.Checkbox,onClick=onToggle),verticalAlignment=Alignment.CenterVertically){Checkbox(selected,onCheckedChange=null,enabled=enabled);Spacer(Modifier.width(12.dp));Text(label,Modifier.weight(1f))}
}
@Composable private fun PlannerSetup(ar:Boolean,data:DemoData,initial:JSONObject,hasSaved:Boolean,busy:Boolean,failed:Boolean,calculate:(String)->Unit){
    var budget by rememberSaveable{mutableStateOf(if(hasSaved)Rules.money(initial.getLong("budgetPiasters")) else "")}
    var people by rememberSaveable{mutableStateOf(initial.getInt("people"))}
    var equipment by rememberSaveable{mutableStateOf(initial.strings("equipment").joinToString(","))}
    var allergies by rememberSaveable{mutableStateOf(initial.strings("allergies").joinToString(","))}
    var dislikes by rememberSaveable{mutableStateOf(initial.strings("dislikes").joinToString(","))}
    var slots by rememberSaveable{mutableStateOf(initial.array("slots").joinToString(","){it.getString("date")+":"+it.getString("meal")})}
    var pantry by rememberSaveable{mutableStateOf(if(hasSaved)JSONArray(initial.array("pantry")).toString() else "[]")}
    var split by rememberSaveable{mutableStateOf(initial.optBoolean("allowTwoStores",true))}
    var demoPrices by rememberSaveable{mutableStateOf(!hasSaved||initial.array("stores").isNotEmpty())}
    var showRestrictions by rememberSaveable{mutableStateOf(false)}
    var showPantry by rememberSaveable{mutableStateOf(false)}
    var addIngredient by rememberSaveable{mutableStateOf("rice")}
    var pantryAmount by rememberSaveable{mutableStateOf("")}
    var expires by rememberSaveable{mutableStateOf("2026-12-27")}
    var addingError by rememberSaveable{mutableStateOf(false)}
    var pickIngredient by rememberSaveable{mutableStateOf(false)}
    fun values(s:String)=s.split(',').filter{it.isNotBlank()}.toSet()
    fun toggle(s:String,id:String)=(values(s).let{if(id in it)it-id else it+id}).sorted().joinToString(",")
    val piasters=PlannerInputRules.budget(budget)
    val chosen=values(slots)
    var dayCount by rememberSaveable{mutableStateOf(if(!hasSaved)7 else maxOf(1,initial.array("slots").maxOfOrNull{PlannerInputRules.days.indexOf(it.getString("date"))+1}?:1))}
    val canReduce=dayCount>1&&chosen.none{it.startsWith(PlannerInputRules.days[dayCount-1]+":")}
    val pantryLots=JSONArray(pantry)
    Title(t(ar,"ظبّط ميزانية أكلك","Set your food budget"))
    Text(t(ar,"الحساب بيستخدم 7 وصفات مسعّرة بأرقام تجريبية. ${data.recipes.size} وصفة في الدفتر مش كلها مسعّرة لسه.","Calculation uses 7 recipes with fictional offers. The ${data.recipes.size}-recipe notebook is not fully priced."),fontSize=14.sp,lineHeight=21.sp)
    Heading(t(ar,"1. معاك كام؟","1. Your budget"))
    OutlinedTextField(budget,{budget=it.take(16)},label={Text(t(ar,"الميزانية بالجنيه","Budget in EGP"))},singleLine=true,keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Decimal),modifier=Modifier.fillMaxWidth(),isError=budget.isNotBlank()&&piasters==null)
    if(budget.isNotBlank()&&piasters==null)Text(t(ar,"اكتب مبلغ من 0 لحد 1,000,000 برقمين بعد العلامة العشرية بالكتير.","Enter 0 to 1,000,000 with at most two decimal places."),color=MaterialTheme.colorScheme.error,fontSize=13.sp)
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text(t(ar,"عدد الناس","People"),Modifier.weight(1f),fontWeight=FontWeight.SemiBold);OutlinedButton(onClick={people--},enabled=people>1,modifier=Modifier.heightIn(min=48.dp)){Text("−")};Text(people.toString(),Modifier.padding(12.dp),fontSize=22.sp,fontWeight=FontWeight.Bold);OutlinedButton(onClick={people++},enabled=people<12,modifier=Modifier.heightIn(min=48.dp)){Text("+")}}
    HorizontalDivider()
    Heading(t(ar,"2. الوجبات اللي محتاجها","2. Meals you need"))
    Text(t(ar,"اختار من يوم لـ 7 أيام، لحد 3 وجبات يومياً. الخطط الكبيرة بحث محدود؛ مش بنضمن إنها أرخص خطة ممكنة.","Choose 1–7 days, up to 3 meals per day. Larger plans use bounded search, not a guaranteed cheapest plan."),fontSize=13.sp)
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text(t(ar,"عدد الأيام","Days"),Modifier.weight(1f));OutlinedButton(onClick={dayCount--},enabled=canReduce){Text("−")};Text(dayCount.toString(),Modifier.padding(12.dp),fontSize=21.sp);OutlinedButton(onClick={dayCount++},enabled=dayCount<7){Text("+")}}
    if(dayCount>1&&!canReduce)Text(t(ar,"لو هتقلل الأيام، شيل وجبات آخر يوم بنفسك الأول.","To reduce days, first deselect meals on the final day."),fontSize=12.sp)
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){Text(t(ar,"المختار: ${chosen.size}/${dayCount*3} وجبات","Selected: ${chosen.size}/${dayCount*3} meals"),Modifier.weight(1f),fontWeight=FontWeight.SemiBold);TextButton(onClick={slots=PlannerInputRules.days.take(dayCount).flatMap{d->listOf("breakfast","lunch","dinner").map{"$d:$it"}}.joinToString(",")}){Text(t(ar,"اختيار الكل","All"))};TextButton(onClick={slots=""}){Text(t(ar,"مسح","Clear"))}}
    for(day in PlannerInputRules.days.take(dayCount)){
        Text(date(ar,day),fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
        Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.spacedBy(6.dp)){
            for(m in listOf("breakfast","lunch","dinner")){val key="$day:$m";FilterChip(selected=key in chosen,onClick={slots=toggle(slots,key)},label={Text(meal(ar,m))},modifier=Modifier.weight(1f).heightIn(min=48.dp))}
        }
    }
    HorizontalDivider()
    Heading(t(ar,"3. عندك إيه في المطبخ؟","3. Your kitchen"))
    for(id in listOf("stove","oven","fridge"))EquipmentChoice(ar,data,id,id in values(equipment)){equipment=toggle(equipment,id)}
    Text(t(ar,"التلاجة بتسمح بفائض افتراضي في الحساب فقط، مش ضمانة سلامة أكل.","Refrigeration permits simulated leftovers only, not a food-safety guarantee."),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
    HorizontalDivider()
    TextButton(onClick={showRestrictions=!showRestrictions},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t(ar,"4. الحساسية والأكل اللي مش بتحبه","4. Allergies and dislikes")+" · "+(values(allergies).size+values(dislikes).size))}
    if(showRestrictions){
        Text(t(ar,"الحساسية: بنستبعد حتى المكونات غير المعروفة. مش ضمانة أمان للحساسية.","Allergies exclude unknown declarations too. Not a safety guarantee."),fontSize=13.sp,color=MaterialTheme.colorScheme.error)
        for(id in listOf("fava","wheat","gluten","egg","milk","sesame","fish","peanut","soy","tree_nut","shellfish","mustard","celery","sulfites","lupin"))CheckRow(allergy(ar,id),id in values(allergies)){allergies=toggle(allergies,id)}
        Heading(t(ar,"مش بتحب إيه؟","What do you dislike?"))
        for((id,item) in data.fixtureIngredients)CheckRow(item.label(ar),id in values(dislikes)){dislikes=toggle(dislikes,id)}
    }
    TextButton(onClick={showPantry=!showPantry},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t(ar,"5. الموجود عندك","5. Pantry")+" · "+pantryLots.length())}
    if(showPantry){
        Text(t(ar,"دخل كمية حقيقية أو خيالية للتجربة. تاريخ الصلاحية في الأسبوع التجريبي.","Enter an amount for this calculation. Expiry uses the fictional week."),fontSize=13.sp)
        for(i in 0 until pantryLots.length()){val o=pantryLots.getJSONObject(i);val name=data.fixtureIngredients.getValue(o.getString("ingredient")).label(ar);Row(verticalAlignment=Alignment.CenterVertically){Column(Modifier.weight(1f)){Text(name);Text(o.getString("amount")+" "+unit(ar,o.getString("unit"))+" · "+o.getString("expiresOn"),fontSize=13.sp)};TextButton(onClick={val copy=JSONArray(pantry);copy.remove(i);pantry=copy.toString()},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"حذف","Remove"))}}}
        Box{OutlinedButton(onClick={pickIngredient=true},modifier=Modifier.fillMaxWidth()){Text(data.fixtureIngredients.getValue(addIngredient).label(ar))};DropdownMenu(expanded=pickIngredient,onDismissRequest={pickIngredient=false}){data.fixtureIngredients.forEach{(id,item)->DropdownMenuItem(text={Text(item.label(ar))},onClick={addIngredient=id;pickIngredient=false})}}}
        val canonical=data.fixtureIngredients.getValue(addIngredient).getString("unit")
        OutlinedTextField(pantryAmount,{pantryAmount=it.take(10)},label={Text(t(ar,"الكمية","Amount")+" ("+unit(ar,canonical)+")")},keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Number),modifier=Modifier.fillMaxWidth(),singleLine=true,isError=addingError)
        for(day in PlannerInputRules.days)CheckRow(t(ar,"صالح لحد ","Expires on ")+date(ar,day),expires==day){expires=day}
        OutlinedButton(onClick={val n=PlannerInputRules.decimalText(pantryAmount).toLongOrNull();if(n==null||n !in 1..1_000_000||pantryLots.length()>=12){addingError=true}else{val copy=JSONArray(pantry);copy.put(JSONObject().put("ingredient",addIngredient).put("amount",n).put("unit",canonical).put("expiresOn",expires));pantry=copy.toString();pantryAmount="";addingError=false}},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t(ar,"أضف للمخزون","Add to pantry"))}
    }
    HorizontalDivider()
    Heading(t(ar,"6. الأسعار","6. Price assumptions"))
    CheckRow(t(ar,"استخدم أسعار المتاجر الخيالية للتجربة","Use fictional store prices"),demoPrices){demoPrices=!demoPrices}
    if(demoPrices)CheckRow(t(ar,"اسمح بالمقارنة بين متجرين خياليين","Allow two fictional stores"),split){split=!split}
    else Text(t(ar,"بدون أسعار، التكلفة مش هتتحول لصفر. لو المخزون مكفي، الحساب ممكن يطلع بدون مشتريات.","Missing prices never become zero. A fully stocked pantry may need no purchases."),fontSize=13.sp)
    if(addingError)Text(t(ar,"راجع الكمية أو الاختيارات قبل الحساب.","Review the amount or selections before calculating."),color=MaterialTheme.colorScheme.error)
    if(failed)Text(t(ar,"الحساب ماكملش. المدخلات محفوظة في الصفحة، حاول تاني.","Calculation failed. Your form stays here; try again."),color=MaterialTheme.colorScheme.error)
    if(chosen.isEmpty())Text(t(ar,"اختار وجبة واحدة على الأقل.","Select at least one meal."),color=MaterialTheme.colorScheme.error)
    Button(enabled=!busy&&piasters!=null&&chosen.isNotEmpty(),onClick={
        runCatching{PlannerInputRules.build(data.scenarios.getValue("base").getJSONObject("input").toString(),budget,people,chosen,values(equipment),values(allergies),values(dislikes),pantry,split,demoPrices)}.onSuccess{calculate(it)}.onFailure{addingError=true}
    },modifier=Modifier.fillMaxWidth().heightIn(min=52.dp),shape=RoundedCornerShape(8.dp)){
        if(busy){CircularProgressIndicator(Modifier.size(20.dp),strokeWidth=2.dp);Spacer(Modifier.width(10.dp))}
        Text(if(busy)t(ar,"بنحسب كل الوجبات…","Calculating all meals…")else t(ar,"احسب خطتي","Calculate my plan"))
    }
}
@Composable private fun Plan(ar:Boolean,result:JSONObject,data:DemoData,shopping:()->Unit,edit:()->Unit,recipe:(String)->Unit){
    val status=result.getString("status")
    val classification=result.getString("classification")
    val budget=result.getLong("budgetPiasters")
    val best=result.optJSONObject("best")
    val provenTotal=result.longOrNull("minimumFeasiblePiasters")
    val bounded=status=="search_limited"
    val total=if(bounded)best?.longOrNull("totalPiasters") else provenTotal
    val slots=result.array("requestedSlots")
    val plan=best?.array("plan")?:emptyList()
    Title(t(ar,"الأسبوع ده","This week"))
    PriceSourceCard(ar,result)
    Surface(color=if(status=="within_budget")Olive else MaterialTheme.colorScheme.surfaceVariant,contentColor=if(status=="within_budget")Cream else MaterialTheme.colorScheme.onSurface,shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(18.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(when(status){"within_budget"->t(ar,"داخل الميزانية","Within budget");"over_budget"->t(ar,"الميزانية مش كفاية","Over budget");"no_feasible_menu"->t(ar,"مفيش وجبات مناسبة للقيود","No eligible meals");"search_limited"->if(classification=="feasible")t(ar,"لقينا خطة كاملة جوه الميزانية","Found a complete plan within budget")else t(ar,"لم نثبت خطة ضمن الميزانية","No proven plan within budget");else->t(ar,"لسه التكلفة مش معروفة","Cost unavailable")},fontWeight=FontWeight.Bold,color=if(status=="over_budget")MaterialTheme.colorScheme.error else LocalContentColor.current)
            Amount(total,ar)
            if(bounded)Text(t(ar,"تكلفة الخطة اللي لقيناها، مش أقل تكلفة مؤكدة.","Candidate plan cost, not a proven minimum."),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
            if(classification=="infeasible"&&status!="over_budget")Text(t(ar,"القيود الحالية مش بتسمح بخطة كاملة.","Current constraints cannot produce a complete plan."),color=MaterialTheme.colorScheme.error)
            if(classification=="not_computable")Text(t(ar,"مفيش تكلفة مؤكدة للحالة دي.","No proven total for these inputs."),color=MaterialTheme.colorScheme.onSurfaceVariant)
            Text(t(ar,"ميزانيتك ${money(ar,budget)}","Budget: ${money(ar,budget)}"),fontSize=14.sp)
            if(total!=null){
                val gap=Rules.gap(budget,total)!!
                Text(if(gap>0)if(bounded)t(ar,"الخطة دي أعلى بـ ${money(ar,gap)}","This candidate is over by ${money(ar,gap)}")else t(ar,"ناقصك ${money(ar,gap)}","Short by ${money(ar,gap)}") else t(ar,"فاضل ${money(ar,Rules.remaining(budget,total))}","Remaining ${money(ar,Rules.remaining(budget,total))}"),fontWeight=FontWeight.SemiBold)
                Rules.progress(budget,total)?.let{p->Row(Modifier.fillMaxWidth().height(6.dp).background(if(status=="within_budget")Cream.copy(alpha=.22f) else MaterialTheme.colorScheme.outline)){Box(Modifier.fillMaxHeight().fillMaxWidth(p).background(if(status=="within_budget")Cream else MaterialTheme.colorScheme.error))}}
                Text(t(ar,"${plan.size}/${slots.size} وجبات في المثال","${plan.size}/${slots.size} meals in demo"))
            }else Text(t(ar,"${slots.size} وجبات مطلوبة؛ مفيش سلة مسعّرة كاملة. السعر المفقود مش صفر.","${slots.size} requested meals; no priced basket. Missing prices are not zero."))
        }
    }
    Primary(t(ar,"قائمة الشرا","Shopping list"),shopping)
    TextButton(onClick=edit,modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"عدّل الميزانية والوجبات","Edit budget and meals"))}
    val diagnostics=result.getJSONObject("diagnostics")
    diagnostics.array("missingSlots").forEach{slot->Text(t(ar,"مفيش وصفة مناسبة: ","No eligible recipe: ")+date(ar,slot.getString("date"))+" · "+meal(ar,slot.getString("meal")),color=MaterialTheme.colorScheme.error)}
    if(diagnostics.strings("missingIngredients").isNotEmpty())Text(t(ar,"مكونات مش متاحة بسعر/مخزون كافي: ","Missing or insufficient offers: ")+diagnostics.strings("missingIngredients").map{data.fixtureIngredients[it]?.label(ar)?:it}.joinToString("، "),fontSize=13.sp)
    Text(t(ar,"ما تغيّرش حساسية الأكل عشان الميزانية؛ راجع المعدات أو عدد الوجبات.","Never relax allergy restrictions for budget. Review equipment or meal selection."),fontSize=13.sp)
    Heading(t(ar,"دفتر الأسبوع","Week notebook"))
    if(plan.isEmpty())Text(t(ar,"مش هنختلق خطة بسعر مجهول أو نشيل وجبة طلبتها.","No fabricated priced plan or silently omitted meal."))
    else plan.groupBy{it.getString("date")}.forEach{(day,rows)->
        Text(date(ar,day),fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
        rows.forEach{r->val id=r.getString("recipe");Line(data.legacy.getValue(id).label(ar),t(ar,"${r.getInt("servings")} حصة","${r.getInt("servings")} servings"),meal(ar,r.getString("meal"))+(if(r.getInt("reusedServings")>0)t(ar," · فائض افتراضي فقط، مش تأكيد سلامة"," · simulated reuse only, not food-safety advice")else "")){recipe(id)}}
    }
    Text(t(ar,"أسعار تجريبية بتاريخ ${result.getString("asOf")}؛ مش أسعار متجر حقيقية.","Fictional prices dated ${result.getString("asOf")}; not real retailer prices."),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
}
@Composable private fun PriceSourceCard(ar:Boolean,result:JSONObject){
    val best=result.optJSONObject("best")
    val evidence=NativePriceEvidence.evaluate(best?.longOrNull("totalPiasters"),best?.array("carts")?.size,result.optString("asOf"))
    val label=when(evidence.mode){
        NativePriceMode.FICTIONAL->t(ar,"أسعار تجريبية فقط","Fictional prices only")
        NativePriceMode.PANTRY_ONLY->t(ar,"مفيش مشتريات مطلوبة","No purchases required")
        NativePriceMode.MISSING->t(ar,"مفيش تكلفة كاملة مؤكدة","No confirmed complete cost")
    }
    val detail=when(evidence.mode){
        NativePriceMode.FICTIONAL->t(ar,"الأرقام اللي تحت مبنية على بيانات تدريبية، مش سعر محل أو تقدير السوق الحالي.","Amounts below use fictional fixtures, not a store quote or current market estimate.")
        NativePriceMode.PANTRY_ONLY->t(ar,"الصفر هنا معناه إن المخزون اللي دخلته كفاية في الحساب، مش إن الأسعار صفر.","Zero means the entered pantry covers this calculation, not that goods are free.")
        NativePriceMode.MISSING->t(ar,"لو البيانات ناقصة أو مفيش سلة مناسبة، مش هنحوّل السعر المجهول لصفر.","If data are missing or no basket qualifies, unknown prices are not converted to zero.")
    }
    Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)){
            Text(t(ar,"مصدر الأسعار","Price source"),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
            Text(label,fontSize=18.sp,fontWeight=FontWeight.SemiBold)
            Text(detail,fontSize=14.sp,lineHeight=20.sp)
            evidence.fixtureDate?.let{d->Text(t(ar,"تاريخ بيانات المثال: $d (مش تحديث سوق)","Fixture date: $d (not a market update)"),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)}
            Text(t(ar,"آخر تحقق من أسعار متجر حقيقية: غير متاح","Last verified real retailer prices: unavailable"),fontSize=13.sp,fontWeight=FontWeight.Medium,color=MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
@Composable private fun Shopping(ar:Boolean,result:JSONObject,data:DemoData,selected:Set<String>,remainingOnly:Boolean,onSelected:(Set<String>)->Unit,onRemaining:(Boolean)->Unit){
    Title(t(ar,"هتشتري إيه؟","Shopping receipt"))
    PriceSourceCard(ar,result)
    val best=result.optJSONObject("best")
    if(best==null){Text(t(ar,"مفيش سلة مؤكدة كاملة. راجع الاختيارات والأسعار والتوافر.","No proven complete basket; review choices, prices and availability."),color=MaterialTheme.colorScheme.error);return}
    if(result.getString("status")=="search_limited")Banner(t(ar,"سلة الخطة اللي لقيناها؛ مش أقل سلة مؤكدة.","Basket for the candidate found; not a proven minimum."))
    val cmp=best.getJSONObject("comparison")
    Line(t(ar,"متجر واحد (مثال)","One store (demo)"),money(ar,cmp.longOrNull("singlePiasters")))
    Line(t(ar,"متجرين (مثال)","Two stores (demo)"),money(ar,cmp.longOrNull("twoStorePiasters")))
    val carts=best.array("carts")
    val keys=carts.flatMap{cart->cart.array("lines").map{ShoppingChecklist.key(cart.getString("store"),it.getString("ingredient"))}}.toSet()
    val checklist=ShoppingChecklist(keys,selected,remainingOnly)
    val context=LocalContext.current
    var shareFailed by remember{mutableStateOf(false)}
    fun shareList(onlyRemaining:Boolean){
        val groups=carts.map{cart->
            val store=cart.getString("store")
            ShoppingShareGroup(t(ar,"متجر افتراضي ","Fictional store ")+store.takeLast(1).uppercase(),cart.array("lines").map{l->
                val id=l.getString("ingredient")
                ShoppingShareLine(data.fixtureIngredients.getValue(id).label(ar),unit(ar,l.getString("unit")),l.getInt("need"),l.getInt("packs"),l.getInt("packAmount"),l.getInt("unused"),checklist.isChecked(ShoppingChecklist.key(store,id)))
            })
        }
        val text=ShoppingShareText.build(ar,result.getString("asOf"),groups,onlyRemaining)
        if(text==null)return
        shareFailed=runCatching{
            val send=Intent(Intent.ACTION_SEND).apply{type="text/plain";putExtra(Intent.EXTRA_TEXT,text)}
            context.startActivity(Intent.createChooser(send,t(ar,"مشاركة قائمة الشرا","Share shopping list")))
        }.isFailure
    }
    if(keys.isNotEmpty()){
        Surface(color=MaterialTheme.colorScheme.surface,shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()){
            Column(Modifier.padding(16.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
                Text(t(ar,"قائمة الشرا","Shopping checklist"),fontWeight=FontWeight.SemiBold,fontSize=18.sp)
                Text(t(ar,"علّمت ${checklist.checkedCount} من ${checklist.total} بنود","Ticked ${checklist.checkedCount} of ${checklist.total} items"),fontSize=16.sp)
                LinearProgressIndicator(progress={checklist.progress},modifier=Modifier.fillMaxWidth().height(6.dp))
                Row(Modifier.fillMaxWidth().heightIn(min=48.dp).toggleable(value=remainingOnly,role=Role.Checkbox,onValueChange=onRemaining),verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=remainingOnly,onCheckedChange=null,modifier=Modifier.padding(end=12.dp));Text(t(ar,"اللي لسه ما اتعلّمش بس","Only unticked items"),Modifier.weight(1f))
                }
                if(checklist.checkedCount>0)TextButton(onClick={onSelected(emptySet())},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"امسح التعليم","Clear ticks"))}
                if(checklist.allChecked)Text(t(ar,"علّمت على كل البنود.","All items ticked."),color=MaterialTheme.colorScheme.primary,fontWeight=FontWeight.Medium)
                Text(t(ar,"التعليم للتنظيم فقط ومش بيغيّر تكلفة المثال.","Checkmarks are for organization only and do not change the demo total."),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
                OutlinedButton(onClick={shareList(false)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t(ar,"مشاركة القائمة كاملة","Share full list"))}
                if(checklist.checkedCount>0&&!checklist.allChecked)OutlinedButton(onClick={shareList(true)},modifier=Modifier.fillMaxWidth().heightIn(min=48.dp)){Text(t(ar,"مشاركة البنود اللي لسه ناقصة","Share remaining items"))}
                if(shareFailed)Text(t(ar,"مقدرناش نفتح المشاركة. جرّب تاني.","Could not open sharing. Try again."),color=MaterialTheme.colorScheme.error,fontSize=13.sp)
                Text(t(ar,"المشاركة بالكميات فقط، من غير أسعار أو بيانات حساب.","Shares quantities only, not prices or account data."),fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }else Text(t(ar,"مفيش مشتريات مطلوبة في الخطة دي.","No purchases are required for this plan."),color=MaterialTheme.colorScheme.primary)
    carts.forEach{cart->
        Heading(t(ar,"متجر افتراضي ","Fictional store ")+cart.getString("store").takeLast(1).uppercase())
        cart.array("lines").forEach{l->
            val key=ShoppingChecklist.key(cart.getString("store"),l.getString("ingredient"))
            if(checklist.visible(key)){
                val label=data.fixtureIngredients.getValue(l.getString("ingredient")).label(ar);val u=unit(ar,l.getString("unit"));val need=l.getInt("need");val pack=l.getInt("packAmount");val q=l.getInt("packs");val extra=l.getInt("unused")
                Row(Modifier.fillMaxWidth().heightIn(min=56.dp).toggleable(value=checklist.isChecked(key),role=Role.Checkbox,onValueChange={onSelected(checklist.withChecked(key,it))}),verticalAlignment=Alignment.CenterVertically){
                    Checkbox(checked=checklist.isChecked(key),onCheckedChange=null,modifier=Modifier.padding(end=12.dp))
                    Column(Modifier.weight(1f)){Line(label,money(ar,l.getLong("costPiasters"))+" · "+t(ar,"مثال","demo"),t(ar,"محتاج $need $u · هتشتري $q × $pack $u · هيفضل $extra $u","Need $need $u · Buy $q × $pack $u · Left $extra $u"))}
                }
            }
        }
        Line(t(ar,"المشتريات","Items"),money(ar,cart.getLong("subtotalPiasters")));Line(t(ar,"التوصيل","Delivery"),money(ar,cart.getLong("deliveryPiasters")))
        Text(t(ar,"الحد الأدنى ${money(ar,cart.getLong("minimumPiasters"))}، مش بند تكلفة","Minimum ${money(ar,cart.getLong("minimumPiasters"))} is not a charge"),fontSize=13.sp)
    }
    Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp)){Text(t(ar,"إجمالي الدفع (مثال)","Checkout total (demo)"));Amount(best.getLong("totalPiasters"),ar,32)}}
    Text(t(ar,"مفيش طلب شراء أو تحويل سلة لمتجر.","No real order or cart handoff."),fontSize=13.sp)
}
@Composable private fun Pantry(ar:Boolean,input:JSONObject,result:JSONObject,data:DemoData){
    Title(t(ar,"الموجود عندك","Pantry"))
    Text(t(ar,"المخزون اللي دخلته للحساب التجريبي. تقدر تعدّله وتعيد الحساب.","Pantry you entered for this calculation. Edit it and recalculate."))
    input.array("pantry").forEach{r->Line(data.fixtureIngredients.getValue(r.getString("ingredient")).label(ar),"${r.getInt("amount")} ${unit(ar,r.getString("unit"))}",t(ar,"تاريخ تجريبي ${r.getString("expiresOn")}","Fictional date ${r.getString("expiresOn")}"))}
    Heading(t(ar,"اللي اتخصم في الحساب","Used in calculation"))
    val used=result.optJSONObject("best")?.array("pantryUsed")?:emptyList()
    if(used.isEmpty())Text(t(ar,"مفيش خصم مؤكد في النتيجة.","No confirmed deduction in this result."))
    used.forEach{r->Line(data.fixtureIngredients.getValue(r.getString("ingredient")).label(ar),"${r.getInt("amount")} ${unit(ar,r.getString("unit"))}")}
    Banner(t(ar,"الوقت أو التلاجة لوحدهم مش دليل على سلامة الأكل.","Dates or refrigeration alone do not verify food safety."))
}
@Composable private fun Recipe(ar:Boolean,id:String,from:String,data:DemoData){
    val r=if(from=="plan")data.legacy[id] else data.recipes.firstOrNull{it.getString("id")==id}
    val ig=if(from=="plan")data.fixtureIngredients else data.catalogIngredients
    if(r==null){Title(t(ar,"الوصفة مش متاحة","Recipe unavailable"));return}
    Title(r.label(ar))
    Text(t(ar,"${r.getInt("servings")} حصص تخطيطية","${r.getInt("servings")} planned servings"))
    Banner(t(ar,"وصفة تجريبية مش مراجعة في المطبخ. مفيش تغذية أو أسعار مؤكدة.","Draft recipe, not kitchen-tested. No verified nutrition or prices."))
    if(from=="recipes")data.recipePhoto(id)?.let{RepresentativePhoto(it,ar)}
    if(r.optString("recipeRole")=="light")Text(t(ar,"خفيفة، مش وجبة كاملة","Light; not a complete meal"))
    Heading(t(ar,"المكونات","Ingredients"))
    r.array("items").forEach{i->val item=ig.getValue(i.getString("ingredient"));Line(item.label(ar),"${i.getInt("amount")} ${unit(ar,i.getString("unit"))}")}
    val steps=r.optJSONObject("steps")
    if(steps!=null){Heading(t(ar,"الطريقة","Method"));steps.strings(if(ar)"ar" else "en").forEachIndexed{n,s->Text("${n+1}. $s",fontSize=16.sp,lineHeight=25.sp)};val known=r.strings("knownAllergens");if(known.isNotEmpty())Text(t(ar,"حساسيات المكونات المعروفة: ","Known allergens: ")+known.joinToString(", "){allergy(ar,it)})}
    else Text(t(ar,"الطريقة مش موجودة في عينة الأسعار. افتح دفتر الوصفات من الشريط.","Cooking method is not included in the priced fixture. See the recipe notebook."))
    Text(t(ar,"راجع الملصق الفعلي والتلوث المتبادل، دي مش ضمانة أمان للحساسية.","Check actual ingredient labels and cross-contact; this is not an allergy-safety guarantee."),fontSize=13.sp,color=MaterialTheme.colorScheme.error)
}

@Composable private fun RepresentativePhoto(asset:JSONObject,ar:Boolean){
    val context=LocalContext.current
    val id=asset.getString("id")
    val bitmap=remember(id,context){runCatching{context.assets.open("photos/$id.webp").use{BitmapFactory.decodeStream(it)?.asImageBitmap()}}.getOrNull()}
    if(bitmap!=null){
        Image(bitmap,contentDescription=asset.getString(if(ar)"altAr" else "altEn"),modifier=Modifier.fillMaxWidth().height(176.dp),contentScale=ContentScale.Fit)
        Text(t(ar,"صورة توضيحية حقيقية، مش نتيجة الوصفة بالظبط.","Real representative photo, not the exact finished recipe."),fontSize=13.sp,lineHeight=19.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
        var credits by rememberSaveable(id){mutableStateOf(false)}
        TextButton(onClick={credits=!credits},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"حقوق الصورة ومصدرها","Photo credit and source"))}
        if(credits)SelectionContainer{Column(verticalArrangement=Arrangement.spacedBy(4.dp)){Text(asset.getString("author")+" · "+asset.getString("license"),fontSize=13.sp);Text(asset.getString("sourcePage"),fontSize=12.sp);Text(asset.getString("licenseUrl"),fontSize=12.sp);Text(asset.getString("modifications"),fontSize=12.sp)}}
    }
}
