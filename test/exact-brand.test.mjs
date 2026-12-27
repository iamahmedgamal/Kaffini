import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';
const bytes=p=>readFileSync(new URL('../'+p,import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex');
const manifest=JSON.parse(bytes('docs/brand/manifest.json')),html=bytes('web/index.html').toString(),offline=bytes('meal-budget-demo.html').toString();
test('exact approved source board and trace geometry are durable actual asset files',()=>{
 assert.equal(sha(bytes('docs/brand/approved-board.png')),'3d1c41ddc032ba04af85be8cc3114b0666700e657545f3f0c7d85508ea973f55');
 assert.equal(sha(bytes('web/brand/mark-light.svg')),'d3dec7ab1b4f5a27c801214a2995fbe3ca0a828d095adab795b653b5d1e07e75');
 assert.equal(sha(bytes('web/brand/mark-inverse.svg')),'d1a0578865a24823371768ef8d6cba7b7f947bf724e6ed1af605fab462862260');
 assert.equal(sha(bytes('web/brand/launcher.svg')),'a571cb4565ac521175f70190ad4d6cfab4938b2eeb609c31e0a8b822fdec8651');
 assert.deepEqual(manifest.palette,{olive:'#324B32',cream:'#F9F2E3',tomato:'#B94135',ink:'#20251D'});
 assert.ok(JSON.parse(bytes('docs/brand/trace-proof.json')).geometry_mask_iou>.999);
 for(const row of manifest.assets){const data=bytes(row.path);assert.equal(data.length,row.bytes);assert.equal(sha(data),row.sha256);if(row.dimensions){assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],row.dimensions)}}
});
test('web uses actual file asset; standalone embeds the same exact bytes; no redraw',()=>{
 assert.match(html,/<img class="brand-mark" src="\.\/brand\/mark-inverse-192\.png"/);assert.doesNotMatch(html,/<svg class="brand-mark"/);
 const b64=offline.match(/<img class="brand-mark" src="data:image\/png;base64,([^"]+)"/)?.[1];assert.ok(b64);assert.deepEqual(Buffer.from(b64,'base64'),bytes('web/brand/mark-inverse-192.png'));
});
test('192 and 512 launcher/512 maskable declarations correspond to PNG dimensions',()=>{
 const pwa=JSON.parse(bytes('web/manifest.webmanifest'));assert.equal(pwa.icons.length,3);for(const icon of pwa.icons){const b=bytes('web/'+icon.src.slice(2)),size=icon.sizes.split('x').map(Number);assert.deepEqual([b.readUInt32BE(16),b.readUInt32BE(20)],size)}assert.equal(pwa.icons.at(-1).purpose,'maskable');
});
