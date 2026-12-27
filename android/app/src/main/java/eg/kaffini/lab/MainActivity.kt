package eg.kaffini.lab

import android.os.Bundle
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
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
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
private fun date(ar:Boolean,iso:String):String=when(iso){"2026-12-26"->t(ar,"السبت 26 ديسمبر","Sat 26 December");"2026-12-27"->t(ar,"الأحد 27 ديسمبر","Sun 27 December");else->iso}
private fun money(ar:Boolean,p:Long?)=if(p==null)"—" else Rules.money(p)+" "+t(ar,"ج.م","EGP")
private fun allergy(ar:Boolean,k:String)=if(!ar)k else when(k){"milk"->"لبن";"egg"->"بيض";"wheat"->"قمح";"gluten"->"جلوتين";"sesame"->"سمسم";"fish"->"سمك";"fava"->"فول";else->k}

class MainActivity:ComponentActivity(){
    override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState)
        val data=runCatching{DemoData(this)}.getOrNull()
        setContent { if(data==null)MaterialTheme(colorScheme=Light){Box(Modifier.fillMaxSize().background(Cream).safeDrawingPadding().padding(24.dp),contentAlignment=Alignment.Center){Text("بيانات التجربة مش متاحة · Demo data unavailable")}} else Kaffini(data) }
    }
}
@Composable private fun Kaffini(data:DemoData){
    var ar by rememberSaveable{mutableStateOf(true)}
    var dark by rememberSaveable{mutableStateOf(false)}
    var route by rememberSaveable{mutableStateOf("start")}
    var scenario by rememberSaveable{mutableStateOf("base")}
    var recipeId by rememberSaveable{mutableStateOf("")}
    var recipeFrom by rememberSaveable{mutableStateOf("plan")}
    var query by rememberSaveable{mutableStateOf("")}
    val selected=data.scenarios.getValue(scenario)
    val result=selected.getJSONObject("result")
    val input=selected.getJSONObject("input")
    BackHandler(enabled=route!="start"){route=if(route=="recipe")recipeFrom else if(route=="plan")"start" else "plan"}
    MaterialTheme(colorScheme=if(dark)Dark else Light){
        CompositionLocalProvider(LocalLayoutDirection provides if(ar)LayoutDirection.Rtl else LayoutDirection.Ltr){
            Column(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding()){
                Row(Modifier.fillMaxWidth().heightIn(min=60.dp).padding(horizontal=12.dp),verticalAlignment=Alignment.CenterVertically){
                    if(route=="recipe")TextButton(onClick={route=recipeFrom},modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"رجوع","Back"))}
                    else Row(verticalAlignment=Alignment.CenterVertically){Image(painterResource(if(dark)R.drawable.kaffini_mark_dark else R.drawable.kaffini_mark_light),contentDescription=null,modifier=Modifier.size(34.dp));Spacer(Modifier.width(7.dp));Text(t(ar,"كفّيني","Kaffini"),fontSize=24.sp,fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)}
                    Spacer(Modifier.weight(1f))
                    TextButton(onClick={ar=!ar},modifier=Modifier.heightIn(min=48.dp)){Text(if(ar)"EN" else "ع")}
                    TextButton(onClick={dark=!dark},modifier=Modifier.heightIn(min=48.dp)){Text(if(dark)t(ar,"فاتح","Light")else t(ar,"داكن","Dark"))}
                }
                Banner(t(ar,"معاينة داخلية · أمثلة أسعار ومخزون خيالية","Internal preview · fictional prices and stock"))
                if(route=="recipes"){
                    val filtered=remember(query,data){data.recipes.filter{r->query.isBlank()||r.label(true).contains(query.trim(),ignoreCase=true)||r.label(false).contains(query.trim(),ignoreCase=true)}}
                    Column(Modifier.weight(1f).fillMaxWidth().padding(16.dp)){
                        Title(t(ar,"دفتر الوصفات","Recipe notebook"))
                        Text(t(ar,"158 وصفة تجريبية مش مراجعة في المطبخ. مفيش أسعار أو تغذية مؤكدة.","158 draft recipes, not kitchen-tested. No verified prices or nutrition."),fontSize=13.sp,lineHeight=19.sp)
                        OutlinedTextField(query,{query=it},modifier=Modifier.fillMaxWidth().padding(vertical=12.dp),label={Text(t(ar,"ابحث باسم الأكلة","Find a recipe"))},singleLine=true)
                        Text(t(ar,"${filtered.size} من 158","${filtered.size} of 158"),fontSize=12.sp)
                        LazyColumn(Modifier.weight(1f)){
                            items(filtered,key={it.getString("id")}){r->Line(r.label(ar),t(ar,"${r.getInt("servings")} حصة","${r.getInt("servings")} servings"),if(r.optString("recipeRole")=="light")t(ar,"خفيفة، مش وجبة كاملة","Light; not a complete meal")else null){recipeId=r.getString("id");recipeFrom="recipes";route="recipe"}}
                        }
                    }
                } else key(route,scenario,recipeId){
                    Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=16.dp),verticalArrangement=Arrangement.spacedBy(16.dp)){
                        when(route){
                            "start"->Intro(ar,scenario,{scenario=it},{route="plan"})
                            "plan"->Plan(ar,result,data,{route="shopping"},{route="start"},{recipeId=it;recipeFrom="plan";route="recipe"})
                            "shopping"->Shopping(ar,result,data)
                            "pantry"->Pantry(ar,input,result,data)
                            "recipe"->Recipe(ar,recipeId,recipeFrom,data)
                            "settings"->{Title(t(ar,"الإعدادات","Settings"));Line(t(ar,"اللغة","Language"),if(ar)"العربية" else "English"){ar=!ar};Line(t(ar,"المظهر","Appearance"),if(dark)t(ar,"داكن","Dark")else t(ar,"فاتح","Light")){dark=!dark};Line(t(ar,"اختيار حالة تجريبية","Demo scenario"),t(ar,"تغيير","Change")){route="start"};Text(t(ar,"النسخة دي قراءة فقط من مخرجات محرك الويب المحفوظة. مفيش نت أو شراء أو تعديل للميزانية أو مخزون حقيقي.","Read-only saved web solver output. No network, checkout, budget editing or real pantry."),color=MaterialTheme.colorScheme.onSurfaceVariant)}
                        }
                    }
                }
                if(route!="start"&&route!="recipe") Rail(ar,route){route=it}
            }
        }
    }
}
@Composable private fun Banner(text:String){Text(text,modifier=Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal=16.dp,vertical=9.dp),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant,fontWeight=FontWeight.Medium)}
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
                Spacer(Modifier.height(5.dp));Text(label,fontSize=12.sp,lineHeight=16.sp,fontWeight=if(active)FontWeight.Bold else FontWeight.Normal,color=if(active)MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}
