// Pure derived-cost helper: splits one exact checkout total per person and
// per requested meal. Division is presentational only; the checkout total
// itself never changes, and non-divisible splits are flagged approximate so
// the UI can label them honestly instead of implying exact piasters.
export function costBreakdown({totalPiasters=null,people=null,meals=null}={}){
  if(!Number.isSafeInteger(totalPiasters)||totalPiasters<0)return null;
  if(!Number.isSafeInteger(people)||people<1)return null;
  if(!Number.isSafeInteger(meals)||meals<1)return null;
  if(!Number.isSafeInteger(people*meals))return null;
  const split=divisor=>({
    piasters:Math.round(totalPiasters/divisor),
    exact:totalPiasters%divisor===0,
  });
  return {
    perPerson:split(people),
    perMeal:split(meals),
    perPersonMeal:split(people*meals),
  };
}
