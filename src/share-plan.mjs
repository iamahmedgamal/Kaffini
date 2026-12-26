// Pure text builder for sharing/copying the meal plan itself.
// Same rule as the shopping list: the fictional-price disclaimer travels
// with the text, and no line may read as a real price or a nutrition claim.
export function buildMealPlanText({plan=[],totalPiasters=null,budgetPiasters=null,people=null,asOf='',lang='ar',nameOf,mealOf,dayOf,moneyOf}={}){
  const ar=lang==='ar';
  const lines=[];
  lines.push(ar?'خطة وجبات كفّيني':'Kaffini meal plan');
  lines.push(ar
    ?'أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية، ومش خطة غذائية.'
    :'Fictional prices from an internal lab — not real market prices, and not a nutrition plan.');
  if(asOf)lines.push((ar?'تاريخ المثال: ':'Fixture date: ')+asOf);
  if(Number.isInteger(people)&&people>0)
    lines.push((ar?'الأشخاص: ':'People: ')+people);
  lines.push('');
  let prev='';
  for(const slot of plan){
    if(slot.date!==prev){lines.push(dayOf(slot.date));prev=slot.date}
    lines.push('· '+mealOf(slot.meal)+': '+nameOf(slot.recipe)
      +' ('+slot.servings+(ar?' حصة':' servings')+')'
      +(slot.reusedServings
        ?' — '+(ar?'فيها ':'includes ')+slot.reusedServings
          +(ar?' حصة من طبخة سابقة (افتراضي)':' modeled reused servings')
        :''));
  }
  if(!plan.length)lines.push(ar?'مفيش خطة وجبات قابلة للحساب.':'No computable meal plan.');
  lines.push('');
  // Never print a total/budget that is not an exact non-negative integer
  // number of piasters (no NaN, no negative invented figures).
  if(Number.isInteger(totalPiasters)&&totalPiasters>=0)lines.push((ar?'إجمالي الشراء الافتراضي: ':'Fictional checkout total: ')+moneyOf(totalPiasters));
  if(Number.isInteger(budgetPiasters)&&budgetPiasters>=0)lines.push((ar?'الميزانية: ':'Budget: ')+moneyOf(budgetPiasters));
  return lines.join('\n').trimEnd();
}