@Composable private fun Intro(ar:Boolean,scenario:String,choose:(String)->Unit,open:()->Unit){
    Title(t(ar,"أكل الأسبوع على قد اللي معاك","A week of meals within your means"))
    Text(t(ar,"اختار حالة جاهزة من محرك الويب. دي معاينة لشكل Android؛ الحساب وتعديل الميزانية مش متاحين لسه.","Choose a saved web solver case. This Android preview cannot recalculate or edit a budget yet."),fontSize=16.sp,lineHeight=24.sp)
    listOf(Triple("base",t(ar,"4 وجبات · 180 ج.م","4 meals · 180 EGP"),t(ar,"خطة كاملة بـ158 ج.م (مثال)","Complete plan for 158 EGP (fictional)")),Triple("gap",t(ar,"ميزانية 1 ج.م","1 EGP budget"),t(ar,"حالة عجز","Budget gap")),Triple("unknown",t(ar,"أسعار مش متاحة","Missing prices"),t(ar,"التكلفة غير قابلة للحساب","Cost not computable"))).forEach{(id,label,note)->
        Row(Modifier.fillMaxWidth().heightIn(min=72.dp).selectable(selected=scenario==id,role=Role.RadioButton,onClick={choose(id)}),verticalAlignment=Alignment.CenterVertically){RadioButton(selected=scenario==id,onClick=null);Spacer(Modifier.width(12.dp));Column(Modifier.weight(1f)){Text(label,fontWeight=FontWeight.SemiBold);Text(note,fontSize=13.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)}};HorizontalDivider(color=MaterialTheme.colorScheme.outline)
    }
    Primary(t(ar,"افتح الخطة التجريبية","Open demo plan"),open)
}
@Composable private fun Plan(ar:Boolean,result:JSONObject,data:DemoData,shopping:()->Unit,edit:()->Unit,recipe:(String)->Unit){
    val status=result.getString("status")
    val budget=result.getLong("budgetPiasters")
    val best=result.optJSONObject("best")
    val total=result.longOrNull("minimumFeasiblePiasters")
    val slots=result.array("requestedSlots")
    val plan=best?.array("plan")?:emptyList()
    Title(t(ar,"الأسبوع ده","This week"))
    Surface(color=if(status=="within_budget")Olive else MaterialTheme.colorScheme.surfaceVariant,contentColor=if(status=="within_budget")Cream else MaterialTheme.colorScheme.onSurface,shape=RoundedCornerShape(12.dp),modifier=Modifier.fillMaxWidth()){
        Column(Modifier.padding(18.dp),verticalArrangement=Arrangement.spacedBy(8.dp)){
            Text(when(status){"within_budget"->t(ar,"داخل الميزانية","Within budget");"over_budget"->t(ar,"الميزانية مش كفاية","Over budget");else->t(ar,"لسه التكلفة مش معروفة","Cost unavailable")},fontWeight=FontWeight.Bold,color=if(status=="over_budget")MaterialTheme.colorScheme.error else LocalContentColor.current)
            Amount(total,ar)
            Text(t(ar,"ميزانيتك ${money(ar,budget)}","Budget: ${money(ar,budget)}"),fontSize=14.sp)
            if(total!=null){
                val gap=Rules.gap(budget,total)!!
                Text(if(gap>0)t(ar,"ناقصك ${money(ar,gap)}","Short by ${money(ar,gap)}") else t(ar,"فاضل ${money(ar,Rules.remaining(budget,total))}","Remaining ${money(ar,Rules.remaining(budget,total))}"),fontWeight=FontWeight.SemiBold)
                Rules.progress(budget,total)?.let{p->Row(Modifier.fillMaxWidth().height(6.dp).background(if(status=="within_budget")Cream.copy(alpha=.22f) else MaterialTheme.colorScheme.outline)){Box(Modifier.fillMaxHeight().fillMaxWidth(p).background(if(status=="within_budget")Cream else MaterialTheme.colorScheme.error))}}
                Text(t(ar,"${plan.size}/${slots.size} وجبات في المثال","${plan.size}/${slots.size} meals in demo"))
            }else Text(t(ar,"${slots.size} وجبات مطلوبة؛ مفيش سلة مسعّرة كاملة. السعر المفقود مش صفر.","${slots.size} requested meals; no priced basket. Missing prices are not zero."))
        }
    }
    Primary(t(ar,"قائمة الشرا","Shopping list"),shopping)
    TextButton(onClick=edit,modifier=Modifier.heightIn(min=48.dp)){Text(t(ar,"غيّر حالة المثال","Change demo scenario"))}
    Heading(t(ar,"دفتر الأسبوع","Week notebook"))
    if(plan.isEmpty())Text(t(ar,"مش هنختلق خطة بسعر مجهول.","No fabricated priced plan."))
    else plan.groupBy{it.getString("date")}.forEach{(day,rows)->
        Text(date(ar,day),fontWeight=FontWeight.Bold,color=MaterialTheme.colorScheme.primary)
        rows.forEach{r->val id=r.getString("recipe");Line(data.legacy.getValue(id).label(ar),t(ar,"${r.getInt("servings")} حصة","${r.getInt("servings")} servings"),meal(ar,r.getString("meal"))+(if(r.getInt("reusedServings")>0)t(ar," · فائض افتراضي فقط، مش تأكيد سلامة"," · simulated reuse only, not food-safety advice")else "")){recipe(id)}}
    }
    Text(t(ar,"مثال محفوظ بتاريخ ${result.getString("asOf")}؛ مش أسعار متجر حقيقية.","Saved fixture dated ${result.getString("asOf")}; not real retailer prices."),fontSize=12.sp,color=MaterialTheme.colorScheme.onSurfaceVariant)
}
@Composable private fun Shopping(ar:Boolean,result:JSONObject,data:DemoData){
    Title(t(ar,"هتشتري إيه؟","Shopping receipt"))
    val best=result.optJSONObject("best")
    if(best==null){Text(t(ar,"مفيش سلة مسعّرة كاملة. راجع الأسعار والتوافر.","No complete priced basket; verify prices and availability."),color=MaterialTheme.colorScheme.error);return}
    val cmp=best.getJSONObject("comparison")
    Line(t(ar,"متجر واحد","One store"),money(ar,cmp.longOrNull("singlePiasters")))
    Line(t(ar,"متجرين","Two stores"),money(ar,cmp.longOrNull("twoStorePiasters")))
    best.array("carts").forEach{cart->
        Heading(t(ar,"متجر افتراضي ","Fictional store ")+cart.getString("store").takeLast(1).uppercase())
        cart.array("lines").forEach{l->val label=data.fixtureIngredients.getValue(l.getString("ingredient")).label(ar);val u=unit(ar,l.getString("unit"));val need=l.getInt("need");val pack=l.getInt("packAmount");val q=l.getInt("packs");val extra=l.getInt("unused")
            Line(label,money(ar,l.getLong("costPiasters")),t(ar,"محتاج $need $u · هتشتري $q × $pack $u · هيفضل $extra $u","Need $need $u · Buy $q × $pack $u · Left $extra $u"))}
        Line(t(ar,"المشتريات","Items"),money(ar,cart.getLong("subtotalPiasters")));Line(t(ar,"التوصيل","Delivery"),money(ar,cart.getLong("deliveryPiasters")))
        Text(t(ar,"الحد الأدنى ${money(ar,cart.getLong("minimumPiasters"))}، مش بند تكلفة","Minimum ${money(ar,cart.getLong("minimumPiasters"))} is not a charge"),fontSize=13.sp)
    }
    Surface(color=MaterialTheme.colorScheme.surfaceVariant,shape=RoundedCornerShape(8.dp),modifier=Modifier.fillMaxWidth()){Column(Modifier.padding(16.dp)){Text(t(ar,"إجمالي الدفع (مثال)","Checkout total (demo)"));Amount(best.getLong("totalPiasters"),ar,32)}}
    Text(t(ar,"مفيش طلب شراء أو تحويل سلة لمتجر.","No real order or cart handoff."),fontSize=13.sp)
}
@Composable private fun Pantry(ar:Boolean,input:JSONObject,result:JSONObject,data:DemoData){
    Title(t(ar,"الموجود عندك","Pantry"))
    Text(t(ar,"مخزون المثال المحفوظ فقط، مش مخزون بيتك. التعديل يحتاج محرك الحسابات.","Read-only fictional inventory, not your household. Editing needs the solver."))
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
