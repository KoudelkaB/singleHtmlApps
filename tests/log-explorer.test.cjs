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
test('number sorting keeps continuation lines attached to their original blocks and source ids', () => {
  const names = ['cloneSourceCatalog','buildLineStage','materializeStageLines','getStageLineSourceIds','getStageLineRowIds','getStageSourceCatalog','extractSortSlice','parseTypedValue','parseDateTime','parseTimeSpan','buildGroupedBlocks','compareValues','appendLineRange','applySort'];
  const scope = functions(file,names);
  const stage = scope.buildLineStage(['2 first','  detail','1 second'], 'input','input', {lineSourceIds:[0,0,1],lineRowIds:[10,11,20],sourceCatalog:[{label:'a'},{label:'b'}]});
  const output = scope.applySort(stage,{mode:'column',pos:0,len:1,valueType:'number',order:'asc'},'sort');
  assert.deepEqual(Array.from(output.lines),['1 second','2 first','  detail']);
  assert.deepEqual(Array.from(output.lineSourceIds),[1,0,0]);
  assert.deepEqual(Array.from(output.lineRowIds),[20,10,11]);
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
  const names = ['chooseLineTokenRange','chooseDateTimeComponentRange','chooseGuidGroupRange','addLineRegexCandidates','findValueEnd','isQuoteCharacter','trimTrailingPunctuation','getRootedPathPattern','textRangeLength'];
  const scope = functions(file,names,{
    getStageLine: (stage,row) => stage.lines[row],
    ensureStageIndex: () => ({lineStarts:[0]})
  });
  return (line,word,preferMinimal = false) => {
    const col = line.indexOf(word);
    assert.notEqual(col,-1,word);
    const range = scope.chooseLineTokenRange({lines:[line]},{row:0,col},preferMinimal);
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
test('a space after < makes a comparison rather than a tag', () => {
  const scope = functions(file,['isAngleTagContent']);
  for (const content of ['input type=checkbox /','/div','div','!DOCTYPE html','?xml version="1.0"','!-- note --']) assert.equal(scope.isAngleTagContent(content),true,content);
  for (const content of [' limit\nok=count ',' b and c ','']) assert.equal(scope.isAngleTagContent(content),false,content);
});
