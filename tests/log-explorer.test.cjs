'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { functions } = require('./helpers/html-app.cjs');
const file = 'LogExplorer.html';
const parsers = ['parseDateTime','parseTimeSpan','formatTimeSpan','parseTypedValue'];
test('Czech dotted dates are day-month-year before the browser can guess US order', () => {
  const scope = functions(file,parsers);
  const date = new Date(scope.parseDateTime('1.2.2026 03:04:05'));
  assert.equal(date.getFullYear(),2026);
  assert.equal(date.getMonth(),1);
  assert.equal(date.getDate(),1);
  assert.equal(date.getHours(),3);
  assert.equal(scope.parseDateTime('2026-02-01T03:04:05Z'),Date.parse('2026-02-01T03:04:05Z'));
});
test('invalid calendar dates and times are not silently rolled into a different month', () => {
  const scope = functions(file,parsers);
  for (const text of ['31.2.2026','29.2.2025','1.13.2026','0.2.2026','1.2.2026 25:00','1.2.2026 12:60','1.2.2026 12:00:60']) assert.equal(scope.parseDateTime(text),null,text);
  assert.notEqual(scope.parseDateTime('29.2.2024'),null);
});
test('blank numeric sort fields stay invalid rather than becoming zero-valued block headers', () => {
  const scope = functions(file,parsers);
  assert.equal(scope.parseTypedValue('   ','number',false).ok,false);
  assert.equal(scope.parseTypedValue('0','number',false).comparable,0);
  assert.equal(scope.parseTypedValue('-1,25','number',false).comparable,-1.25);
});
test('time spans validate clock fields and finite numeric milliseconds', () => {
  const scope = functions(file,parsers);
  for (const text of ['01:60','01:02:60','1.24:00:00','Infinity','NaN','']) assert.equal(scope.parseTimeSpan(text),null,text);
  for (const ms of [0,1,-1,1234,90061001,-90061001,359999999]) assert.equal(scope.parseTimeSpan(scope.formatTimeSpan(ms)),ms,String(ms));
  assert.equal(scope.parseTimeSpan('30:00:00'),108000000);
  assert.equal(scope.parseTimeSpan('1.02:03:04.005'),93784005);
});
const storage = ['clamp','cloneSourceCatalog','getSourceTone','normalizeSourceDescriptor','createSourceDescriptor','getDefaultSourceCatalog','getStageSourceCatalog','getStageLineRowId','getStageLineSourceId','createTextPart','createTextStage','createViewStage','pickStageRows','createStageBuilder','findRowAtPosition','findStagePart','getStageLineLength','getStageLine','toTextStage','checkTextLength','ensureStageText','getStageTextChunks'];
const operations = [...storage,'createPacer','createRowOrigins','createStageFromText','createRowLocator','createTextFinder','createClauseFinders','getSourceFilterKey','normalizeFilterSources','getOperatorSourceFilters','compileFilter','filterAcceptsText','filterAcceptsRow','markMatchingRows','markFilteredRows','applyFilter','applyReplace','replaceAcrossRows','buildGroupedBlocks','sortIndexes','mergeSortedRows','extractSortSlice','applySort',...parsers,'stableStringify','diffUsesExpandedOutputSelection','diffSignature','diffStrings','invertStringDiff','getDiffRanges','buildDiffFormatProfile','formatDiffValueForSlice','formatTypedValue','formatDateTimeLikeSample','alignFormattedValueToSlice','applyDiff'];
const constants = {NO_ROW:0xffffffff,PART_CHARS:64,TIME_SLICE_MS:40,MAX_TEXT_LENGTH:2 ** 29 - 24,TAB_REPLACEMENT:'    ',SOURCE_TONES:[{lineBg:'',lineHoverBg:''}],performance};
// Runs operations on files given as texts; small parts, so that rows are read across their borders
function pipeline(names = []) {
  const state = {source:{},activeJob:1};
  const scope = functions(file,[...new Set([...operations,...names])],{...constants,state});
  const pacer = scope.createPacer(1);
  return {
    scope, pacer,
    load: (...texts) => scope.createTextStage(texts.map((text,index) => ({...scope.createTextPart(text),sourceId:index})),'Raw',{sourceCatalog:texts.map((_,index) => ({label:'f' + index,path:'f' + index}))}),
    rows: stage => Array.from({length:stage.lineCount},(_,row) => scope.getStageLine(stage,row)),
    ids: stage => Array.from({length:stage.lineCount},(_,row) => scope.getStageLineRowId(stage,row)),
    sources: stage => Array.from({length:stage.lineCount},(_,row) => scope.getStageLineSourceId(stage,row))
  };
}
const filterOf = (include,exclude = []) => ({type:'filter',include:include.map(text => ({text,caseSensitive:false})),exclude:exclude.map(text => ({text,caseSensitive:false})),sources:[]});
test('number sorting keeps continuation lines attached to their original blocks and source ids', async () => {
  const {scope,pacer,load,rows,ids,sources} = pipeline();
  const output = await scope.applySort(load('2 first\n  detail','1 second'),{mode:'positional',pos:0,len:1,valueType:'number',order:'asc'},pacer);
  assert.deepEqual(rows(output),['1 second','2 first','  detail']);
  assert.deepEqual(sources(output),[1,0,0]);
  assert.deepEqual(ids(output),[2,0,1]);
});
test('a big sort is merged from parts, stays stable and lets a newer change stop it', async () => {
  const scope = functions(file,['sortIndexes','mergeSortedRows']);
  const pacer = {isDue:() => true,rest:async () => {}};
  const keys = Array.from({length:200000},(_,index) => (index * 7919) % 1000);
  for (const compare of [(a,b) => keys[a] - keys[b],(a,b) => keys[b] - keys[a],(a,b) => a - b,(a,b) => b - a]) {
    const sorted = await scope.sortIndexes(keys.length,compare,pacer);
    assert.deepEqual(Array.from(sorted),keys.map((_,index) => index).sort(compare));
  }
  await assert.rejects(scope.sortIndexes(keys.length,(a,b) => b - a,{isDue:() => true,rest:async () => { throw Error('Canceled'); }}),/Canceled/);
});
test('filter and replace keep the original row and file of every row, also across text parts', async () => {
  const {scope,pacer,load,rows,ids,sources} = pipeline();
  const input = load('keep a;b\ndrop','keep c\n\nlast KEEP');
  const filtered = await scope.applyFilter(input,filterOf(['keep'],['LAST']),pacer);
  assert.deepEqual(rows(filtered),['keep a;b','keep c']);
  assert.deepEqual(ids(filtered),[0,2]);
  const split = await scope.applyReplace(filtered,{search:';',replacement:'\n'},pacer);
  assert.deepEqual([rows(split),ids(split),sources(split)],[['keep a','b','keep c'],[0,0,2],[0,0,1]]);
  const joined = await scope.applyReplace(input,{search:'drop\nkeep',replacement:'+'},pacer);
  assert.deepEqual([rows(joined),sources(joined)],[['keep a;b','+ c','','last KEEP'],[0,0,1,1]]);
  assert.equal(scope.getStageTextChunks(joined).join(''),'keep a;b\n+ c\n\nlast KEEP');
});
test('one row of alternatives per line of a filter box, compared like letters and not like patterns', async () => {
  const {scope,pacer,load,rows} = pipeline();
  const input = load('a.b\naXb\nİ x\n(1)');
  assert.deepEqual(rows(await scope.applyFilter(input,filterOf(['A.B\n(1)']),pacer)),['a.b','(1)']);
  assert.deepEqual(rows(await scope.applyFilter(input,filterOf([''],['x']),pacer)),['a.b','(1)']);
});
test('dates keep milliseconds after a comma, microseconds and Czech fractions; plain words are not dates', () => {
  const scope = functions(file,parsers);
  const parse = text => scope.parseTypedValue(text,'date-time',false);
  assert.equal(parse('2026-01-01 10:00:00,300').comparable - parse('2026-01-01 10:00:00,100').comparable,200);
  assert.ok(parse('2026-01-01 10:00:00.123900').comparable > parse('2026-01-01 10:00:00.123100').comparable);
  assert.equal(parse('3.1.2026 10:00:00.300').comparable - parse('3.1.2026 10:00:00').comparable,300);
  for (const text of ['Thread 12','   at Foo 7','user 2026']) assert.equal(parse(text).ok,false,text);
});
test('differences of dates keep the columns and turn back into the dates after a filter', async () => {
  const {scope,pacer,load,rows} = pipeline();
  const texts = ['2026-01-01 10:00:00.000 a','  detail','2026-01-01 10:00:05.250 b','2026-01-01 11:00:00.500 c'];
  const operator = {type:'diff',pos:0,len:23,valueType:'date-time',invert:false};
  const changes = await scope.applyDiff(load(texts.join('\n')),operator,pacer);
  assert.deepEqual(rows(changes).map(row => row.length),texts.map(row => row.length));
  const filtered = await scope.applyFilter(changes,filterOf([' '],['detail']),pacer);
  assert.deepEqual(rows(await scope.applyDiff(filtered,{...operator,invert:true},pacer)),[texts[0],texts[2],texts[3]]);
});
test('appended and zipped files share their texts and files of one name are told apart', () => {
  const names = ['prepareStagesForMerge','getMergedRow','getMergedSourceId','mergeStagesAppend','mergeStagesZip'];
  const {scope,load,rows,sources} = pipeline(names);
  const stages = [load('a1\na2\na3'),load('b1')];
  const appended = scope.mergeStagesAppend(stages);
  assert.deepEqual([rows(appended),sources(appended)],[['a1','a2','a3','b1'],[0,0,0,1]]);
  assert.equal(new Set(appended.sourceCatalog.map(scope.getSourceFilterKey)).size,2);
  const zipped = scope.mergeStagesZip(stages);
  assert.deepEqual([rows(zipped),sources(zipped)],[['a1','b1','a2','','a3',''],[0,1,0,1,0,1]]);
  const both = scope.mergeStagesAppend([zipped,load('c')]);
  assert.deepEqual([rows(both),sources(both)],[['a1','b1','a2','','a3','','c'],[0,1,0,1,0,1,2]]);
});
test('a file is decoded in pieces that may cut a character or a line break', async () => {
  const names = ['normalizeLoadedText','createTextPart','detectEncoding','createPartCollector','readTextParts'];
  const text = 'žluť\tx\r\n\r\nkůň\rend€';
  const expected = ['žluť    x','','kůň','end€'];
  const utf16 = Buffer.from('\ufeff' + text,'utf16le');
  for (const [encoding,bytes] of [['utf-8',Buffer.from(text)],['utf-8-bom',Buffer.from('\ufeff' + text)],['utf-16le',utf16],['utf-16be',Buffer.from(utf16).swap16()]]) {
    for (const size of [2,3,5,7,1000]) {
      // The mark at the start and pairs of UTF-16 bytes are never cut, pieces are megabytes long
      if (size < 4 && encoding !== 'utf-8') continue;
      const scope = functions(file,names,{TAB_REPLACEMENT:'    ',READ_CHUNK_BYTES:size});
      const result = await scope.readTextParts(new Blob([bytes]));
      const rows = Array.from(result.parts).flatMap(part => Array.from({length:part.rowCount},(_,row) => part.text.slice(part.starts[row],part.starts[row + 1] - 1)));
      assert.deepEqual([result.encoding,rows],[encoding,expected],encoding + ' ' + size);
    }
  }
});
test('searching goes back over a match at the start of a row and finds the right column after İ', () => {
  const {scope,load} = pipeline(['findLastInLine','findFirstMatch','findLastMatch','findForwardMatch','findBackwardMatch']);
  scope.state.find = {caseSensitive:false};
  const stage = load('ab x','ab\nİİ AB');
  const at = match => match && [match.row,match.startCol,match.wrapped];
  assert.deepEqual(at(scope.findForwardMatch(stage,'ab',0,0)),[0,0,false]);
  assert.deepEqual(at(scope.findForwardMatch(stage,'ab',1,2)),[2,3,false]);
  assert.deepEqual(at(scope.findForwardMatch(stage,'ab',2,5)),[0,0,true]);
  assert.deepEqual(at(scope.findBackwardMatch(stage,'ab',1,0)),[0,0,false]);
  assert.deepEqual(at(scope.findBackwardMatch(stage,'ab',0,0)),[2,3,true]);
  assert.equal(scope.findForwardMatch(stage,'none',0,0),null);
});
test('operations of a hand-written profile get missing values and ids of their own', () => {
  const scope = functions(file,['normalizeOperatorList','normalizeOperator','normalizeFilterSources','getNextOperatorId'],{OPERATOR_TYPES:['filter','sort']});
  const list = scope.normalizeOperatorList([{type:'filter',include:[{text:'a'}]},{id:4,type:'filter',enabled:false},{id:4,type:'sort'},{type:'unknown'},null]);
  assert.deepEqual(Array.from(list,operator => [operator.type,operator.enabled]),[['filter',true],['filter',false],['sort',true]]);
  assert.equal(new Set(list.map(operator => operator.id)).size,3);
  assert.equal(list[0].include[0].caseSensitive,false);
  assert.ok(scope.getNextOperatorId(list,1) > Math.max(...list.map(operator => operator.id)));
});
test('unreadable inputs do not discard readable files or change their ordering', async () => {
  const scope = functions(file,['readLoadInputs'],{
    readFileAsInput: async file => { if (file.bad) throw Error('Not readable'); return {name:file.name}; }
  });
  const result = await scope.readLoadInputs([{name:'a'},{name:'b',bad:true},{name:'c'}],['/a','/b','/c']);
  assert.deepEqual(Array.from(result.inputs,entry => entry && entry.name),['a',null,'c']);
  assert.match(result.unreadable[0],/\/b - Not readable/);
});
function tokenSelector() {
  const names = ['chooseLineToken','chooseDateTimeComponent','chooseGuidGroup','findTokensAround','getTokenPatterns','getRangeLength','findValueEnd','isInsideWord','isQuoteCharacter','trimTrailingPunctuation','getRootedPathPattern'];
  const scope = functions(file,names);
  return (line,word,preferMinimal = false) => {
    const col = line.indexOf(word);
    assert.notEqual(col,-1,word);
    const range = scope.chooseLineToken(line,col,preferMinimal);
    return range && line.slice(range.start,range.end);
  };
}
test('single-click selection takes whole paths with spaces and leaves trailing punctuation out', () => {
  const select = tokenSelector();
  const eset = 'Name: ESET Security, Path: C:\\Program Files\\ESET\\ESET Security\\ekrn.exe, Time: 1';
  for (const word of ['C:','Program','Files','ESET\\ESET','Security\\','ekrn']) assert.equal(select(eset,word),'C:\\Program Files\\ESET\\ESET Security\\ekrn.exe',word);
  assert.equal(select(eset,'Time'),'Time');
  assert.equal(select('Name: Windows Defender, Path: %ProgramFiles%\\Windows Defender\\MsMpEng.exe, Time','Defender\\'),'%ProgramFiles%\\Windows Defender\\MsMpEng.exe');
  const setup = "SPGenerateCopyListFromConfigFile: Didn't find file list in C:\\$WINDOWS.~BT\\Sources\\SetupPlatform.cfg, section Footprint.Migration.amd64";
  for (const word of ['$WINDOWS','Sources','SetupPlatform']) assert.equal(select(setup,word),'C:\\$WINDOWS.~BT\\Sources\\SetupPlatform.cfg',word);
  assert.equal(select(setup,'Footprint'),'Footprint.Migration.amd64');
  assert.equal(select('Saved C:\\Users\\me\\Desktop\\New Text Document.txt.','Text'),'C:\\Users\\me\\Desktop\\New Text Document.txt');
  assert.equal(select('Scanning C:\\Windows\\System32 for kernel32.dll','System32'),'C:\\Windows\\System32');
  assert.equal(select('(see C:\\Program Files (x86)\\App\\app.exe)','x86'),'C:\\Program Files (x86)\\App\\app.exe');
  assert.equal(select('"path": "C:\\\\Program Files\\\\App\\\\x.log",','Files'),'C:\\\\Program Files\\\\App\\\\x.log');
  assert.equal(select('Share \\\\server\\My Share\\file.txt; done','Share\\'),'\\\\server\\My Share\\file.txt');
  assert.equal(select('Copy C:\\a\\b C:\\c\\d','b C'),'C:\\a\\b');
  assert.equal(select('Config C:/Program Files/App/config.json;','App'),'C:/Program Files/App/config.json');
  assert.equal(select('see logs/app.log.','logs'),'logs/app.log');
  assert.equal(select('Visit https://example.com/a/b, then','example'),'https://example.com/a/b');
  assert.equal(select('Docs https://en.wikipedia.org/wiki/Foo_(bar).','wiki/'),'https://en.wikipedia.org/wiki/Foo_(bar)');
  assert.equal(select('Path: C:\\Program Files\\ESET\\ekrn.exe','Files',true),'Files');
});
test('a selected path mixes separators and ends at punctuation or where the next root starts', () => {
  const select = tokenSelector();
  assert.equal(select('C:\\logs/archive/app.log','app.log'),'C:\\logs/archive/app.log');
  assert.equal(select('C:\\Program Files/App/app.log','App/'),'C:\\Program Files/App/app.log');
  assert.equal(select('Could not open C:\\logs\\app.log and/or fallback','app.log'),'C:\\logs\\app.log');
  assert.equal(select('C:\\Program Files\\ASP.NET MVC 4\\bin\\app.dll','app.dll'),'C:\\Program Files\\ASP.NET MVC 4\\bin\\app.dll');
  assert.equal(select('C:\\src\\one.txt %TEMP%\\two.txt','one'),'C:\\src\\one.txt');
  assert.equal(select('C:\\src\\one.txt %TEMP%\\two.txt','two'),'%TEMP%\\two.txt');
  const pathList = 'PATH=C:\\Windows;C:\\Windows\\System32;C:\\Program Files\\Git\\cmd;';
  assert.equal(select(pathList,'Windows;'),'C:\\Windows');
  assert.equal(select(pathList,'System32'),'C:\\Windows\\System32');
  assert.equal(select(pathList,'Git'),'C:\\Program Files\\Git\\cmd');
  const extensions = 'C:\\logs\\Error Report.7z C:\\x\\Setup V1.2 done';
  assert.equal(select(extensions,'Report'),'C:\\logs\\Error Report.7z');
  assert.equal(select(extensions,'Setup'),'C:\\x\\Setup');
  const slashes = '//server/My Share/file.txt //comment see http://host/a/b. //server\\share\\file.txt';
  assert.equal(select(slashes,'server'),'//server/My Share/file.txt');
  assert.equal(select(slashes,'comment'),'comment');
  assert.equal(select(slashes,'host'),'http://host/a/b');
  assert.equal(select(slashes,'share\\'),'//server\\share\\file.txt');
  const unquoted = 'but not after C:\\logs\\snapshot! or https://example.com/api/!';
  assert.equal(select(unquoted,'snapshot'),'C:\\logs\\snapshot');
  assert.equal(select(unquoted,'example'),'https://example.com/api/');
});
test('a quote ends a path and what is less certain is left to the next click', () => {
  const select = tokenSelector();
  const copy = "Copy-Item 'C:\\src\\one.txt' '\\\\server\\share\\two.txt' C:\\Users\\O'Brien\\z.txt";
  assert.equal(select(copy,'one'),'C:\\src\\one.txt');
  assert.equal(select(copy,'two'),'\\\\server\\share\\two.txt');
  assert.equal(select(copy,'Brien'),"C:\\Users\\O'Brien\\z.txt");
  const messages = 'message="C:\\logs\\app.log was not found" retry="C:\\logs\\app.log, Retry scheduled"';
  assert.equal(select(messages,'app.log w'),'C:\\logs\\app.log');
  assert.equal(select(messages,'app.log,'),'C:\\logs\\app.log');
  const spaced = 'open "C:\\logs\\error report.txt" "C:\\logs\\report.v2 final.txt" "C:\\Program Files"';
  assert.equal(select(spaced,'report.txt'),'report.txt');
  assert.equal(select(spaced,'final'),'final.txt');
  assert.equal(select(spaced,'Files'),'Files');
  const punctuation = 'keep "C:\\logs\\snapshot!" "https://example.com/api/!" \'C:\\a\\b\'';
  assert.equal(select(punctuation,'snapshot'),'C:\\logs\\snapshot!');
  assert.equal(select(punctuation,'example'),'https://example.com/api/!');
  assert.equal(select(punctuation,'a\\b'),'C:\\a\\b');
  const list = root => Array.from({length:75},(_,index) => `'${root}\\folder\\file${String(index).padStart(3,'0')}.txt'`).join(',');
  assert.equal(select(list('C:'),'file065'),'C:\\folder\\file065.txt');
  assert.equal(select(list('\\\\server'),'file065'),'\\\\server\\folder\\file065.txt');
});
