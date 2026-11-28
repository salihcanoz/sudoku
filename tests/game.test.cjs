const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
function element(){return {children:[],dataset:{},hidden:false,value:'Medium',classList:{add(){},remove(){},toggle(){},contains(){return false;}},setAttribute(){},addEventListener(k,f){(this.listeners||={})[k]=f;},append(v){this.children.push(v);},contains(){return false;},focus(){},replaceChildren(){this.children=[];},showModal(){this.open=true;},close(){this.open=false;}};}
const storage=new Map();
const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);};
const context=vm.createContext({console,document:{getElementById:get,createElement:element,querySelectorAll:()=>[],querySelector:()=>element(),documentElement:element(),addEventListener(){},activeElement:{tagName:'BODY'}},window:{addEventListener(){}},localStorage:{getItem(k){return storage.get(k)??null;},setItem(k,v){storage.set(k,v);}},matchMedia:()=>({addEventListener(){}}),setInterval(){},setTimeout(){},clearTimeout(){},t:(s,p={})=>s.replace(/\{(\w+)\}/g,(_,k)=>p[k]??'')});
for(const file of ['logic.js','puzzles.js','script.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context);
assert.equal(get('board').children.length,81);
for(const level of ['Easy','Medium','Hard','Expert']){
 get('difficulty').value=level;
 for(let i=0;i<10;i++){vm.runInContext('newGame()',context);assert.equal(vm.runInContext('SudokuLogic.grade(puzzle).level',context),level);assert.ok(vm.runInContext('puzzle.filter(Boolean).length===SudokuLogic.clueLimits[$(\'difficulty\').value]',context));assert.equal(vm.runInContext('SudokuLogic.matchesLevel($(\'difficulty\').value,SudokuLogic.grade(puzzle))',context),true);if(level==='Expert')assert.equal(vm.runInContext('SudokuLogic.grade(puzzle).rank',context),4);}
}
// Reach an elimination, apply it through the UI, then undo and erase.
vm.runInContext(`{
 const seeds=SudokuPuzzles.Expert;const g=SudokuLogic.grade(seeds[0].split('').map(Number));
 values=seeds[0].split('').map(Number);puzzle=[...values];solution=g.solution;notes=Array.from({length:81},()=>new Set());candidateExclusions=[];
 for(const step of g.steps){if(step.removals)break;values[step.index]=step.number;}
 render();showHint();
}`,context);
assert.equal(vm.runInContext('!!currentHint.removals',context),true);
assert.equal(vm.runInContext('highlightedNumber===currentHint.removals[0].number',context),true,'Removal hints highlight the candidate across the board');
get('hint-apply').onclick();assert.ok(vm.runInContext('candidateExclusions.length',context)>0);
assert.ok(JSON.parse(storage.get('clear-sudoku')).candidateExclusions.length>0);
get('undo').onclick();assert.equal(vm.runInContext('candidateExclusions.length',context),0);
// Manual pencil removals feed hints, persist, and can be undone or added back.
vm.runInContext(`
 showHint();globalThis.manualRemoval={...currentHint.removals[0]};
 selected=manualRemoval.index;notes[selected].add(manualRemoval.number);noteMode=true;
 enter(manualRemoval.number);
`,context);
assert.equal(vm.runInContext('candidateExclusions.some(r=>r.index===manualRemoval.index&&r.number===manualRemoval.number)',context),true);
assert.ok(JSON.parse(storage.get('clear-sudoku')).candidateExclusions.some(r=>r.index===vm.runInContext('manualRemoval.index',context)&&r.number===vm.runInContext('manualRemoval.number',context)));
assert.equal(vm.runInContext('findHint(values)?.removals?.some(r=>r.index===manualRemoval.index&&r.number===manualRemoval.number)||false',context),false);
get('undo').onclick();
assert.equal(vm.runInContext('notes[manualRemoval.index].has(manualRemoval.number)&&candidateExclusions.length===0',context),true);
vm.runInContext('selected=manualRemoval.index;enter(manualRemoval.number);enter(manualRemoval.number);',context);
assert.equal(vm.runInContext('notes[manualRemoval.index].has(manualRemoval.number)&&candidateExclusions.length===0',context),true);
vm.runInContext('noteMode=false;',context);
// Clicking a visible pencil candidate removes it, with Notes mode on or off.
vm.runInContext('selected=manualRemoval.index;notes[selected].add(manualRemoval.number);noteMode=false;render();',context);
const candidateIndex=vm.runInContext('manualRemoval.index',context);
const candidateNumber=vm.runInContext('manualRemoval.number',context);
get('board').children[candidateIndex].children[0].children[candidateNumber-1].onclick({stopPropagation(){}});
assert.equal(vm.runInContext('!notes[manualRemoval.index].has(manualRemoval.number)&&!noteMode',context),true,'Pencil digits are removable outside Notes mode');
get('undo').onclick();
vm.runInContext('noteMode=true;render();',context);
let stopped=false;
get('board').children[candidateIndex].children[0].children[candidateNumber-1].onclick({stopPropagation(){stopped=true;}});
assert.ok(stopped);
assert.equal(vm.runInContext('!notes[manualRemoval.index].has(manualRemoval.number)&&noteMode&&candidateExclusions.some(r=>r.index===manualRemoval.index&&r.number===manualRemoval.number)',context),true);
get('undo').onclick();vm.runInContext('noteMode=false;',context);
assert.equal(vm.runInContext('notes[manualRemoval.index].has(manualRemoval.number)&&candidateExclusions.length===0',context),true);
for(const state of ['paused','finished','completing']){
 vm.runInContext(state+'=true;removeCandidate(manualRemoval.index,manualRemoval.number);',context);
 assert.equal(vm.runInContext('notes[manualRemoval.index].has(manualRemoval.number)&&candidateExclusions.length===0',context),true);
 vm.runInContext(state+'=false;',context);
}
// Quick notes fills the board without changing values, mode, or hint eliminations.
vm.runInContext(`
 notes=Array.from({length:81},()=>new Set());
 showHint();candidateExclusions=currentHint.removals.map(r=>({...r}));
 notes=Array.from({length:81},()=>new Set());
`,context);
const beforeQuick=vm.runInContext('JSON.stringify({values,notes:notes.map(s=>[...s]),candidateExclusions,noteMode})',context);
get('quick-notes').onclick();
assert.equal(vm.runInContext(`notes.every((set,i)=>{
 const expected=SudokuLogic.candidates(values)[i];
 for(const r of candidateExclusions)if(r.index===i)expected.delete(r.number);
 return set.size===expected.size&&[...set].every(n=>expected.has(n));
})`,context),true);
assert.equal(vm.runInContext('JSON.stringify(values)',context),JSON.stringify(JSON.parse(beforeQuick).values));
assert.equal(vm.runInContext('noteMode',context),JSON.parse(beforeQuick).noteMode);
assert.ok(JSON.parse(storage.get('clear-sudoku')).notes.some(set=>set.length));
const filled=vm.runInContext('JSON.stringify(notes.map(s=>[...s]))',context);
const historySize=vm.runInContext('history.length',context);
get('quick-notes').onclick();assert.equal(vm.runInContext('history.length',context),historySize,'Repeated fill must not create another undo step');
get('undo').onclick();
assert.equal(vm.runInContext('JSON.stringify({values,notes:notes.map(s=>[...s]),candidateExclusions,noteMode})',context),beforeQuick);
for(const state of ['paused','finished']){
 vm.runInContext(state+'=true',context);get('quick-notes').onclick();
 assert.equal(vm.runInContext('JSON.stringify({values,notes:notes.map(s=>[...s]),candidateExclusions,noteMode})',context),beforeQuick);
 vm.runInContext(state+'=false',context);
}
// Notes that rule out the answer produce a notes hint, never a wrong placement or a mistake.
vm.runInContext(`{
 newGame();const c=SudokuLogic.candidates(values);
 globalThis.badCell=values.findIndex((v,k)=>!v&&c[k].size>=2);
 notes[badCell].add([...c[badCell]].find(n=>n!==solution[badCell]));selected=badCell;showHint();
}`,context);
assert.equal(vm.runInContext('currentHint.kind==="notes"&&currentHint.index===badCell',context),true);
get('hint-apply').onclick();
assert.equal(vm.runInContext('mistakes===0&&!values[badCell]&&notes[badCell].has(solution[badCell])',context),true);
vm.runInContext('noteMode=true;selected=badCell;enter(solution[badCell]);noteMode=false;showHint();',context);
assert.equal(vm.runInContext('currentHint.kind==="notes"&&currentHint.index===badCell',context),true,'A removed correct candidate is caught');
get('undo').onclick();vm.runInContext('showHint()',context);
assert.notEqual(vm.runInContext('currentHint.kind',context),'notes');
// Changing difficulty mid-game asks first; cancelling keeps the game and restores the selector.
get('difficulty').value='Hard';vm.runInContext('newGame();seconds=5;',context);get('dialog').close();
const inProgress=vm.runInContext('JSON.stringify(puzzle)',context);
get('difficulty').value='Easy';get('difficulty').onchange();
assert.ok(get('dialog').open);assert.equal(get('dialog-close').dataset.message,'Keep playing');
assert.equal(vm.runInContext('JSON.stringify(puzzle)',context),inProgress,'No new game before confirmation');
get('dialog-close').onclick();get('dialog').listeners.close();
assert.equal(get('difficulty').value,'Hard');assert.equal(JSON.parse(storage.get('clear-sudoku')).difficulty,'Hard');
get('difficulty').value='Easy';get('difficulty').onchange();get('dialog-action').onclick();get('dialog').listeners.close();
assert.equal(get('difficulty').value,'Easy');
assert.equal(vm.runInContext('seconds===0&&SudokuLogic.grade(puzzle).level',context),'Easy');
// A fresh game needs no confirmation, and the win/loss dialog keeps its own labels.
get('difficulty').value='Medium';get('difficulty').onchange();
assert.ok(!get('dialog').open);assert.equal(vm.runInContext('SudokuLogic.grade(puzzle).level',context),'Medium');
// Typing a note digit on a filled square changes nothing and adds no undo step.
vm.runInContext('selected=values.findIndex(v=>!v);enter(solution[selected]);noteMode=true;',context);
const filledState=vm.runInContext('JSON.stringify({values,notes:notes.map(s=>[...s]),size:history.length})',context);
vm.runInContext('enter(solution[selected]%9+1);',context);
assert.equal(vm.runInContext('JSON.stringify({values,notes:notes.map(s=>[...s]),size:history.length})',context),filledState);
vm.runInContext('noteMode=false;',context);
console.log('Passed initialization, 40 rated new games, candidate hints, Quick notes, persistence, pause/finish guards, difficulty confirmation, and undo.');
