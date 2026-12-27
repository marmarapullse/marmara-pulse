'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');const css=fs.readFileSync(path.join(__dirname,'pulse-v2.css'),'utf8');
test('soil and building is a distinct workspace with location interaction',()=>{assert.match(html,/id="view-ground"/);assert.match(html,/id="locate-btn"/);assert.match(html,/Konumumu bul/);});
test('soil and building does not invent unavailable geotechnical or building inventory data',()=>{assert.match(html,/henüz doğrulanmış bina envanteri bağlı değil/);assert.match(html,/doğrulanmış yerel zemin katmanı sunmuyor/);assert.match(html,/kişisel risk puanı hesaplanmayacak/);});
test('soil and building layout remains responsive and clearly communicates limitations',()=>{assert.match(css,/@media\(max-width:850px\)/);assert.match(css,/@media\(max-width:560px\)/);assert.match(html,/mühendislik raporu üretmez/);});
