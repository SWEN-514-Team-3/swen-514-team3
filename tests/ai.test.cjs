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
 s.context.resetRecapRecipients(['alex@example.com']);await s.context.sendRecap();assert.equal(s.calls[1].body.summary,'Summary');
 s.context.draftChanged();await s.context.sendRecap();assert.equal(s.calls.length,2);
});
test('generation errors are readable and unlock controls',async()=>{
 const s=setup();s.context.approvedNotes='notes';s.get('detailNotes').value='notes';s.get('notesApproved').checked=true;s.context.requestAPI=async()=>{throw Error('AI unavailable');};
 await s.context.runAI();assert.match(s.get('aiStatus').textContent,/AI unavailable/);assert.equal(s.get('aiStatus').className,'status error');assert.equal(s.context.busy,false);
});
test('signout during transcription prevents stale text returning',async()=>{
 const s=setup();let resolve;s.context.transcribeAudio=()=>new Promise(r=>resolve=r);const pending=s.context.runTranscribe(true);s.context.clearLists();resolve({transcript:'private text'});await pending;assert.equal(s.get('detailNotes').value,'');
});

test('recipient checklist defaults selected and sends only checked addresses',async()=>{
 const s=setup();s.context.resetRecapRecipients(['Alice@example.com','bob@example.com','alice@example.com']);
 assert.equal(s.context.recapRecipients.length,2);
 const rows=s.get('recipientList').children;
 assert.equal(rows[0].children[0].checked,true);assert.equal(rows[1].children[0].checked,true);
 rows[1].children[0].checked=false;rows[1].children[0].onchange();
 s.context.reviewedSummary='Summary';s.get('aiResult').value='Summary';await s.context.sendRecap();
 assert.deepEqual(Array.from(s.calls[0].body.recipients),['alice@example.com']);
 rows[0].children[0].checked=false;rows[0].children[0].onchange();await s.context.sendRecap();
 assert.equal(s.calls.length,1);assert.match(s.get('broadcastStatus').textContent,/Select at least one/);
});
test('adding recipients validates and deduplicates, reset removes prior meeting recipients',()=>{
 const s=setup();const event={preventDefault(){}};
 s.context.resetRecapRecipients(['alice@example.com']);
 s.get('newRecipientEmail').value='bad';s.context.addRecapRecipient(event);assert.equal(s.context.recapRecipients.length,1);
 s.get('newRecipientEmail').value=' Bob@example.com ';s.context.addRecapRecipient(event);
 assert.equal(s.context.recapRecipients[1].email,'bob@example.com');assert.equal(s.context.recapRecipients[1].selected,true);
 s.get('newRecipientEmail').value='BOB@example.com';s.context.addRecapRecipient(event);assert.equal(s.context.recapRecipients.length,2);
 s.context.resetRecapRecipients(['next@example.com']);assert.equal(s.context.recapRecipients.length,1);
 s.context.clearLists();assert.equal(s.context.recapRecipients.length,0);
});

test('meeting search filters locally by title or date and clear restores all rows',()=>{
 const s=setup();s.context.showMeetings([
  {id:'one',title:'Demo Preparation',meeting_date:'2026-11-28'},
  {id:'two',title:'Weekly sync',meeting_date:'2026-12-04'}]);
 assert.equal(s.get('meetingsBody').children.length,2);
 s.get('searchText').value='  DEMO  ';s.context.searchHistory();
 assert.equal(s.get('meetingsBody').children.length,1);
 assert.equal(s.get('meetingsBody').children[0].children[0].children[0].textContent,'Demo Preparation');
 s.get('searchText').value='2026-12';s.context.searchHistory();assert.equal(s.get('meetingsBody').children.length,1);
 s.get('searchText').value='no match';s.context.searchHistory();assert.equal(s.get('meetingsBody').children.length,0);
 assert.match(s.get('searchStatus').textContent,/No matching meetings/);
 s.context.clearSearch();assert.equal(s.get('meetingsBody').children.length,2);assert.equal(s.calls.length,0);
 s.context.clearLists();s.context.searchHistory();assert.equal(s.get('meetingsBody').children.length,0);
});

test('full-history search renders all categories without raw JSON',async()=>{
 const s=setup();s.get('historyQuery').value='test';
 s.context.requestAPI=async()=>({meetings:[{id:'m',title:'Test'}],decisions:[{meeting_id:'m',description:'Decision',meeting:'Test'}],action_items:[{meeting_id:'m',description:'Task',meeting:'Test'}]});
 await s.context.searchAllHistory({preventDefault(){}});assert.equal(s.get('historyResults').children.length,3);
 assert.match(s.get('historyStatus').textContent,/3 result/);
 s.context.requestAPI=async()=>({meetings:[],decisions:[],action_items:[]});
 await s.context.searchAllHistory({preventDefault(){}});assert.match(s.get('historyStatus').textContent,/No matching/);
});
test('manual action can be created without generating AI',async()=>{
 const s=setup();s.get('manualDescription').value='Test login';s.get('manualAssignee').value='alice@example.com';s.get('manualDue').value='2026-12-10';s.get('manualConfirmed').checked=true;
 s.context.loadTasks=async()=>{};let reset=false;
 await s.context.createManualAction({preventDefault(){},target:{reset(){reset=true;}}});
 assert.equal(s.calls[0].path,'/action-items');assert.equal(s.calls[0].body.description,'Test login');assert.equal(reset,true);assert.equal(s.context.aiResultId,null);
});
