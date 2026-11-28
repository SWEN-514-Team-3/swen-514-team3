const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
function setup(){
 const elements={}; const node=()=>({value:'',checked:false,children:[],files:[],replaceChildren(){this.children=[];},appendChild(n){this.children.push(n);},setAttribute(){},scrollIntoView(){}});
 const context=vm.createContext({document:{getElementById:id=>elements[id]??=node(),createElement:node,createTextNode:text=>({textContent:text})},window:{confirm:()=>true},console});
 vm.runInContext(fs.readFileSync('main.js','utf8'),context);
 context.activeMeeting={id:'meeting',title:'Sync'};
 const calls=[];context.requestAPI=async(path,opts)=>{calls.push({path,body:opts?.body&&JSON.parse(opts.body)});return {aiResultId:'draft',summary:'Reviewed login.',actions:[]};};
 return {context,elements,calls,get:id=>context.document.getElementById(id)};
}
test('transcript flows into notes, then approved notes go directly to AI',async()=>{
 const s=setup();s.context.transcribeAudio=async()=>({transcript:'Alex tested login.'});
 await s.context.runTranscribe(true);assert.equal(s.get('detailNotes').value,'Alex tested login.');assert.equal(s.get('notesApproved').checked,false);
 s.get('notesApproved').checked=true;await s.context.saveNotes(true);await s.context.runAI();
 assert.equal(s.calls[1].body.text,'Alex tested login.');assert.equal(s.calls[1].body.workspace,true);assert.equal(s.get('aiResult').value,'Reviewed login.');
});
test('unapproved notes cannot generate; editing invalidates draft and sharing',async()=>{
 const s=setup();await s.context.runAI();assert.equal(s.calls.length,0);
 s.context.aiResultId='old';s.context.reviewedSummary='old';s.context.notesChanged();assert.equal(s.context.aiResultId,null);assert.equal(s.get('sendRecap').disabled,true);
});
test('review requires resolving actions and sharing requires saved review',async()=>{
 const s=setup();s.context.aiResultId='draft';s.get('aiResult').value='Summary';s.get('summaryApproved').checked=true;s.context.proposedActions=[{state:'draft'}];
 await s.context.reviewAI();await s.context.sendRecap();assert.equal(s.calls.length,0);
 s.context.proposedActions[0].state='dismissed';await s.context.reviewAI();assert.equal(s.calls[0].path,'/ai-results/draft');
 s.get('recipients').value='alex@example.com';await s.context.sendRecap();assert.equal(s.calls[1].body.summary,'Summary');
 s.context.draftChanged();await s.context.sendRecap();assert.equal(s.calls.length,2);
});
test('generation errors are readable and unlock controls',async()=>{
 const s=setup();s.context.approvedNotes='notes';s.get('detailNotes').value='notes';s.get('notesApproved').checked=true;s.context.requestAPI=async()=>{throw Error('AI unavailable');};
 await s.context.runAI();assert.match(s.get('aiStatus').textContent,/AI unavailable/);assert.equal(s.get('aiStatus').className,'status error');assert.equal(s.context.busy,false);
});
test('signout during transcription prevents stale text returning',async()=>{
 const s=setup();let resolve;s.context.transcribeAudio=()=>new Promise(r=>resolve=r);const pending=s.context.runTranscribe(true);s.context.clearLists();resolve({transcript:'private text'});await pending;assert.equal(s.get('detailNotes').value,'');
});
