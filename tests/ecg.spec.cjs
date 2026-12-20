const {test, expect} = require('@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const vm = require('node:vm');

const root = process.cwd();
const candidates = fs.readdirSync(root).filter(n=>n.endsWith('.html'));
const file = process.env.ECG_HTML || (candidates.includes('index.html') ? 'index.html' : candidates.length===1 ? candidates[0] : null);

if (!file) throw Error('Set ECG_HTML to the published HTML filename in the workflow.');

const html = fs.readFileSync(path.join(root,file),'utf8');
let server,url;

test.use({
  viewport:{width:390,height:844},
  isMobile:true,
  hasTouch:true,
  deviceScaleFactor:2,
  screenshot:'only-on-failure',
  trace:'retain-on-failure'
});

test.beforeAll(async()=>{
  server=http.createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
    res.end(html);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  url=`http://127.0.0.1:${server.address().port}/`;
});

test.afterAll(async()=>{
  if(server) await new Promise(r=>server.close(r));
});

let errors;

test.beforeEach(async({page})=>{
  errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
});

test.afterEach(()=>{
  expect(errors,'JavaScript runtime errors').toEqual([]);
});

async function basic(page){
  await page.locator('#basicOpen9').click();
  await page.locator('[data-view="theory"]').first().click();
}

async function chapter(page,i){
  await page.evaluate(i=>showPage82(i,false),i);
  await expect(page.locator('#chapter'+i)).toBeVisible();
}

async function width(page){
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(2);
}

test('Script syntax and 80 original record payloads',async({page})=>{
  for(const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
    if(!m[1].includes('application/json'))new vm.Script(m[2]);
  }
  const records=await page.locator('#embedded95').textContent();
  const data=JSON.parse(records);
  expect(data.length).toBe(80);
  expect(new Set(data.map(r=>r.m.id)).size).toBe(80);
  for(const r of data){
    expect(r.h.split(/\s+/).slice(1,4)).toEqual(['12','500','5000']);
    expect(Buffer.from(r.b,'base64').length).toBe(120000);
  }
});

test('8 basic lessons',async({page})=>{
  await basic(page);
  for(let i=0;i<8;i++){
    await chapter(page,i);
    await width(page);
  }
});

test('14 advanced modules',async({page})=>{
  await page.locator('#advancedOpen9').click();
  for(let i=0;i<14;i++){
    await page.evaluate(i=>{
      advancedPage9=i;
      advancedTab9='theory';
      renderAdvanced9();
    },i);
    await expect(page.locator('#advancedContent9 h2').first()).toBeVisible();
    await width(page);
  }
});

test('Ruler calculations at six settings',async({page})=>{
  await basic(page);
  const i=await page.locator('#rulerSpeed').evaluate(e=>Number(e.closest('.chapter').id.replace('chapter','')));
  await chapter(page,i);
  for(const s of [25,50])for(const g of [5,10,20]){
    await page.locator('#rulerSpeed').selectOption(String(s));
    await page.locator('#rulerGain').selectOption(String(g));
    await page.evaluate(({s,g})=>{
      measurePoints=[{x:50,y:50},{x:50+6*s*.2,y:50+6*g*.5}];
      drawMarkers6();
    },{s,g});
    await expect(page.locator('#measurement')).toContainText('0.200');
    await expect(page.locator('#measurement')).toContainText('0.500');
  }
});

test('Emulated touch on ruler',async({page})=>{
  await basic(page);
  await chapter(page,await page.locator('#rulerSpeed').evaluate(e=>+e.closest('.chapter').id.slice(7)));
  await page.locator('#rulerSpeed').selectOption('25');
  await page.locator('#rulerGain').selectOption('10');
  const svg=page.locator('#measurestrip');
  await svg.scrollIntoViewIfNeeded();
  for(const x of [60,90]){
    const p=await svg.evaluate((e,x)=>{
      const p=e.createSVGPoint();
      p.x=x;
      p.y=60;
      const q = p.matrixTransform(e.getScreenCTM());
return {x: q.x, y: q.y};
    },x);
    await page.touchscreen.tap(p.x,p.y);
  }
  const points=await page.evaluate(()=>measurePoints);
  expect(points.length).toBe(2);
  expect(Math.abs(points[1].x-points[0].x-30)).toBeLessThan(3);
});

test('All 80 records rendered, 12 leads on one record',async({page})=>{
  test.setTimeout(180000);
  await basic(page);
  await chapter(page,3);
  const c=page.locator('#chapter3 .real94').first();
  await c.locator('.cat95').selectOption('');
  await c.locator('.view96').selectOption({
    value:await c.locator('.view96 option').evaluateAll(o=>o.find(x=>x.value!=='all').value)
  });
  const values=await c.locator('.record94 option').evaluateAll(o=>o.map(x=>x.value));
  expect(values.length).toBe(80);
  for(const v of values){
    await c.locator('.record94').selectOption(v);
    const d=await c.locator('.scroll94 svg path[stroke="currentColor"]').first().getAttribute('d');
    expect(d.length).toBeGreaterThan(100);
    expect(d).not.toMatch(/NaN|Infinity/);
  }
  await c.locator('.view96').selectOption('all');
  await expect(c.locator('.scroll94 svg')).toHaveCount(12);
});

test('Animation start and pause',async({page})=>{
  await basic(page);
  const items=await page.locator('[data-anim72]').evaluateAll(es=>es.map(e=>({
    id:e.dataset.anim72,
    chapter:+e.closest('.chapter').id.slice(7)
  })));
  expect(new Set(items.map(x=>x.id)).size).toBe(20);
  for(const a of items){
    await chapter(page,a.chapter);
    const b=page.locator(`#chapter${a.chapter} [data-anim72="${a.id}"] [data-anim72-play]`).first();
    await b.click();
    await expect(b).toContainText('Пауза');
    await b.click();
    await expect(b).toContainText('Продолжить');
  }
});

test('Practice answer and persisted statistics after reload',async({page})=>{
  await basic(page);
  await page.locator('[data-view="self"]').first().click();
  const task=page.locator('.task98').first();
  await expect(task).toBeVisible();
  if(await task.locator('input').count()){
    await task.locator('input').fill('0');
    await task.locator('button').click();
  }else{
    await task.locator('.opts98 button').first().click();
  }
  await expect(page.locator('.feedback98').first()).not.toBeEmpty();
  const saved=await page.evaluate(()=>localStorage.getItem('ecg98-basic'));
  expect(saved).toBeTruthy();
  await page.reload();
  expect(await page.evaluate(()=>localStorage.getItem('ecg98-basic'))).toBe(saved);
  await page.locator('#basicOpen9').click();
  await page.locator('[data-view="self"]').first().click();
  await expect(page.locator('.task98').first()).toBeVisible();
  await page.locator('.next98').first().click();
  await expect(page.locator('.task98').first()).toBeVisible();
});
