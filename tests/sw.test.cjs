// Runs sw.js against in-memory caches and a fake network.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const scope='https://example.test/app/';
(async()=>{
 const stores=new Map(),listeners={},network=new Map();let online=true,version='v1';const modes=[];
 class FakeRequest{constructor(url,init={}){this.url=String(url);this.cache=init.cache;this.method=init.method||'GET';this.mode=init.mode;}}
 const serve=request=>{if(!online)throw Error('offline');modes.push(request.cache);return {body:network.get(request.url)??version+':'+request.url};};
 function cache(){const entries=new Map();return {entries,
  async addAll(requests){const responses=requests.map(serve);requests.forEach((r,i)=>entries.set(r.url,responses[i]));},
  async match(url){return entries.get(String(url));}};}
 const caches={async open(name){if(!stores.has(name))stores.set(name,cache());return stores.get(name);},async keys(){return [...stores.keys()];},async delete(name){return stores.delete(name);}};
 const self={registration:{scope},location:new URL(scope),addEventListener(type,f){listeners[type]=f;},async skipWaiting(){},clients:{async claim(){}}};
 const context=vm.createContext({self,caches,URL,Request:FakeRequest,fetch:async request=>serve(request),Promise,setTimeout,clearTimeout});
 vm.runInContext(fs.readFileSync('sw.js','utf8'),context);
 async function dispatch(type,request){const waits=[];let response;listeners[type]({request,waitUntil:p=>waits.push(p),respondWith:p=>{response=p;}});const result=await response;await Promise.all(waits);return result;}

 // Every file index.html loads, and every listed file, is part of the offline shell.
 const listed=vm.runInContext('APP_FILES',context);
 for(const path of listed)if(path!=='./')assert.ok(fs.existsSync(path),path+' is listed but missing');
 const html=fs.readFileSync('index.html','utf8');
 for(const [,ref] of html.matchAll(/(?:src|href)="([^"#:]+\.[a-z]+)"/g))assert.ok(listed.includes('./'+ref),ref+' is loaded by index.html but not cached');

 await dispatch('install');
 stores.set('sudoku-'+scope+'-v1',cache());stores.set('unrelated',cache());
 await dispatch('activate');
 assert.deepEqual([...stores.keys()].sort(),['sudoku-'+scope+'-v18','unrelated'],'Only this app\'s old caches are removed');
 const shell=stores.get('sudoku-'+scope+'-v18');
 assert.equal(shell.entries.size,listed.length);assert.ok(modes.every(m=>m==='reload'));

 // A deployed change shows on the very next page load without a version bump.
 version='v2';modes.length=0;
 const script=new FakeRequest(scope+'script.js');
 assert.equal((await dispatch('fetch',script)).body,'v1:'+script.url,'Subresources come from the cache');
 assert.equal(modes.length,0,'Subresource requests do not trigger a refresh');
 const page=new FakeRequest(scope+'?source=pwa',{mode:'navigate'});
 assert.equal((await dispatch('fetch',page)).body,'v2:'+scope,'A page load already gets the deployed version');
 assert.ok(modes.length===listed.length&&modes.every(m=>m==='no-cache'),'A navigation revalidates the whole shell');
 assert.equal((await dispatch('fetch',script)).body,'v2:'+script.url,'Its subresources match the refreshed page');

 // Offline: the cached shell still serves, a failed refresh leaves it intact, and unknown pages fall back to index.html.
 online=false;
 assert.equal((await dispatch('fetch',page)).body,'v2:'+scope);
 assert.equal((await dispatch('fetch',script)).body,'v2:'+script.url);
 assert.equal((await dispatch('fetch',new FakeRequest(scope+'missing/',{mode:'navigate'}))).body,'v2:'+scope+'index.html');
 await assert.rejects(dispatch('fetch',new FakeRequest(scope+'missing.png')));

 // Requests outside the app are left to the browser.
 let handled=false;listeners.fetch({request:new FakeRequest('https://other.test/x'),respondWith(){handled=true;},waitUntil(){}});
 listeners.fetch({request:new FakeRequest(scope+'x',{method:'POST'}),respondWith(){handled=true;},waitUntil(){}});
 assert.equal(handled,false);
 console.log('Passed service worker install, old-cache cleanup, shell refresh on page load, offline fallback, and scope checks.');
})().catch(error=>{console.error(error);process.exit(1);});
