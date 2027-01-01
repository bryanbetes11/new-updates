// Optional end-to-end check in a throwaway browser profile. Point PW_CORE at playwright-core and TEST_CHROME at Brave or Chromium.
// Use loopback fixtures for both origins. No personal profile, user charts or login required.
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { strict as assert } from 'node:assert';
const { chromium } = createRequire(import.meta.url)(process.env.PW_CORE || 'playwright-core');
const dir = await mkdtemp(resolve(tmpdir(),'servesync-mock-sbp-'));
let fixture;
const http = createServer((req,res)=>fixture({request:()=>({url:()=> origin+req.url}),fulfill:({body,contentType})=>{res.setHeader('content-type',contentType);res.end(body)},abort:()=>{res.statusCode=404;res.end()}}));
await new Promise(r=>http.listen(0,'127.0.0.1',r));
const origin = 'http://127.0.0.1:'+http.address().port;
for (const name of ['manifest.json','reader.js','worker.js','start.html','start.js','bridge.js']){
 const src=await readFile(resolve('extensions/songbook',name),'utf8');
 const local = name==='manifest.json' ? src : src.replaceAll('https://wt.mcjcchurch.com',origin).replaceAll('http://127.0.0.1:5176',origin);
 await writeFile(resolve(dir,name),local.replaceAll('https://groups.songbookpro.app', name==='manifest.json'?'http://127.0.0.1':'http://127.0.0.1:'+http.address().port));
}
const {outputFiles} = await build({stdin:{contents:`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {SongbookCompare} from './src/components/SongbookCompare';
  const songs=[{title:'Blessings',artist:'Laura Story',id:'match',song_key:'G'},
    {title:'For you Alone',artist:'City Harvest Church',id:'missing',song_key:''}];
  function App(){
    const [data,review] = React.useState();
    return data ? <div id="complete">{data.items.length} imported, {data.rejected.length} rejected</div> :
      <SongbookCompare songs={songs} onReview={review} onUpload={()=>{}} onSync={async result=>review(result)}/>
  }
  createRoot(document.getElementById('app')).render(<App/>)
`, resolveDir: process.cwd(), loader:'tsx'}, jsx:'automatic', write:false,bundle:true,define:{'process.env.NODE_ENV':'"production"'}});
const ctx = await chromium.launchPersistentContext('',{executablePath:process.env.TEST_CHROME,
  headless:true, args:['--disable-background-networking','--disable-sync','--disable-component-update','--no-first-run','--disable-brave-update','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-extensions-except='+dir,'--load-extension='+dir]});


let reads = 0;
const group = '<button aria-label="Profile menu"><h1>MCJC Worship</h1></button>';
try {
fixture=async route=>{
  const url = new URL(route.request().url());

  const html=body=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8">'+body});
  if(url.pathname==='/songs')return html('<div id="app"></div><script src="/bundle.js"></script>');
  if(url.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
  if(url.pathname==='/dashboard/songs')return html(group+`
    <div style="height:540px;overflow-y:auto" id="list"><div style="height:25704px;position:relative" id="inside"></div></div>
    <script>
    const list=document.getElementById('list'), inside=document.getElementById('inside');
    list.onscroll=()=>{let start = Math.floor(list.scrollTop/54);
      let body='';
      for(let n=start;n<Math.min(start+13,476);n++){
        let title=n===475?'Blessings':'Other '+n,artist=n===475?'Laura Story':'';
        body+='<div style="height:54px;overflow:hidden;position:absolute;top:'+n*54+'px"><a href="/dashboard/songs/00000000-0000-4000-8000-'+String(n).padStart(12,'0')+'"><div><h1>'+title+'</h1><span>'+artist+'</span></div><div><span>G</span></div></a></div>';
      } inside.innerHTML=body;
    };
    inside.innerHTML='<a href="/dashboard/songs/00000000-0000-4000-8000-000000000000"><h1>Measurement</h1></a>';
    setTimeout(()=>list.onscroll(),750);</script>`);
  if(url.pathname.endsWith('475/edit')){
    reads++;
    return html(group+'<input id="title" value="Blessings"><input id="artist" value="Laura Story"><button role="radio" aria-checked="true" value="col"></button><textarea>G\nExample</textarea>');
  }
  return route.abort();
};
const page = await ctx.newPage();
page.on('pageerror',e=>console.error(e.message.slice(0,180)));
await page.goto(origin+'/songs',{waitUntil:'domcontentloaded',timeout:6000});
const press=async name=>page.getByRole('button',{name}).click({timeout:5000});
try{
 await press('Scan Saved Songs');
 await page.getByText(/476 songs compared/).waitFor({timeout:15000});
 assert.equal(reads,0);
 await press(/Select Exact Matches/);
 await press(/Review Selected \(1\)/);
 await page.getByText('1 imported, 0 rejected').waitFor({timeout:10000});
 assert.equal(reads,1);
 const target = origin+'/songs?compare=songbookpro';
 await page.goto(target);
 await page.getByRole('button',{name:'Scan Saved Songs'}).waitFor({timeout:5000});
 assert.equal(reads,1);
 const popup=await ctx.newPage();
 const worker=ctx.serviceWorkers()[0];
 await popup.goto(new URL('start.html',worker.url()).href);
 const launched=ctx.waitForEvent('page',{predicate:p=>p!==popup,timeout:6000});
 await popup.getByRole('button',{name:'Sync Missing Charts'}).click();
 const sync=await launched;
 sync.on('pageerror',e=>console.error(e.message.slice(0,180)));
 await sync.getByText('1 imported, 0 rejected').waitFor({timeout:20000});
 assert.equal(reads,2);
 assert.equal(sync.url(),target);
 await sync.reload();
 await sync.getByRole('button',{name:'Scan Saved Songs'}).waitFor({timeout:5000});
 assert.equal(reads,2);
 console.log('PASS single-use popup sync, no automatic import from link or reload');
 console.log('PASS loaded extension, virtual list through row 476, selection and chart review, isolated browser');
}catch(e){console.log((await page.locator('body').innerText()).slice(0,450),ctx.serviceWorkers().length);for(const t of ctx.pages())console.log(t.url(),(await t.locator('body').innerText()).slice(0,300)); throw e;}
}finally{await ctx.close();http.close();await rm(dir,{recursive:true,force:true})}
