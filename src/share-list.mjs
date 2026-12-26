// Pure text builder for sharing/copying the shopping receipt.
// Prices in this prototype are fictional fixtures; the disclaimer travels
// with the text so a shared list can never read as real market prices.
export function buildShoppingListText({carts=[],totalPiasters=null,asOf='',lang='ar',nameOf,unitOf,moneyOf,picked=new Set()}={}){
  const ar=lang==='ar';
  const lines=[];
  lines.push(ar?'قائمة شراء كفّيني':'Kaffini shopping list');
  lines.push(ar
    ?'أسعار افتراضية من تجربة داخلية — مش أسعار سوق حقيقية.'
    :'Fictional prices from an internal lab — not real market prices.');
  if(asOf)lines.push((ar?'تاريخ المثال: ':'Fixture date: ')+asOf);
  lines.push('');
  if(!carts.length){
    lines.push(ar?'كل المكونات المطلوبة متغطية من الموجود عندك.':'All requirements are covered by your pantry.');
    return lines.join('\n');
  }
  for(const cart of carts){
    const store=cart.store==='fixture_a'?'A':cart.store==='fixture_b'?'B':cart.store;
    lines.push((ar?'متجر افتراضي ':'Fictional store ')+store+' — '+moneyOf(cart.totalPiasters));
    for(const line of cart.lines){
      const mark=picked.has(cart.store+':'+line.ingredient)?'✓':'○';
      lines.push(mark+' '+nameOf(line.ingredient)+' — '
        +(ar?'هتشتري ':'buy ')+line.packs+' × '+line.packAmount+' '+unitOf(line.unit)
        +' · '+moneyOf(line.costPiasters)
        +(line.unused>0?(ar?' · هيتبقى ':' · surplus ')+line.unused+' '+unitOf(line.unit):''));
    }
    lines.push((ar?'قيمة المشتريات الافتراضية: ':'Fictional basket subtotal: ')+moneyOf(cart.subtotalPiasters)
      +' · '+(ar?'توصيل افتراضي: ':'Fictional delivery: ')+moneyOf(cart.deliveryPiasters));
    lines.push('');
  }
  // Same fictional label as the shared plan total; never print a total that
  // is not an exact non-negative integer number of piasters.
  if(Number.isInteger(totalPiasters)&&totalPiasters>=0)
    lines.push((ar?'إجمالي الشراء الافتراضي: ':'Fictional checkout total: ')+moneyOf(totalPiasters));
  return lines.join('\n').trimEnd();
}
