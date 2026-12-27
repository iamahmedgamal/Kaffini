import {readFile} from 'node:fs/promises';
import {importSpinneysReference} from '../src/supermarket-offer-reference.mjs';
if (process.argv.length !== 3) throw Error('Usage: node scripts/import-supermarket-reference.mjs <manual-observation.json>');
console.log(JSON.stringify(importSpinneysReference(JSON.parse(await readFile(process.argv[2], 'utf8'))), null, 2));
