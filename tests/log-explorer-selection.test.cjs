'use strict';
// What clicks select in Log Explorer. The cases follow the tests of the native version of the app.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { functions } = require('./helpers/html-app.cjs');
const storage = ['createTextPart','createTextStage','createViewStage','findRowAtPosition','findStagePart','getStageLineLength','getStageLine','checkTextLength','ensureStageText','getStageTextChunks','comparePoints'];
const selection = ['lazily','getStageSource','createStageSource','getClickArea','isEscapedAt','isQuoteCharacter','opensQuote','createCommentReader','findBetween','findQuotationEnd','findOpenQuote','findQuote','findQuotationAtQuote','findQuotationsAround','crossesTag','findBracketPairs','getHiddenMarkup','scanMarkup','findObjectMembers','isInsideWord','findTokensAround','findValueEnd','trimTrailingPunctuation','getRootedPathPattern','getTokenPatterns','chooseGuidGroup','chooseDateTimeComponent','chooseLineToken','getLeadingTokenLength','chooseWhitespace','isFieldKeyCharacter','isFieldGap','skipFieldGaps','trimFieldGaps','findFieldKeyStart','startsWithField','findUnquotedValueEnd','findJsonEnd','startsWithOperator','findFieldValueEnd','readContext','isTopLevel','hasAdjacentField','isTimestamped','findLogField','findColonFieldBounds','startsWithColonField','findColonField','findOperatorAt','opensAngle','closesAngle','endsAngle','findExpressionStart','findExpressionEnd','chooseExpression','findPairOfClosingBracket','chooseLogField','growLogField','findAttribute','getRangeLength','rangesEqual','rangeContains','rangeContainsPosition','getContentRange','getStructures','getRangesAround','chooseDirectContent','getElementExpansions','getTopLevelExpansions','chooseExpansion','pickRange','chooseReduction','chooseWithDelimiters','readDistantStructures','startsWithMarkup','getDistantStructures','chooseDistantRange','getKeyKind','chooseColonRange','chooseClickRange'];
const defaults = {SELECTION_AREA_WHOLE:8 * 1024 * 1024,SELECTION_AREA_REACH:1024 * 1024,LOG_ROW_LIMIT:1024 * 1024,EXPRESSION_LIMIT:8 * 1024 * 1024,MAX_TEXT_LENGTH:2 ** 29 - 24};
// With a small area read around a click, structures reach out of it and are looked for in all rows
const small = {SELECTION_AREA_WHOLE:0,SELECTION_AREA_REACH:400};
// Clicks at the first "needle" of a row, or at a column: "+" is a plain click and "-" a click with Ctrl.
// Gives the texts selected by each of them.
function clicker(rows,sizes = {},kind = 'text') {
  const state = {clickCache:{}};
  const scope = functions('LogExplorer.html',[...storage,...selection],{...defaults,...sizes,state});
  const half = Math.ceil(rows.length / 2);
  const parts = kind === 'text' || rows.length === 1 ? [rows] : [rows.slice(0,half),rows.slice(half)];
  let stage = scope.createTextStage(parts.map(part => scope.createTextPart(part.join('\n'))),'t');
  if (kind === 'view') stage = scope.createViewStage(stage,Uint32Array.from(rows,(_,row) => row),'v');
  const ranges = (row,place,steps = '+',start = null) => {
    const col = typeof place === 'number' ? place : rows[row].indexOf(place);
    assert.notEqual(col,-1,place);
    let current = start && {startRow:start[0],startCol:start[1],endRow:start[2],endCol:start[3]};
    return [...steps].map(step => {
      const range = scope.chooseClickRange(stage,{row,col},current,step === '-');
      current = range && {startRow:range.start.row,startCol:range.start.col,endRow:range.end.row,endCol:range.end.col};
      return current && Object.values(current);
    });
  };
  const textOf = ([startRow,startCol,endRow,endCol]) => rows.slice(startRow,endRow + 1).map((line,index) => line.slice(index ? 0 : startCol,startRow + index === endRow ? endCol : undefined)).join('\n');
  const texts = (...args) => ranges(...args).map(range => range && textOf(range));
  return {state,ranges,texts,text:(...args) => texts(...args).at(-1)};
}
function check(rows,cases) {
  const {text} = clicker(rows);
  for (const [row,needle,expected] of cases) assert.equal(text(row,needle),expected,needle);
}
const kinds = ['text','parts','view'];
test('a click selects the value under the pointer, also an identifier of any alphabet', () => {
  check([
    '2026-03-13T09:14:02.105Z ERROR api.Checkout id=823 took 12.5ms from 10.0.0.7',
    'GET https://example.com/a?b=1 C:\\logs\\app.log 1.2.3-beta 3f2504e0-4f89-11d3-9a0c-0305e82c3301',
    '13.3.2026 10:02 /var/log/syslog count=0x1F žluťoučký_kůň Přepočet.phase 2026-03-13č',
    'plugin 11ty__eleventy-img enabled in 12ms'
  ],[
    [0,'03-13','2026-03-13T09:14:02.105Z'],[0,'ERROR','ERROR'],[0,'Checkout','api.Checkout'],[0,'823','823'],[0,'12.5','12.5'],[0,'0.0.7','10.0.0.7'],
    [1,'example','https://example.com/a?b=1'],[1,'logs','C:\\logs\\app.log'],[1,'2.3','1.2.3-beta'],[1,'4f89','3f2504e0-4f89-11d3-9a0c-0305e82c3301'],
    [2,'3.2026','13.3.2026 10:02'],[2,'log/','/var/log/syslog'],[2,'0x1F','0x1F'],[2,'kůň','žluťoučký_kůň'],[2,'epo','Přepočet'],[2,'13č','2026-03-13č'],
    [3,'11ty','11ty__eleventy-img'],[3,'eleventy','11ty__eleventy-img'],[3,'-img','11ty__eleventy-img'],[3,'img','11ty__eleventy-img'],[3,'12ms','12ms']
  ]);
});
test('Ctrl+click selects the smallest useful part', () => {
  const {text} = clicker(['2026-03-13T09:14:02.105Z 3f2504e0-4f89-11d3-9a0c-0305e82c3301 api.Checkout 11ty__eleventy-img C:\\Program Files\\x']);
  for (const [needle,expected] of [['03-13','03'],['14:02','14'],['4f89','4f89'],['Checkout','Checkout'],['img','img'],['eleventy','11ty__eleventy'],['Files','Files']]) assert.equal(text(0,needle,'-'),expected,needle);
});
test('whitespace is selected with the line break it touches', () => {
  const {ranges} = clicker(['first   second','    indented','','last  ']);
  for (const [row,col,expected] of [[0,6,[0,5,0,8]],[1,2,[0,14,1,4]],[2,0,[2,0,3,0]],[3,20,[3,4,3,6]],[0,40,[0,14,0,14]]]) assert.deepEqual(ranges(row,col),[expected]);
});
test('quotes and brackets select their content, then themselves', () => {
  const {texts} = clicker(['call(a, [1, 2], "x y") {"k": "v"}']);
  assert.deepEqual(texts(0,'"x','++'),['x y','"x y"']);
  assert.deepEqual(texts(0,'(a','++'),['a, [1, 2], "x y"','(a, [1, 2], "x y")']);
  assert.deepEqual(texts(0,'[1','++'),['1, 2','[1, 2]']);
  assert.deepEqual(texts(0,'{"k'),['"k": "v"']);
});
test('a click in the selection grows it through members of JSON objects and Ctrl+click shrinks it back', () => {
  const {texts} = clicker(['x {"user": {"name": "Ann Lee", "id": 7}} y']);
  const steps = ['Ann','Ann Lee','"Ann Lee"','"name": "Ann Lee"','"name": "Ann Lee", "id": 7','{"name": "Ann Lee", "id": 7}','"user": {"name": "Ann Lee", "id": 7}'];
  assert.deepEqual(texts(0,'Ann','+++++++------'),[...steps,...steps.slice(0,-1).reverse()]);
});
test('a JSON value or key grows to its member before the object', () => {
  const content = '"id": 7, "name": "Ann", "tags": ["a", "b"], "user": {"x": null}';
  const {texts} = clicker([`{${content}}`]);
  assert.deepEqual(texts(0,'7','+++'),['7','"id": 7',content]);
  assert.deepEqual(texts(0,'name','+++'),['name','"name"','"name": "Ann"']);
  assert.deepEqual(texts(0,'"a"','+++++'),['a','"a"','"a", "b"','["a", "b"]','"tags": ["a", "b"]']);
  assert.deepEqual(texts(0,'null','++++'),['null','"x": null','{"x": null}','"user": {"x": null}']);
});
test('a member of an object in a log has a bare key', () => {
  const {text,texts} = clicker(['[03/13/2026 00:00:00 INF  [ { Id: 1001, Name: "Http Request" }] Ok [statusCode=200]']);
  const member = 'Name: "Http Request"';
  assert.deepEqual(texts(0,'Name','+++--'),['Name',member,' Id: 1001, Name: "Http Request" ',member,'Name']);
  assert.equal(text(0,': "Http'),member);
  assert.deepEqual(texts(0,'1001','++'),['1001','Id: 1001']);
  const code = clicker(['if (ok) { retry: run(); }','use { Type::member other }','{x: 1, "y" 2: 3}']);
  assert.deepEqual(code.texts(0,'retry','++'),['retry',' retry: run(); ']);
  assert.notEqual(code.text(0,': run'),'retry: run();');
  assert.equal(code.text(1,'::'),'Type::member');
  assert.notEqual(code.text(2,': 1'),'x: 1');
  assert.notEqual(code.text(2,': 3'),'"y" 2: 3');
});
test('a colon selects the member of an object', () => {
  const {text,texts} = clicker(['log {\'id\': 7, "url": "http://a:80", "at": 12:30} f(a: 1)','{','  "list": [','    1','  ],','  "k" : "v"','}']);
  for (const [row,needle,expected] of [[0,': 7',"'id': 7"],[0,': "http','"url": "http://a:80"'],[0,': 12','"at": 12:30'],[2,': [','"list": [\n    1\n  ]'],[5,': ','"k" : "v"']]) assert.equal(text(row,needle),expected,needle);
  for (const [needle,other] of [[':30','"at": 12:30'],[':80','"url": "http://a:80"'],[': 1)','a: 1']]) assert.notEqual(text(0,needle),other,needle);
  assert.deepEqual(texts(0,': "http','+-'),['"url": "http://a:80"','"url": "http://a:80"']);
});
test('text between two strings is not in quotes, a string with a colon is', () => {
  const {text,texts} = clicker(['warn ": retry," after','{"key"','  : 1, "b": 2}','["hello,", ": retry"]','["hello,",": retry"]','["hello,", 1, ": retry"]']);
  assert.deepEqual(texts(0,'retry','++'),['retry',': retry,']);
  assert.equal(text(2,': 1'),'"key"\n  : 1');
  for (const row of [3,4,5]) assert.deepEqual(texts(row,'retry','++'),['retry',': retry']);
});
test('a colon selects a plain log field and keeps other values with colons', () => {
  check([
    'INFO Name: "Http Request" id=1001','INFO Id: 1001, Status: ready','2026-03-13 00:00:00 INFO Result: OK','Status : ready','https://example.com:8080/health C:\\logs\\app.log Type::member',
    'Name: ESET Security, Path: C:\\Program Files\\ESET\\ESET Security\\ekrn.exe, Time: 1','INFO Started: 13.3.2026 10:02, Status: ok','INFO Id: 1001 Status: ready','Exception: System.IO.FileNotFoundException: Could not find file'
  ],[
    [0,': "Http','Name: "Http Request"'],[1,': 1001','Id: 1001'],[1,': ready','Status: ready'],[2,': OK','Result: OK'],[3,': ready','Status : ready'],[2,':00:','2026-03-13 00:00:00'],
    [4,'://','https://example.com:8080/health'],[4,':8080','https://example.com:8080/health'],[4,':\\logs','C:\\logs\\app.log'],[4,'::','Type::member'],
    [5,': C:\\P','Path: C:\\Program Files\\ESET\\ESET Security\\ekrn.exe'],[5,': 1','Time: 1'],[6,': 13','Started: 13.3.2026 10:02'],[6,': ok','Status: ok'],
    [7,': 1001','Id: 1001'],[7,': ready','Status: ready'],[8,': System','Exception: System.IO.FileNotFoundException']
  ]);
});
test('a label before prose, in quotes, brackets or markup is not a log field', () => {
  const {text,texts} = clicker([
    'INFO message="Name: not a field"','Name: ESET Security, Path: C:\\x','Error: Connection refused by peer','2026-03-13 00:00:00 ERROR Reason: The system cannot find the file specified.','  Description: Service started',
    'before <root>','  Name: "inside XML"','</root>','function(','  Name: "inside parentheses"',')'
  ]);
  for (const [row,needle,other] of [[0,': not','Name: not'],[1,': ESET','Name: ESET'],[2,': Conn','Error: Connection'],[3,': The','Reason: The'],[4,': Serv','Description: Service'],[6,': "in','Name: "inside XML"'],[9,': "in','Name: "inside parentheses"']]) assert.notEqual(text(row,needle),other,needle);
  assert.deepEqual(texts(6,'Name','++'),['Name','\n  Name: "inside XML"\n']);
});
test('an equals sign selects one log field', () => {
  const gates = '{"pixelValidation":false,"other":[{"text":"a \\"quote\\", then }"}]}';
  check([
    `2026-11-11 23:24:28 [info] [chicago] GrowthBook chicago_config: raw=undefined → enabled=false allowed=true subGates=${gates}`,
    '2026-11-11 23:24:28 [info] before="with spaces" status=ready payload=["a, b", {"ok":true}] after=\'escaped\\\' quote\'',
    'raw=undefined→enabled=false payload={"text":"a=b"} value=true',
    '2026-11-03 23:26:52.234 UI    update user sort=+LastChangeTime rows=4668: wait 0 ms, reason=filter, cache=miss, query 84 ms',
    'Přepočet phase=load tasks=-12: hotovo',
    '[2025-11-18 10:43:59] Unable to resurrect NewSystem object. hr=0x80070002',
    '2026-03-13 10:00:00 INFO path=C:\\Program Files\\App\\app.log started=2026-03-13 10:02:00 user=bob',
    '2026-03-13 10:00:00 INFO files=C:\\a.log,C:\\b.log url=http://a/b,c=1',
    '{"message":"sort=fast rows=4668: wait 0 ms"}'
  ],[
    [0,'=undefined','raw=undefined'],[0,'=false','enabled=false'],[0,'=true','allowed=true'],[0,'={',`subGates=${gates}`],
    [1,'=ready','status=ready'],[1,'=[','payload=["a, b", {"ok":true}]'],[1,"='","after='escaped\\' quote'"],
    [2,'=undefined','raw=undefined'],[2,'=false','enabled=false'],[2,'=true','value=true'],
    [3,'=filter','reason=filter'],[3,'=miss','cache=miss'],[3,'=4668','rows=4668'],[4,'=-12','tasks=-12'],[5,'=0x','hr=0x80070002'],
    [6,'=C:','path=C:\\Program Files\\App\\app.log'],[6,'=2026','started=2026-03-13 10:02:00'],[6,'=bob','user=bob'],[7,'=C:','files=C:\\a.log'],[7,'=http','url=http://a/b'],
    [8,'=4668','{"message":"sort=fast rows=4668: wait 0 ms"}']
  ]);
});
test('an equals sign selects audit fields and the fields in their quoted messages', () => {
  const message = 'op=PAM:setcred grantors=pam_permit acct="gdm-greeter" hostname=fedora addr=? terminal=/dev/tty1 res=success';
  for (const separator of ['\x1d','']) check([
    `type=CRED_DISP msg=audit(1790879654.546:187): pid=1554 uid=0 subj=system_u:system_r:xdm_t:s0-s0:c0.c1023 msg='${message}'${separator}UID="root" AUID="unset"`,
    'type=BPF msg=audit(1790879667.925:192): prog-id=81 op=UNLOAD'
  ],[
    [0,'=CRED','type=CRED_DISP'],[0,'=audit','msg=audit(1790879654.546:187)'],[0,'=1554','pid=1554'],[0,'=0 ','uid=0'],[0,'=system_u','subj=system_u:system_r:xdm_t:s0-s0:c0.c1023'],[0,"='",`msg='${message}'`],
    [0,'=PAM','op=PAM:setcred'],[0,'=pam_','grantors=pam_permit'],[0,'="gdm','acct="gdm-greeter"'],[0,'=?','addr=?'],[0,'=/dev','terminal=/dev/tty1'],[0,'=success','res=success'],
    [0,'="root','UID="root"'],[0,'="unset','AUID="unset"'],[1,'=81','prog-id=81'],[1,'=UNLOAD','op=UNLOAD']
  ]);
});
test('a log field grows to the expression it starts on the next click', () => {
  const rows = [
    'evaluation a=b + 1','total=items','    .sum();','retry=3 limit=5','a=b + 1 retry=3 limit=5','ok=count < limit','ok=count >= limit next=1','ok=count != 0','<input type=checkbox />',
    'ok=count>limit && ready','a=b + compute(1, retry=3) next=1','ok=count + offset==0','chain=x => y=>x+y'
  ].map(row => row[0] === ' ' ? row : '2026-11-11 23:24:28 [debug] ' + row);
  const {texts} = clicker(rows);
  for (const [row,needle,...expected] of [
    [0,'=b','a=b','a=b + 1','a=b + 1'],[1,'=items','total=items','total=items\n    .sum()'],[3,'=3','retry=3','retry=3'],[4,'=b','a=b','a=b + 1'],[5,'=count','ok=count','ok=count < limit'],
    [6,'=count','ok=count','ok=count >= limit'],[7,'=count','ok=count','ok=count != 0'],[8,'=checkbox','type=checkbox','input type=checkbox /'],[9,'=count','ok=count>limit','ok=count>limit && ready'],
    [10,'=b','a=b','a=b + compute(1, retry=3)'],[11,'=count','ok=count','ok=count + offset==0'],[12,'=x','chain=x','chain=x => y=>x+y']
  ]) assert.deepEqual(texts(row,needle,'+'.repeat(expected.length)),expected);
});
test('an operator selects the expression around it, also over more rows', () => {
  check([
    'set(a = b + 1, c == d); user.name = getName(x, y);','let total=items','    .map(f)','    .sum();','ready ? rows=4668: fallback;',
    'let values = HashMap::<','    String,','    usize,','>::new();','let ok = x<5 && y','next();','var d = new Dictionary<string,','    int','>();','let x: u32 = 5;',
    "2025-11-18 10:37:01, Info  Source OS: Host SKU Info: Edition = 'Professional', Edition Type = 'Client', Installation Type = 'Client'","text = don't stop here",'next row'
  ],[
    [0,'= b','a = b + 1'],[0,'== d','c == d'],[0,'= getName','user.name = getName(x, y)'],[1,'=items','let total=items\n    .map(f)\n    .sum()'],[4,'=4668','ready ? rows=4668: fallback'],
    [5,'= Hash','let values = HashMap::<\n    String,\n    usize,\n>::new()'],[9,'= x','let ok = x<5 && y'],[11,'= new','var d = new Dictionary<string,\n    int\n>()'],[14,'= 5','let x: u32 = 5'],
    [15,"= 'Pro","Edition = 'Professional'"],[15,"= 'Client', I","Edition Type = 'Client'"],[16,"= don","text = don't stop here"]
  ]);
});
test('an equals sign in a tag selects its attribute', () => {
  const {text,texts} = clicker([`  <member name="T:Android.Manifest" other='x > y'>`,'  <option selected value=android>','  </option>','  </member>','<option sort=fast rows=4668: selected>','<entry','  xml:lang','    =',"    'cs'",'/>']);
  assert.deepEqual(texts(0,'="','++'),['name="T:Android.Manifest"',`member name="T:Android.Manifest" other='x > y'`]);
  for (const [row,needle,expected] of [[0,"='","other='x > y'"],[0,'"T:','T:Android.Manifest'],[1,'=android','value=android'],[4,'=4668','rows=4668:'],[7,'=',"xml:lang\n    =\n    'cs'"]]) assert.equal(text(row,needle),expected,needle);
});
test('tags and CDATA select their content and grow to the element', () => {
  const items = '\n  <item id="1">one</item>\n  <item id="2">two</item>\n';
  const {text,texts} = clicker(['<root>','  <item id="1">one</item>','  <item id="2">two</item>','</root>']);
  assert.equal(text(1,'<item'),'item id="1"');
  assert.deepEqual(texts(1,'one','++++'),['one','<item id="1">one</item>',items,`<root>${items}</root>`]);
  const cdata = clicker(['<root>','  <member label="příliš > krátký">','    <![CDATA[','      needle </root>','    ]]>','  </member>','</root>']);
  assert.equal(cdata.text(1,'"příliš'),'příliš > krátký');
  assert.deepEqual(cdata.texts(3,'needle','+++'),['needle','\n      needle </root>\n    ','<![CDATA[\n      needle </root>\n    ]]>']);
  // A comparison before a tag does not open one
  assert.equal(clicker(['ok=count<limit \'it <b>x</b>']).text(0,'<b>'),'b');
});
test('quotes of different tags do not enclose the text between them', () => {
  const open = '<para tool="javadoc-to-mdoc">';
  const body = 'This property controls which <c>jclass</c> is provided to methods like <see cref="M:Example" />.';
  const {texts} = clicker(['<remarks>',`  ${open}${body}</para>`,'</remarks>','<para tool="example">Say "provided by <c>jclass</c>" here.</para>']);
  assert.deepEqual(texts(1,'provided','+++-'),['provided',body,`${open}${body}</para>`,body]);
  assert.deepEqual(texts(3,'provided','++'),['provided','provided by <c>jclass</c>']);
});
test('brackets pair by their kind and an apostrophe inside a word does not hide them', () => {
  const {texts} = clicker(["Can't open (some [file]) now",'"(not)" (a]b)']);
  assert.deepEqual(texts(0,'(','++'),['some [file]','(some [file])']);
  assert.deepEqual(texts(0,'[','++'),['file','[file]']);
  assert.deepEqual(texts(1,'(a','++'),['a]b','(a]b)']);
});
test('a space after < makes a comparison rather than a tag', () => {
  const {text} = clicker(['<input type=checkbox /> <!DOCTYPE html> <?xml version="1.0"?>','ok=count < limit','ok=count > limit b < c']);
  assert.equal(text(0,'<input'),'input type=checkbox /');
  assert.equal(text(0,'<?xml'),'?xml version="1.0"?');
  assert.equal(text(1,'<'),null);
  assert.equal(text(2,'>'),null);
});
test('structures that reach out of the area around a click are found in all rows', () => {
  const padding = Array(80).fill('        "fake \\" ] } )",');
  const rows = ['INFO result({','    "items": [',...padding,'        needle',...padding,'    ]','}) done'];
  const needle = padding.length + 2, last = rows.length - 1;
  const steps = [[needle,8,needle,14],[1,14,last - 1,4],[1,13,last - 1,5],[1,4,last - 1,5],[0,13,last,0],[0,12,last,1],[0,11,last,2]];
  for (const kind of kinds) {
    const {ranges,text} = clicker(rows,small,kind);
    assert.deepEqual(ranges(needle,'needle','+++++++-----'),[...steps,...steps.slice(1,-1).reverse()],kind);
    assert.deepEqual(ranges(0,11),[[0,12,last,1]],kind);
    assert.equal(text(1,': ['),rows.slice(1,-1).join('\n').trim(),kind);
  }
});
test('members of a big JSON are found when it is one row and when it has many', () => {
  const sibling = '{"name":"příliš žluťoučký kůň \\"[{}]\\" it\'s, "}';
  for (const separator of ['','\n']) {
    const before = ['{"id":1,"plugins":[',...Array(60).fill(sibling + ',')], after = ['{"name":"clicked"},',...Array(60).fill(sibling + ','),sibling,'],"tail":2}'];
    const rows = [...before,...after].join(separator).split('\n');
    const text = rows.join('\n'), array = text.slice(18,text.lastIndexOf(']') + 1), row = separator ? before.length : 0;
    const steps = ['clicked','"clicked"','"name":"clicked"','{"name":"clicked"}',array.slice(1,-1),array,`"plugins":${array}`,text.slice(1,-1),text];
    for (const kind of kinds) {
      const click = clicker(rows,small,kind);
      assert.deepEqual(click.texts(row,'clicked','+++++++++------'),[...steps,...steps.slice(2,-1).reverse()],kind);
      assert.deepEqual(click.texts(0,18,'+++'),[array.slice(1,-1),array,`"plugins":${array}`],kind);
      assert.equal(click.text(0,':['),`"plugins":${array}`,kind);
    }
  }
});
test('a member is found when only one end of its object is far away', () => {
  const pad = Array(100).fill('  Another: 0,');
  const rows = ['{',...pad,'  Jméno: "Http Request",','  "": 7, "x": 1,',...pad,'  "end": 0','}'];
  const {text,texts} = clicker(rows,small);
  assert.deepEqual(texts(101,'méno','++'),['Jméno','Jméno: "Http Request"']);
  assert.equal(text(101,': "Http'),'Jméno: "Http Request"');
  assert.deepEqual(clicker(rows.map(row => row.replace('Another','"pad"').replace('Jméno','"Jméno"')),small).texts(102,'7','++'),['7','"": 7']);
  assert.deepEqual(clicker([`{"id": 7, "name": "x", "pad": "${'a'.repeat(2000)}"}`],small).texts(0,'7','++'),['7','"id": 7']);
});
test('a long row cut inside a string is still read right', () => {
  const strings = clicker([`{"pad": "${"a, b: 'c' ".repeat(200)}", "obj": {"id": 7, "name": "x"}}`],small);
  assert.deepEqual(strings.texts(0,'7','+++'),['7','"id": 7','"id": 7, "name": "x"']);
  assert.equal(strings.text(0,': "x'),'"name": "x"');
  // The cut would be at the quote that a backslash escapes
  const text = `\\" ${'c'.repeat(393)} {'a': 1} `;
  assert.equal(text.indexOf(':') - 1,400);
  const escaped = clicker([`{"pad": "${text}${'d'.repeat(900)}", "obj": {"id": 7}}`],small);
  assert.notEqual(escaped.text(0,': 1'),"'a': 1");
  assert.deepEqual(escaped.texts(0,'7','++'),['7','"id": 7']);
});
test('a quote can be far away on the same row', () => {
  for (const quote of ['"',"'",'`']) {
    const text = `ž ${quote}${' '.repeat(900)}\\${quote} needle ${' '.repeat(900)}${quote} end`;
    const needle = text.indexOf('needle'), close = text.length - 4;
    const {ranges} = clicker([text],small);
    assert.deepEqual(ranges(0,needle + 1,'+++-'),[[0,needle,0,needle + 6],[0,3,0,close - 1],[0,2,0,close],[0,3,0,close - 1]],quote);
    assert.deepEqual(ranges(0,2),[[0,3,0,close - 1]],quote);
  }
});
test('elements of a big XML grow to the one around them, not to the border of the area', () => {
  const siblings = Array(120).fill('    <member/>');
  const rows = ['<?xml version="1.0"?>','<doc>','  <members>','    <member>[</member>',...siblings,'    <member>needle</member>',...siblings,'    <member>]</member>','<![CDATA[','</members>',']]>','<!--','</doc>','-->','  </members>','</doc>'];
  const row = 124, last = rows.length - 1;
  const steps = [[row,12,row,18],[row,4,row,27],[2,11,last - 1,2],[2,2,last - 1,12],[1,5,last,0],[1,0,last,6]];
  for (const kind of kinds) assert.deepEqual(clicker(rows,small,kind).ranges(row,'needle','++++++-----+'),[...steps,...steps.slice(0,-1).reverse(),steps[1]],kind);
  for (const kind of kinds) assert.deepEqual(clicker(rows,small,kind).ranges(1,1,'+',[1,0,last,6]),[[0,0,last,6]],kind);
});
test('brackets in a log can enclose a whole piece of markup', () => {
  const padding = Array(100).fill('  text');
  const rows = ['INFO box(','<root>',...padding,'  needle',...padding,'</root>',') done'], last = rows.length - 1;
  assert.deepEqual(clicker(rows,small).ranges(102,'needle','+++++').slice(1),[[1,6,last - 1,0],[1,0,last - 1,7],[0,9,last,0],[0,8,last,1]]);
});
test('a click that needs no distant structure does not read all rows', () => {
  const rows = Array.from({length:300},(_,row) => `2026-11-25 12:${String(row % 60).padStart(2,'0')}:00 INFO Id: ${row}, Status: ready`);
  for (const [needle,expected] of [[':00 ','2026-11-25 12:30:00'],[': ready','Status: ready'],['INFO','INFO']]) {
    const {state,text} = clicker(rows,small);
    assert.equal(text(150,needle),expected);
    assert.equal(state.clickCache.distantStructures,undefined,needle);
  }
});
test('an expression ends where it does outside the area too', () => {
  const calls = ['  value = source',...Array(100).fill('    .map(f)'),'    .sum(); next'];
  assert.deepEqual(clicker(calls,small).ranges(0,8),[[0,2,101,10]]);
  const wide = `  value${' '.repeat(900)}==${' '.repeat(900)} result; next`;
  assert.deepEqual(clicker([wide],small).ranges(0,wide.indexOf('==') + 1),[[0,2,0,wide.indexOf(';')]]);
});
test('quick clicks grow the selection like slow ones and add no filter', () => {
  for (const detail of [1,2,3]) {
    const line = '{"name": "Ann"}', steps = [], stage = {lineCount:1};
    const state = {selection:null,operators:[]};
    const {ranges} = clicker([line]);
    const scope = functions('LogExplorer.html',['beginSelection'],{
      state,document:{activeElement:null},elements:{viewerViewport:{focus() {}}},getCurrentStageSync:() => stage,isViewportGutterClick:() => false,normalizeSelection:selection => selection,
      getRowAndColumnFromPointer:() => ({row:0,col:10}),setCursor() {},renderViewSoon() {},
      chooseClickRange:(_,{row,col},selection) => { const [range] = ranges(row,col,'+',selection); return {start:{row:range[0],col:range[1]},end:{row:range[2],col:range[3]}}; },
      applySelectionFromPoints:(start,end) => { state.selection = [start.row,start.col,end.row,end.col]; steps.push(line.slice(start.col,end.col)); }
    });
    for (let press = 1; press <= 3; press++) scope.beginSelection({button:0,detail:Math.min(press,detail),target:{closest:() => null},preventDefault() {}});
    assert.deepEqual(steps,['Ann','"Ann"','"name": "Ann"']);
    assert.deepEqual(state.operators,[]);
  }
});
test('comments in an object do not break its members', () => {
  const rows = [
    "{ // the user's own",
    '  "name": "Ann", // it\'s "here"',
    '  # one more (comment',
    "  max: 10, /* old: 5, */ 'min': 1,",
    '  /* two rows,',
    '     "x: 1, */',
    '  "id": 7 // last',
    '}'
  ];
  const content = rows.join('\n').slice(1,-1), padding = Array(40).fill('  pad: 0, // isn\'t "it');
  for (const [sizes,before,after] of [[{},[],[]],[small,padding,padding]]) for (const kind of kinds) {
    const all = [rows[0],...before,...rows.slice(1,-1),...after.length ? ['  , // end',...after] : [],'}'];
    const {texts,text} = clicker(all,sizes,kind);
    for (const [row,needle,member] of [[1,'Ann','"name": "Ann"'],[3,'10','max: 10'],[3,'1,',"'min': 1"],[6,'7','"id": 7']]) {
      const steps = texts(row + before.length,needle,'++++'), at = steps.indexOf(member);
      assert.notEqual(at,-1,`${member} is not in ${JSON.stringify(steps)}`);
      if (!before.length) assert.equal(steps[at + 1] ?? content,content,needle);
    }
    for (const [row,needle,member] of [[1,': ','"name": "Ann"'],[3,': 10','max: 10'],[3,': 1,',"'min': 1"],[6,': ','"id": 7']]) assert.equal(text(row + before.length,needle),member,kind);
  }
  check(['{','  // the user',"  name: 'Ann'",'}'],[[2,': ',"name: 'Ann'"]]);
  // An object that is commented out has members too
  assert.deepEqual(clicker(['{','  // "old": {"id": 5},','  "id": 7','}']).texts(1,'5','++'),['5','"id": 5']);
});
test('paths, URLs and colours in an object are not comments', () => {
  check(['{','  home: /*, url: //host/a, color: #fff, id: 7','}','{note: a // b # c, id: 7} {glob: */*, id: 8}'],[
    [1,': /*','home: /*'],[1,': //','url: //host/a'],[1,': #','color: #fff'],[1,': 7','id: 7'],
    [3,': a','note: a // b # c'],[3,': 7','id: 7'],[3,': */*','glob: */*'],[3,': 8','id: 8']
  ]);
});
test('a string can have a prefix', () => {
  const rows = ["got {u'name': u'Ann Lee', b'id': 7, rb'x': b'(y', N'z': [1]} it"];
  assert.deepEqual(clicker(rows).texts(0,'Lee','++++'),['Lee','Ann Lee',"'Ann Lee'","u'name': u'Ann Lee'"]);
  check(rows,[[0,': u',"u'name': u'Ann Lee'"],[0,': 7',"b'id': 7"],[0,': b',"rb'x': b'(y'"],[0,': [',"N'z': [1]"]]);
  assert.deepEqual(clicker(["WHERE name = N'Ann' AND (id = 7)"]).texts(0,'(','++'),['id = 7','(id = 7)']);
});
test('an apostrophe in a word does not quote', () => {
  const {texts} = clicker(["User's data: {'name': 'Ann', \"id\": 7} (can't [open] it)","l'objet {\"id\": 7} n'est pas","'a (b)' d'été (c)"]);
  assert.deepEqual(texts(0,'{','++'),["'name': 'Ann', \"id\": 7","{'name': 'Ann', \"id\": 7}"]);
  assert.deepEqual(texts(0,'open','++++'),['open','[open]',"can't [open] it","(can't [open] it)"]);
  assert.deepEqual(texts(1,'7','+++'),['7','"id": 7','{"id": 7}']);
  assert.deepEqual(texts(2,'b','+++'),['b','a (b)',"'a (b)'"]);
  assert.deepEqual(texts(2,'c','++'),['c','(c)']);
  // The area can start inside the row, right at the apostrophe
  for (let shift = 0; shift < 4; shift++) {
    const line = `{"a": 1, note: can't${' x'.repeat(300).slice(0,390 + shift)}, id: 7}`;
    assert.deepEqual(clicker([line],{SELECTION_AREA_WHOLE:0,SELECTION_AREA_REACH:200}).texts(0,'7','++'),['7','id: 7'],shift);
  }
});
test('quotes of one kind do not hide those of another', () => {
  const {texts} = clicker([`{v: "x", age: '# no', at: "y"}`,"{ /* 'a' b */ x: 1, /* 'c' */ y: 2 }"]);
  assert.deepEqual(texts(0,'no','++++'),['no','# no',"'# no'","age: '# no'"]);
  assert.deepEqual(texts(0,"'#",'+++'),['# no',"'# no'","age: '# no'"]);
  assert.deepEqual(texts(1,'1','+++'),['1','x: 1'," /* 'a' b */ x: 1, /* 'c' */ y: 2 "]);
});
