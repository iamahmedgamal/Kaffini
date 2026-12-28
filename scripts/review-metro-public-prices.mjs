import {runMetroReview} from '../src/metro-public-reference-review.mjs';
if(process.argv.length!==3||process.argv[2]!=='--review-public-metro'){
 console.error('Explicit manual review required: node scripts/review-metro-public-prices.mjs --review-public-metro');process.exit(2);
}
const result=await runMetroReview();
console.log(JSON.stringify(result,null,2));
// No source book writes, scheduler, remote upload or publication.
if(result.stopped||!result.prices.length)process.exitCode=1;
