'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { functions, readHtml } = require('./helpers/html-app.cjs');
const file = 'ImageBrowser_chrome.html';
const quiet = {warn(){},error(){}};
function load(names, globals = {}) {
  if (readHtml(file).includes('function saveStoredValue(')) names = ['saveStoredValue',...names];
  return functions(file,names,{console:quiet,METADATA_CONCURRENCY:8,...globals});
}
test('blocked localStorage writes cannot stop filtering, settings or directory history', () => {
  let writes = 0;
  const scope = load(['saveHistory','saveSettings','saveSessionSnapshot'],{
    state:{history:[{id:'a',name:'A'}]}, MAX_HISTORY:10, HISTORY_STORAGE_KEY:'history',SETTINGS_STORAGE_KEY:'settings',SESSION_STORAGE_KEY:'session',
    localStorage:{setItem(){writes++;throw Error('Quota exceeded');}}
  });
  assert.doesNotThrow(() => scope.saveHistory());
  assert.doesNotThrow(() => scope.saveSettings());
  assert.doesNotThrow(() => scope.saveSessionSnapshot());
  assert.equal(writes,3);
});
test('opening a permitted directory still works when persisting its handle fails', async () => {
  let scans = 0;
  const handle = {kind:'directory',name:'Pictures'};
  const scope = load(['openDirectoryHandle'],{
    state:{history:[]}, verifyDirectoryPermission:async () => true,
    rememberDirectory:async () => {throw Error('IndexedDB blocked');},
    elements:{rescanButton:{}},saveSessionSnapshot(){},scanDirectory:async () => {scans++;}
  });
  await scope.openDirectoryHandle(handle,'picked');
  assert.equal(scope.state.currentHandle,handle);
  assert.equal(scans,1);
});
test('folder-picker support does not depend on optional drag/drop or IndexedDB persistence', () => {
  const scope = load(['isSupported'],{window:{showDirectoryPicker(){}}});
  assert.equal(scope.isSupported(),true);
  scope.window = {};
  assert.equal(scope.isSupported(),false);
});
test('reset invalidates active scans and metadata reads before clearing the old directory', async () => {
  let finish;
  const state = {scanToken:3,imageLoadToken:4,images:[],imageMap:new Map()};
  const scope = load(['loadImageEntryMetadata','resetCurrentDirectory'], {
    state, normalizePath:parts => parts.join('/'), elements:{rescanButton:{}}, revokeImageUrls(){},
    saveSessionSnapshot(){}, renderFolderTree(){},renderFolderNavigator(){},renderGallery(){}, updateStatus(){},
    scheduleGalleryRender(){},yieldToBrowser:async()=>{},closeLightbox(){},
  });
  const pending = scope.loadImageEntryMetadata({getFile:()=>new Promise(resolve=>{finish=resolve;})},[],'old.png',4,{count:0});
  scope.resetCurrentDirectory();
  finish({size:3,lastModified:0});
  await pending;
  assert.equal(state.scanToken,4);
  assert.equal(state.imageLoadToken,5);
  assert.equal(state.images.length,0);
});
test('an empty visible set prunes every queued preview and releases its loading state', () => {
  let released = 0;
  const promise = Promise.resolve(null);
  const image = {previewPromise:promise,previewLoading:true};
  const task = {relativePath:'a.png',promise,resolve(){released++;}};
  const state = {lightboxNearby:new Set(),previewQueue:[task],previewQueueMap:new Map([['a.png',task]]),imageMap:new Map([['a.png',image]])};
  const scope = load(['prunePreviewQueue','isLightboxPreview'],{state});
  scope.prunePreviewQueue(new Set());
  assert.equal(released,1);
  assert.equal(state.previewQueue.length,0);
  assert.equal(image.previewLoading,false);
  assert.equal(image.previewPromise,null);
});
test('one unreadable image cannot prevent later images in the same folder from loading', async () => {
  const calls = [];
  const handle = {async *entries(){yield ['bad.png',{kind:'file'}];yield ['good.jpg',{kind:'file'}];}};
  const state = {imageLoadToken:1,imageLoadErrors:0};
  const scope = load(['loadImagesForScope'],{
    state, IMAGE_EXTENSIONS:new Set(['png','jpg']),normalizePath:parts=>parts.join('/'),ensureFolderRecord(){},
    loadImageEntryMetadata:async (_handle,_parts,name) => {calls.push(name);if(name==='bad.png')throw Error('Removed file');}
  });
  await scope.loadImagesForScope(handle,[],false,1,{count:0});
  assert.deepEqual(calls,['bad.png','good.jpg']);
  assert.equal(state.imageLoadErrors,1);
});
test('sort and filter keep Unicode paths, zero-sized images and sort direction stable', () => {
  const state = {filterText:'Čaj JPG',sortKey:'bytes',sortDirection:'asc',images:[
    {relativePath:'Čaj/a.JPG',bytes:0},{relativePath:'Čaj/b.JPG',bytes:10},{relativePath:'else/c.jpg',bytes:1}
  ]};
  const scope = load(['splitFilterTokens','getFilteredImages','comparePaths','compareImages','getSortedVisibleImages'],{state});
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),image=>image.bytes),[0,10]);
  state.sortDirection='desc';
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),image=>image.bytes),[10,0]);
});
test('a slower directory-open request cannot overwrite a directory picked later', async () => {
  let finish;
  const scope=load(['openDirectoryHandle'],{
    state:{history:[]},elements:{rescanButton:{}},saveSessionSnapshot(){},scanDirectory:async()=>{},
    rememberDirectory:async()=>null,
    verifyDirectoryPermission: handle=>handle.name==='first' ? new Promise(resolve=>{finish=resolve;}) : Promise.resolve(true),
  });
  const first=scope.openDirectoryHandle({name:'first',kind:'directory'},'picked');
  await scope.openDirectoryHandle({name:'second',kind:'directory'},'picked');
  finish(true);await first;
  assert.equal(scope.state.currentDirectoryName,'second');
});
test('metadata reads are bounded across folders and skip unreadable subfolders', async () => {
  const state={imageLoadToken:1,imageLoadErrors:0,unreadableFolders:new Set()};
  let active=0, peak=0;
  const seen=[];
  const files=(start,count)=>Array.from({length:count},(_,i)=>[(start+i)+'.jpg',{kind:'file'}]);
  const subfolder={kind:'directory',async *entries(){yield* files(2,7);}};
  const root={async *entries(){
    yield* files(0,2);
    yield ['sub',subfolder];
    yield ['lost',{kind:'directory',async *entries(){throw Error('Missing');}}];
    yield* files(9,3);
  }};
  const scope=load(['loadImagesForScope','noteUnreadableFolder','normalizePath'],{
    state,METADATA_CONCURRENCY:3,IMAGE_EXTENSIONS:new Set(['jpg']),ensureFolderRecord(){},
    async loadImageEntryMetadata(_handle,_parts,name){
      peak=Math.max(peak,++active);
      await new Promise(resolve=>setImmediate(resolve));
      seen.push(name);
      active--;
    }
  });
  await scope.loadImagesForScope(root,['photos'],true,1,{count:0});
  assert.equal(peak,3);
  assert.equal(active,0);
  assert.equal(new Set(seen).size,12);
  assert.deepEqual([...state.unreadableFolders],['photos/lost']);
});
test('a late history lookup cannot supersede a newer open request', async () => {
  let finish;
  const opened=[];
  const scope=load(['openRecentDirectory'],{
    state:{openDirectoryVersion:0},
    loadHandle:id=>id==='old'?new Promise(resolve=>{finish=resolve;}):Promise.resolve({id}),
    openDirectoryHandle:async handle=>opened.push(handle.id)
  });
  const first=scope.openRecentDirectory('old');
  await scope.openRecentDirectory('new');
  finish({id:'old'});
  await first;
  assert.deepEqual(opened,['new']);
});
test('a drop requests every handle during the drop event even when a file comes first', async () => {
  let active=true;
  const dir={kind:'directory'};
  const items=[{kind:'file'},dir].map(handle=>({
    getAsFileSystemHandle(){return Promise.resolve(active?handle:null);}
  }));
  const scope=load(['extractDroppedDirectory']);
  const result=scope.extractDroppedDirectory({dataTransfer:{items}});
  active=false;
  assert.equal(await result,dir);
});
function previews(options={}) {
  const urls=new Set(), calls=[], synced=[];
  const images=['a','b','c'].map((relativePath,i)=>({
    relativePath,scopeToken:1,width:0,height:0,bytes:i+1,modifiedMs:10,objectUrl:'',
    handle:{async getFile(){calls.push(relativePath);return {size:i+1,lastModified:10};}}
  }));
  const state={
    images,imageMap:new Map(images.map(image=>[image.relativePath,image])),imageLoadToken:1,imageLoadErrors:0,
    previewPaths:new Set(['a']),previewFiles:new Map(),previewUrls:new Set(),previewQueue:[],previewQueueMap:new Map(),
    previewActiveLoads:0,dimensionQueue:[],lightboxNearby:new Set(),lightboxRelativePath:'',sortKey:'path',filterText:'',
  };
  const scope=load(['queuePreviewLoad','performPreviewLoad','pumpPreviewQueue','releaseUnusedPreviews','prunePreviewQueue','isLightboxPreview',
    'splitFilterTokens','getFilteredImages','getSortedVisibleImages','comparePaths','compareImages'],{
    state,PREVIEW_PRIORITY_LIGHTBOX:-1,PREVIEW_LOAD_CONCURRENCY:1,
    URL:{createObjectURL(file){const url='blob:'+file.size;urls.add(url);return url;},revokeObjectURL(url){urls.delete(url);}},
    readImageDimensions:async url=>({width:100-Number(url.slice(5)),height:20}),
    syncImageCard(image){synced.push(image.relativePath);},renderLightbox(){},updateStatus(){},scheduleGalleryRender(){},
    handleError(error){throw error;},...options
  });
  return {state,scope,urls,calls,synced};
}
test('visible cards and lightbox share an in-flight preview and only keep needed Blob URLs', async () => {
  const {state,scope,urls,calls}=previews();
  const first=scope.queuePreviewLoad('a',0);
  assert.equal(scope.queuePreviewLoad('a',-1),first);
  await first;
  assert.deepEqual(calls,['a']);
  assert.equal(urls.size,1);
  state.previewPaths.clear();
  state.lightboxRelativePath='a';
  scope.releaseUnusedPreviews();
  assert.equal(urls.size,1);
  state.lightboxRelativePath='';
  scope.releaseUnusedPreviews();
  assert.equal(urls.size,0);
  assert.equal(state.images[0].objectUrl,'');
  assert.equal(state.images[0].width,99);
});
test('dimension sorting measures off-screen images without retaining their previews or stale order', async () => {
  let render;
  const finished=new Promise(resolve=>{render=resolve;});
  const {state,scope,urls,calls}=previews({scheduleGalleryRender:render});
  state.sortKey='area';
  state.measuringDimensions=true;
  state.dimensionQueue=state.images.slice();
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),img=>img.relativePath),['a','b','c']);
  scope.queuePreviewLoad('a',0);
  await finished;
  assert.deepEqual(calls,['a','c','b']);
  assert.deepEqual([...urls],['blob:1']);
  const sorted=scope.getSortedVisibleImages();
  assert.deepEqual(Array.from(sorted,img=>img.relativePath),['c','b','a']);
  assert.equal(scope.getSortedVisibleImages(),sorted);
  state.filterText='b';
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),img=>img.relativePath),['b']);
  assert.equal(state.previewActiveLoads,0);
});
test('an obsolete decode releases its URL without touching a new card at the same path', async () => {
  let finish, started;
  const decoding=new Promise(resolve=>{started=resolve;});
  const {state,scope,urls,synced}=previews({readImageDimensions:()=>new Promise(resolve=>{finish=resolve;started();})});
  const pending=scope.queuePreviewLoad('a',0);
  await decoding;
  state.imageLoadToken++;
  state.imageMap.set('a',{relativePath:'a',scopeToken:2});
  finish({width:2,height:2});
  assert.equal(await pending,null);
  assert.equal(urls.size,0);
  assert.deepEqual(synced,[]);
});
test('a broken image is counted once and does not trigger a retry loop', async () => {
  const {state,scope,urls,calls}=previews({readImageDimensions:async()=>{throw Error('Corrupt');}});
  assert.equal(await scope.queuePreviewLoad('a',0),null);
  assert.equal(await scope.queuePreviewLoad('a',0),null);
  assert.equal(urls.size,0);
  assert.equal(state.imageLoadErrors,1);
  assert.deepEqual(calls,['a']);
});
test('low zoom settings survive reload and the original upper limit still applies', () => {
  const state={zoomValue:100,lightboxScale:400};
  const elements={zoomValueRange:{}};
  let saved;
  const scope=load(['loadSettings','clamp','setZoomValue'],{
    state,elements,MIN_ZOOM:10,SETTINGS_STORAGE_KEY:'settings',
    localStorage:{getItem:()=>JSON.stringify({zoomMode:'percent',zoomValue:20,lightboxScale:25})},
    updateZoomCss(){},saveSettings(){saved=state.zoomValue;},renderGallery(){}
  });
  scope.loadSettings();
  assert.equal(state.zoomValue,20);
  assert.equal(state.lightboxScale,25);
  scope.setZoomValue(0);
  assert.equal(saved,10);
  scope.setZoomValue(400);
  assert.equal(saved,320);
  assert.equal(elements.zoomValueRange.value,'320');
  assert.equal(state.zoomMode,'percent');
  assert.equal(state.lightboxScale,25);
});
function percentGallery(options={}) {
  const state={zoomValue:40,zoomMode:'percent',sortKey:'path',sortDirection:'asc',virtualGallery:{cards:new Map()}};
  let renders=0;
  const scope=load(['getVirtualPercentCardMetrics','buildPercentVirtualLayout','syncVirtualCards','syncImageCard',
    'compareImages','comparePaths','buildImageCardContent','buildImageFrameContent','escapeHtml'],{
    state,VIRTUAL_PERCENT_CARD_EXTRA_WIDTH:34,VIRTUAL_PERCENT_CARD_EXTRA_HEIGHT:72,VIRTUAL_GAP_PX:14,MAX_PREVIEW_WAIT_MS:120,
    buildImageTooltip:image=>image.relativePath,scheduleGalleryRender(){renders++;},...options
  });
  return {state,scope,renders:()=>renders};
}
test('percent zoom keeps the original image scale even when the card is narrower than the photo', () => {
  const {state,scope}=percentGallery();
  const image={relativePath:'wide.jpg',width:4000,height:3000,objectUrl:'blob:wide'};
  const style={setProperty(key,value){this[key]=value;}};
  const card={style,dataset:{},firstElementChild:{}};
  const gallery=state.virtualGallery;
  gallery.cards.set(image.relativePath,card);
  for(const zoom of [10,20,40,100,320]){
    state.zoomValue=zoom;
    gallery.renderedStartIndex=-1;
    gallery.layout=scope.buildPercentVirtualLayout([image],834);
    scope.syncVirtualCards({firstElementChild:card},gallery.layout.items,0,1);
    assert.equal(gallery.layout.items[0].width,Math.min(834,4000*zoom/100+34));
    assert.equal(gallery.layout.items[0].height,3000*zoom/100+72);
    assert.equal(style['--intrinsic-width'],'4000');
    assert.equal(style['--intrinsic-height'],'3000');
  }
});
test('a percent preview waits for matching layout dimensions and keeps its decoded image on subsequent renders', () => {
  const {state,scope,renders}=percentGallery();
  const image={relativePath:'photo.jpg',width:0,height:0};
  const frame={};
  const card={style:{},firstElementChild:frame};
  const gallery=state.virtualGallery;
  gallery.cards.set(image.relativePath,card);
  gallery.layout=scope.buildPercentVirtualLayout([image],960);
  scope.syncImageCard(image);
  assert.equal(card.style.visibility,'hidden');
  assert.equal(renders(),0);
  Object.assign(image,{width:1300,height:800,objectUrl:'blob:photo'});
  scope.syncImageCard(image);
  assert.equal(renders(),1);
  assert.equal(frame.innerHTML,undefined);
  gallery.layout=scope.buildPercentVirtualLayout([image],960);
  scope.syncImageCard(image);
  assert.equal(card.style.visibility,'');
  assert.equal(gallery.layout.items[0].width,554);
  assert.match(frame.innerHTML,/src="blob:photo"/);
  frame.firstElementChild={getAttribute:key=>key==='src'?image.objectUrl:null};
  Object.defineProperty(frame,'innerHTML',{set(){assert.fail('replaced a loaded image');}});
  scope.syncImageCard(image);
  assert.equal(renders(),1);
});
test('an off-screen measurement invalidates the estimated card when it returns, including with a cached URL', () => {
  const {state,scope,renders}=percentGallery();
  const image={relativePath:'return.jpg',width:0,height:0};
  const gallery=state.virtualGallery;
  gallery.layout=scope.buildPercentVirtualLayout([image],960);
  Object.assign(image,{width:2000,height:1500,objectUrl:'blob:cached'});
  scope.syncImageCard(image);
  assert.equal(renders(),0);
  const card={style:{},firstElementChild:{}};
  gallery.cards.set(image.relativePath,card);
  scope.syncImageCard(image);
  assert.equal(renders(),1);
  assert.equal(card.style.visibility,'hidden');
  image.previewError=true;
  scope.syncImageCard(image);
  assert.equal(card.style.visibility,'');
  assert.match(card.firstElementChild.innerHTML,/Preview unavailable/);
});
test('only new previews following a pending file wait briefly and the timer cannot affect a different folder', () => {
  for(const action of ['ready','timeout','switch']){
    const timers=[];
    const {state,scope}=percentGallery({setTimeout(fn,ms){timers.push({fn,ms});return timers.length;}});
    const gallery=state.virtualGallery;
    state.imageLoading=true;
    state.pendingMetadata=new Map([[{}, {folderPath:'',relativePath:'2.jpg'}]]);
    const images=['1.jpg','3.jpg'].map(relativePath=>({relativePath,folderPath:'',width:600,height:400,objectUrl:'blob:'+relativePath}));
    const cards=images.map(image=>{
      const card={style:{setProperty(){}},dataset:{},set innerHTML(html){this.firstElementChild={};}};
      gallery.cards.set(image.relativePath,card);
      return card;
    });
    cards[0].nextElementSibling=cards[1];
    gallery.renderedStartIndex=-1;
    gallery.layout=scope.buildPercentVirtualLayout(images,960);
    const render=()=>scope.syncVirtualCards({firstElementChild:cards[0]},gallery.layout.items,0,2);
    render();
    render();
    assert.ok(cards[0].firstElementChild);
    assert.equal(cards[1].style.visibility,'hidden');
    assert.equal(timers.length,1);
    assert.equal(timers[0].ms,120);
    if(action==='ready'){
      state.pendingMetadata.clear();
      render();
      assert.ok(cards[1].firstElementChild);
    }
    if(action==='switch')state.virtualGallery={cards:new Map([['3.jpg',{style:{}}]])};
    timers[0].fn();
    assert.equal(Boolean(cards[1].firstElementChild),action!=='switch');
  }
});
test('virtual scrolling finds the last rows without walking the whole gallery', () => {
  let reads=0;
  const rows=new Proxy(Array.from({length:50000},(_,i)=>({top:100*i,height:90,startIndex:i*2,endIndex:i*2+1})),{
    get(target,key){reads++;return target[key];}
  });
  const scope=load(['findVirtualRow','getVirtualVisibleRange'],{
    VIRTUAL_BUFFER_PX:100,elements:{galleryScroll:{scrollTop:4999700,clientHeight:300}}
  });
  const range=scope.getVirtualVisibleRange({rows},0);
  assert.equal(range.startIndex,99992);
  assert.equal(range.endIndex,100000);
  assert.ok(reads<100);
});
test('parallel reads do not change path order for equivalent names or equal file sizes', () => {
  const state={filterText:'',sortKey:'bytes',sortDirection:'asc',
    images:['a.jpg','A.jpg'].map(relativePath=>({relativePath,bytes:0}))};
  const scope=load(['getSortedVisibleImages','getFilteredImages','splitFilterTokens','comparePaths','compareImages'],{state});
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),img=>img.relativePath),['A.jpg','a.jpg']);
  assert.equal(state.images[0].relativePath,'a.jpg');
  state.sortDirection='desc';
  assert.deepEqual(Array.from(scope.getSortedVisibleImages(),img=>img.relativePath),['a.jpg','A.jpg']);
});
test('rescan restores a subfolder unless the user selects a different folder in the meantime', async () => {
  for (const manual of [false,true]) {
    const state={currentHandle:{},selectedFolderPath:'saved',scanToken:1,imageLoadToken:2,unreadableFolders:new Set()};
    const loads=[];
    const scope=load(['scanDirectory'],{
      state,revokeImageUrls(){},renderRecentList(){},renderFolderTree(){},renderFolderNavigator(){},scheduleFolderRender(){},
      updateStatus(){},renderGallery(){},handleError(error){throw error;},
      async discoverFolderTree(){
        state.folderHandleMap.set('saved',{});
        if(manual){state.imageLoadToken++;state.selectedFolderPath='new';}
      },
      async refreshVisibleImages(){loads.push(state.selectedFolderPath);}
    });
    await scope.scanDirectory();
    assert.equal(state.selectedFolderPath,manual?'new':'saved');
    assert.deepEqual(loads,manual?[]:['saved']);
    assert.equal(state.treeLoading,false);
  }
});
test('a first image is published before a slow child finishes, even in flat mode', async () => {
  let resume, started;
  const paused=new Promise(resolve=>{resume=resolve;});
  const scanning=new Promise(resolve=>{started=resolve;});
  const child={kind:'directory',async *entries(){started();await paused;}};
  const file={size:12,lastModified:20};
  const root={async *entries(){
    yield ['slow',child];
    yield ['first.jpg',{kind:'file',getFile:async()=>file}];
  }};
  let renders=0;
  const state={imageLoadToken:1,images:[],imageMap:new Map(),previewFiles:new Map(),imageLoading:true};
  const scope=load(['loadImagesForScope','loadImageEntryMetadata','normalizePath'],{
    state,IMAGE_EXTENSIONS:new Set(['jpg']),ensureFolderRecord(){},updateStatus(){},scheduleGalleryRender(){renders++;}
  });
  const loading=scope.loadImagesForScope(root,[],true,1,{count:0});
  await scanning;
  assert.equal(renders,1);
  assert.equal(state.images[0].relativePath,'first.jpg');
  assert.equal(state.previewFiles.get('first.jpg'),file);
  resume();
  await loading;
});
test('session restore opens a nested folder while the main tree is still scanning', async () => {
  const leaf={};
  const root={async getDirectoryHandle(name){
    assert.equal(name,'one');
    return {async getDirectoryHandle(name){assert.equal(name,'two');return leaf;}};
  }};
  const state={currentHandle:root,selectedFolderPath:'one/two',scanToken:1,imageLoadToken:2,unreadableFolders:new Set()};
  let finish;
  const loads=[];
  const scope=load(['scanDirectory','resolveSavedFolder','ensureFolderRecord','normalizePath'],{
    state,revokeImageUrls(){},renderRecentList(){},renderFolderTree(){},renderFolderNavigator(){},scheduleFolderRender(){},
    updateStatus(){},renderGallery(){},handleError(error){throw error;},
    discoverFolderTree:()=>new Promise(resolve=>{finish=resolve;}),
    async refreshVisibleImages(){state.imageLoadToken++;loads.push(state.folderHandleMap.get(state.selectedFolderPath));}
  });
  const scan=scope.scanDirectory();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.treeLoading,true);
  assert.deepEqual(loads,[leaf]);
  finish();
  await scan;
  assert.deepEqual(loads,[leaf]);
});
test('numbered photos and folders use the same natural order regardless of metadata arrival', () => {
  const state={sortKey:'path',sortDirection:'asc',filterText:'',images:[]};
  const scope=load(['comparePaths','compareImages','splitFilterTokens','getFilteredImages','getSortedVisibleImages',
    'getDirectChildFolders','getParentFolderPath','getVisibleFoldersForTree'],{state});
  const names=['Set2/foto1.jpg','Set2/foto2.jpg','Set2/foto10.jpg','Set10/foto1.jpg'];
  const paths=()=>Array.from(scope.getSortedVisibleImages(),img=>img.relativePath);
  for(const selection of [[3,1,2,0],[1,0,3,2]]) {
    state.images=selection.map(i=>({relativePath:names[i],folderPath:names[i].split('/')[0],bytes:7,modifiedMs:11}));
    for(const key of ['path','bytes','modified']){
      state.sortKey=key;
      state.sortDirection='asc';
      assert.deepEqual(paths(),names);
      state.sortDirection='desc';
      assert.deepEqual(paths(),names.slice().reverse());
    }
  }
  state.folderFilterText='';
  state.folders=['Set10','Set2'].map(path=>({path,depth:1}));
  assert.deepEqual(Array.from(scope.getDirectChildFolders(''),f=>f.path),['Set2','Set10']);
  assert.deepEqual(Array.from(scope.getVisibleFoldersForTree(),f=>f.path),['Set2','Set10']);
});
test('dimension sorting keeps path order until every matching size is known', () => {
  const {state,scope}=previews();
  const order=()=>Array.from(scope.getSortedVisibleImages(),img=>img.relativePath).join('');
  for(const key of ['area','pixels']){
    state.sortKey=key;
    state.sortDirection='asc';
    state.images=state.images.map(img=>({...img,width:0,area:0,longestEdge:0}));
    for(const [index,width] of [[0,80],[2,50],[1,30]]){
      Object.assign(state.images[index],{width,area:width*10,longestEdge:width});
      state.sortedCache=null;
      assert.equal(order(),index===1?'bca':'abc');
    }
    state.sortDirection='desc';
    assert.equal(order(),'acb');
  }
});
test('lightbox keeps its current picture until the latest decode succeeds, ignoring stale frames', async () => {
  const pending=[];
  class Image {
    decode(){return new Promise(resolve=>pending.push(resolve));}
    removeAttribute(key){delete this[key];}
    setAttribute(){}
    hasAttribute(key){return key in this;}
    remove(){this.removed=true;}
    after(){}
    getAnimations(){return [];}
  }
  const previous=new Image();
  previous.src='blob:current';
  const state={lightboxPrevious:null};
  const elements={lightboxImage:previous,lightboxMessage:{classList:{add(){}}}};
  const scope=load(['decodeLightboxImage','cancelLightboxDecode','finishLightboxTransition'],{
    state,elements,Image,window:{matchMedia:()=>({matches:true})},layoutLightboxImage(){}
  });
  const first=scope.decodeLightboxImage({relativePath:'first',objectUrl:'blob:first'});
  scope.cancelLightboxDecode();
  const next=scope.decodeLightboxImage({relativePath:'next',objectUrl:'blob:next'});
  assert.equal(elements.lightboxImage.src,'blob:current');
  assert.ok(!previous.removed);
  pending[1]();
  await next;
  pending[0]();
  await first;
  assert.equal(elements.lightboxImage.src,'blob:next');
  assert.equal(previous.removed,true);
  assert.equal(state.lightboxPending,null);
});
test('scan updates keep a pressed folder stationary and preserve its button when counts change', () => {
  const folder={path:'Pictures',totalImageCount:3};
  const caption={textContent:'Pictures | 2 images scanned so far'};
  const button={
    dataset:{folderSelect:folder.path},classList:{toggle(){}},
    firstElementChild:{firstElementChild:{textContent:folder.path},lastElementChild:caption},
    remove(){assert.fail('The existing button must stay connected');}
  };
  const folderTree={children:[button],firstElementChild:button};
  const state={folders:[folder],treeLoading:true,browsePointerId:4};
  const scope=load(['renderFolderTree','renderFolderNavigator','renderGallery','syncFolderButtons','getFolderLabel'],{
    state,elements:{folderTree},getVisibleFoldersForTree:()=>state.folders
  });
  scope.renderFolderTree();
  scope.renderFolderNavigator();
  scope.renderGallery({preserveScroll:true});
  assert.equal(state.pendingFolderUpdate,true);
  assert.equal(state.pendingGalleryUpdate,true);
  assert.equal(caption.textContent,'Pictures | 2 images scanned so far');
  state.browsePointerId=null;
  scope.renderFolderTree();
  assert.equal(folderTree.firstElementChild,button);
  assert.equal(caption.textContent,'Pictures | 3 images scanned so far');
});
