var apiConfiguration;
var aiResultId = null; // id of the saved Bedrock draft, set after Generate draft

function requestAPI(path, options) {
    if (!apiConfiguration) {
        apiConfiguration = fetch("auth-config.json", { cache: "no-store" })
            .then(function (response) {
                if (!response.ok)
                    throw new Error(
                        "Unable to load application configuration.",
                    );
                return response.json();
            })
            .catch(function (error) {
                apiConfiguration = null;
                throw error;
            });
    }
    return apiConfiguration
        .then(async function (config) {
            if (!config.api_url)
                throw new Error(
                    "API is not configured. Redeploy the application configuration.",
                );
            // Every API request carries the signed-in user's Cognito token.
            if (!window.getAccessToken)
                throw new Error("Please sign in first.");
            options = options || {};
            const requireScope = /^\/(transcribe|broadcast)(?:[/?]|$)/.test(path);
            options.headers = Object.assign({}, options.headers, {
                Authorization: "Bearer " + (await window.getAccessToken(requireScope)),
            });
            return fetch(config.api_url.replace(/\/$/, "") + path, options);
        })
        .then(function (response) {
            if (response.status === 401)
                throw new Error("Your session expired. Please sign in again.");
            return response.json().then(function (data) {
                if (!response.ok)
                    throw new Error(
                        data.error ||
                            "Request failed (" + response.status + ").",
                    );
                return data;
            });
        });
}

async function transcribeAudio(file, useSample = false, meetingId = activeMeeting?.id) {
    const path = (useSample ? '/transcribe?sample=true' : '/transcribe?filename=' + encodeURIComponent(file.name)) + '&meeting_id=' + encodeURIComponent(meetingId || '');
    const data = await requestAPI(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: useSample ? undefined : await file.arrayBuffer(),
    });
    if (!data.jobId) throw new Error('The transcription service did not return a job ID.');
    // Each status check is a separate request; no Lambda waits for the job.
    for (let attempt = 0; attempt < 300; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        const result = await requestAPI('/transcribe/' + encodeURIComponent(data.jobId));
        if (result.status === 'completed') return result;
        if (result.status === 'failed') throw new Error(result.error || 'Transcription failed.');
        if (!['queued', 'in_progress'].includes(result.status)) {
            throw new Error('Unexpected transcription status.');
        }
    }
    throw new Error('Transcription is taking longer than expected. The job may still be running.');
}

// A single active meeting owns every step of the workflow.
var activeMeeting = null;
var workspaceVersion = 0;
var sessionVersion = 0;
var busy = false;
var dirty = false;
var approvedNotes = null;
var reviewedSummary = null;
var proposedActions = [];
var actionItems = [];
var selectedGroup = 'open';
var recapRecipients = [];
var meetingItems = [];
var transcriptionResultId = null;
var historyRequest = 0;
const el = id => document.getElementById(id);
const emails = text => [...new Set(text.split(',').map(s => s.trim().toLowerCase()).filter(Boolean))];
const jsonRequest = (path, method, data) => requestAPI(path, {method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)});
function message(id, text, error = false) { el(id).textContent = text; el(id).className = 'status' + (error ? ' error' : ''); }
function setBusy(value, label = '') { busy = value; el('workspaceFields').disabled = value; el('workspaceBusy').textContent = label; }
function clearDraft() {
    aiResultId = null; reviewedSummary = null; proposedActions = [];
    el('aiResult').value = ''; el('summaryApproved').checked = false;
    el('draftContent').hidden = true; el('proposedActions').replaceChildren();
    el('sendRecap').disabled = true;
}
function syncProgress() {
    const approved = activeMeeting && approvedNotes !== null && approvedNotes === el('detailNotes').value;
    el('runAI').disabled = !approved;
    el('sendRecap').disabled = !reviewedSummary || reviewedSummary !== el('aiResult').value;
    el('stepNotes').className = approved ? '' : 'active';
    el('stepDraft').className = approved && !reviewedSummary ? 'active' : '';
    el('stepShare').className = reviewedSummary ? 'active' : '';
}
function notesChanged() {
    dirty = true; approvedNotes = null; el('notesApproved').checked = false; clearDraft(); syncProgress();
    message('notesMessage', 'Unsaved changes. Review and approve the updated notes.');
    message('aiStatus', 'Approve and save the updated notes to generate a new draft.');
}
function approvalChanged() {
    if (!el('notesApproved').checked) { approvedNotes = null; reviewedSummary = null; syncProgress(); }
}
function draftChanged() { dirty = true; reviewedSummary = null; el('summaryApproved').checked = false; syncProgress(); }
function summaryApprovalChanged() { if (!el('summaryApproved').checked) { reviewedSummary = null; syncProgress(); } }
function canLeave() {
    if (busy) { message('workspaceStatus', 'Wait for the current step to finish before leaving.', true); return false; }
    return !dirty || window.confirm('Leave this meeting and discard unsaved edits?');
}
function showPage(page) {
    if (!canLeave()) return;
    if (page !== 'workspace') { workspaceVersion++; activeMeeting = null; dirty = false; }
    ['meetings','workspace','tasks'].forEach(name => el(name+'Page').hidden = name !== page);
    el('navMeetings').setAttribute('aria-current', page === 'tasks' ? 'false' : 'page');
    el('navTasks').setAttribute('aria-current', page === 'tasks' ? 'page' : 'false');
}
function toggleCreate() { el('createPanel').hidden = !el('createPanel').hidden; if (!el('createPanel').hidden) el('meetingTitle').focus(); }
function cell(row, text) { const td=document.createElement('td'); td.textContent=text; row.appendChild(td); return td; }
function link(parent, text, fn) { const b=document.createElement('button'); b.className='link'; b.textContent=text; b.onclick=fn; parent.appendChild(b); }
function showMeetings(meetings) {
    meetingItems = meetings;
    filterMeetings();
}
function filterMeetings() {
    const query=el('searchText').value.trim().toLowerCase();
    const meetings=meetingItems.filter(meeting=>
        (meeting.title+' '+meeting.meeting_date.slice(0,10)).toLowerCase().includes(query));
    el('meetingsBody').replaceChildren();
    for (const meeting of meetings) {
        const row=document.createElement('tr'); link(cell(row,''),meeting.title,()=>openMeeting(meeting.id));
        cell(row,meeting.meeting_date.slice(0,10)); link(cell(row,''),'Open workspace',()=>openMeeting(meeting.id));
        el('meetingsBody').appendChild(row);
    }
    message('meetingsStatus', meetingItems.length ? '' : 'No meetings yet. Create your first meeting to get started.');
    message('searchStatus', query ? (meetings.length ? meetings.length+' matching meeting(s).' : 'No matching meetings. Try another title or date.') : '');
}
async function loadLists() {
    const session = sessionVersion;
    await Promise.all([
        requestAPI('/meetings').then(data=>{if(session===sessionVersion)showMeetings(data);}).catch(e=>message('meetingsStatus',e.message,true)),
        loadTasks()
    ]);
}
async function loadTasks() {
    const session=sessionVersion;
    try { const items=await requestAPI('/action-items'); if(session!==sessionVersion)return;actionItems=items; showActionItems(); showMeetingActions(); }
    catch(e) { message('actionsStatus',e.message,true); }
}
function clearLists() {
    sessionVersion++; workspaceVersion++; activeMeeting=null; busy=false; dirty=false; approvedNotes=null; actionItems=[];
    transcriptionResultId=null; clearDraft(); el('detailNotes').value=''; resetRecapRecipients([]);
    el('meetingsBody').replaceChildren(); el('actionsBody').replaceChildren();
    el('decisionList').replaceChildren(); el('meetingActions').replaceChildren();
    ['manualDescription','manualAssignee','manualDue'].forEach(id=>el(id).value='');el('manualConfirmed').checked=false;message('manualStatus','');
    meetingItems=[];el('searchText').value='';message('searchStatus','');clearHistorySearch();
    el('reminderList').replaceChildren();
    setBusy(false); showPage('meetings');
}
window.onSignedIn=loadLists;
window.onSignedOut=clearLists;
async function createMeeting(event) {
    event.preventDefault(); const form=event.target, button=form.querySelector('button[type=submit], button'); button.disabled=true;
    try {
        const result=await jsonRequest('/meetings','POST',{title:el('meetingTitle').value.trim(),meeting_date:el('meetingDate').value,
            agenda:el('meetingAgenda').value,participants:emails(el('meetingParticipants').value)});
        form.reset(); el('createPanel').hidden=true; await loadLists(); await openMeeting(result.id);
    } catch(e) { message('meetingFormError',e.message,true); } finally { button.disabled=false; }
}
async function openMeeting(id) {
    if (!canLeave()) return;
    dirty=false; showPage('workspace'); const version=++workspaceVersion; activeMeeting=null; approvedNotes=null;
    transcriptionResultId=null; clearDraft(); el('detailNotes').value=''; el('notesApproved').checked=false; el('audioInput').value='';
    el('detailTitle').textContent='Loading meeting…'; el('detailInfo').textContent='';
    el('detailAgenda').textContent=''; resetRecapRecipients([]);
    el('decisionList').replaceChildren(); el('meetingActions').replaceChildren();
    ['manualDescription','manualAssignee','manualDue'].forEach(id=>el(id).value='');el('manualConfirmed').checked=false;message('manualStatus','');
    ['workspaceStatus','notesMessage','aiStatus','broadcastStatus','transcribeStatus','decisionError'].forEach(id=>message(id,''));
    setBusy(true,'Loading…');
    try {
        const meeting=await requestAPI('/meetings/'+id); if(version!==workspaceVersion)return;
        activeMeeting=meeting; el('detailTitle').textContent=meeting.title;
        el('detailInfo').textContent=meeting.meeting_date.slice(0,10)+' · '+(meeting.participants.map(p=>p.name).join(', ')||'No participants');
        el('detailAgenda').textContent=meeting.agenda||'No agenda added.'; el('detailNotes').value=meeting.notes||'';
        resetRecapRecipients(meeting.participants.map(p=>p.email));
        transcriptionResultId=meeting.transcription_id||null;
        showDecisions(meeting.decisions); showMeetingActions();
        if(meeting.latest_draft) {
            aiResultId=meeting.latest_draft.id;
            el('aiResult').value=meeting.latest_draft.summary||'';
            el('draftContent').hidden=false;
            // Restore saved review, not unconfirmed action proposals that could be duplicated.
            if(['accepted','corrected'].includes(meeting.latest_draft.review_status)) {
                reviewedSummary=el('aiResult').value; el('summaryApproved').checked=true;
                message('aiStatus','Previously reviewed recap loaded. Saved tasks are listed alongside it.');
            } else message('aiStatus','Unreviewed draft loaded. Review the summary and add any actions you want to keep.');
        } else message('aiStatus','Approve and save your notes to continue.');
        syncProgress();
    } catch(e) { message('workspaceStatus',e.message,true); }
    finally { if(version===workspaceVersion)setBusy(false); }
}
async function runTranscribe(useSample=false) {
    if(!activeMeeting||busy)return;
    const file=el('audioInput').files[0];
    if(!file&&!useSample) { message('transcribeStatus','Select a recording first.',true);return; }
    if(el('detailNotes').value.trim()&&!window.confirm('Replace the current notes with a new transcript?'))return;
    const version=workspaceVersion; setBusy(true,'Transcribing…'); message('transcribeStatus','Transcribing your recording. You can review it here when it is ready.');
    try {
        const data=await transcribeAudio(file,useSample); if(version!==workspaceVersion)return;
        el('detailNotes').value=data.transcript; notesChanged();transcriptionResultId=data.aiResultId||null;
        message('transcribeStatus','Transcript ready. Correct any mistakes below, then approve the notes.');
    } catch(e) { if(version===workspaceVersion)message('transcribeStatus',e.message,true); }
    finally { if(version===workspaceVersion)setBusy(false); }
}
async function saveNotes(approve=false) {
    if(!activeMeeting||busy)return;
    const text=el('detailNotes').value;
    if(approve&&(!text.trim()||!el('notesApproved').checked)) {message('notesMessage','Review the notes and check the approval box first.',true);return;}
    const version=workspaceVersion;setBusy(true,'Saving notes…');
    try {
        await jsonRequest('/meetings/'+activeMeeting.id,'PUT',{notes:text,transcription_id:transcriptionResultId,approved:approve}); if(version!==workspaceVersion)return;
        activeMeeting.notes=text; dirty=false; approvedNotes=approve?text:null; syncProgress();
        message('notesMessage',approve?'Notes saved and approved. Continue with the summary below.':'Notes saved.');
        if(approve) {message('aiStatus','Ready to generate from these approved notes.');el('draftSection').scrollIntoView({behavior:'smooth',block:'start'});}
    } catch(e) {if(version===workspaceVersion)message('notesMessage',e.message,true);}
    finally {if(version===workspaceVersion)setBusy(false);}
}
async function runAI() {
    if(!activeMeeting||busy)return;
    if(approvedNotes===null||approvedNotes!==el('detailNotes').value||!el('notesApproved').checked) {message('aiStatus','Review, approve, and save the notes first.',true);return;}
    if(aiResultId&&!window.confirm('Replace the current draft? Previously saved tasks will remain.'))return;
    const version=workspaceVersion;setBusy(true,'Generating draft…');message('aiStatus','Drafting a summary and suggested actions…');
    try {
        const data=await jsonRequest('/ai-sample','POST',{text:approvedNotes,approved:true,meeting_id:activeMeeting.id,workspace:true});
        if(version!==workspaceVersion)return;
        aiResultId=data.aiResultId||null; reviewedSummary=null; el('summaryApproved').checked=false;
        el('aiResult').value=data.summary; proposedActions=(data.actions||[]).map(a=>({...a,state:'draft',confirmed:false}));
        el('draftContent').hidden=false; dirty=true;renderProposals();syncProgress();
        message('aiStatus',data.saveError||'Draft ready. Review the summary and confirm each action before saving.',!!data.saveError);
    } catch(e) {if(version===workspaceVersion)message('aiStatus',e.message,true);}
    finally {if(version===workspaceVersion)setBusy(false);}
}
function addProposedAction() { proposedActions.push({description:'',assignee_email:'',due_date:'',state:'draft',confirmed:false});draftChanged();renderProposals(); }
function renderProposals() {
    const list=el('proposedActions');list.replaceChildren();
    if(!proposedActions.length) {const p=document.createElement('p');p.className='muted';p.textContent='No new actions proposed. Add one if the meeting needs a follow-up.';list.appendChild(p);}
    proposedActions.forEach((action,index)=>{
        const box=document.createElement('div');box.className='task-draft';
        if(action.state!=='draft') {box.textContent=(action.state==='saved'?'Saved: ':'Dismissed: ')+action.description;list.appendChild(box);return;}
        const form=document.createElement('form');
        for(const [key,title,type] of [['description','Description','text'],['assignee_email','Assignee email','email'],['due_date','Due date','date']]) {
            const label=document.createElement('label');label.textContent=title;
            const input=document.createElement('input');input.type=type;input.required=true;input.value=action[key]||'';
            input.oninput=()=>{action[key]=input.value;action.confirmed=false;confirm.checked=false;draftChanged();};
            label.appendChild(input);form.appendChild(label);
        }
        const label=document.createElement('label');label.className='check';
        const confirm=document.createElement('input');confirm.type='checkbox';confirm.required=true;confirm.checked=action.confirmed;
        confirm.onchange=()=>{action.confirmed=confirm.checked;draftChanged();};label.appendChild(confirm);
        label.appendChild(document.createTextNode('I confirm this description, assignee, and due date.'));form.appendChild(label);
        const save=document.createElement('button');save.className='primary';save.textContent='Save action';form.appendChild(save);
        const dismiss=document.createElement('button');dismiss.type='button';dismiss.textContent='Dismiss';dismiss.onclick=()=>{action.state='dismissed';draftChanged();renderProposals();};form.appendChild(dismiss);
        form.onsubmit=event=>{event.preventDefault();saveProposedAction(index);};box.appendChild(form);list.appendChild(box);
    });
}
async function saveProposedAction(index) {
    const action=proposedActions[index];
    if(!activeMeeting||busy||!action||action.state!=='draft')return;
    if(!action.confirmed||!action.description.trim()||!action.assignee_email.trim()||!action.due_date) {message('aiStatus','Confirm every action field before saving.',true);return;}
    const version=workspaceVersion;setBusy(true,'Saving action…');
    try {
        await jsonRequest('/action-items','POST',{meeting_id:activeMeeting.id,description:action.description.trim(),assignee_email:action.assignee_email.trim().toLowerCase(),due_date:action.due_date});
        if(version!==workspaceVersion)return;action.state='saved';renderProposals();await loadTasks();message('aiStatus','Action saved. Resolve the other proposals, then save your reviewed recap.');
    } catch(e) {if(version===workspaceVersion)message('aiStatus',e.message,true);}
    finally {if(version===workspaceVersion)setBusy(false);}
}
async function reviewAI() {
    if(!activeMeeting||busy)return;
    if(!aiResultId) {message('aiStatus','The draft was not saved. Approve the notes and generate again before reviewing.',true);return;}
    if(!el('summaryApproved').checked||!el('aiResult').value.trim()||proposedActions.some(a=>a.state==='draft')) {message('aiStatus','Review the summary, save or dismiss every proposed action, and check the approval box.',true);return;}
    const version=workspaceVersion; const summary=el('aiResult').value;setBusy(true,'Saving reviewed recap…');
    try {
        await jsonRequest('/ai-results/'+aiResultId,'PATCH',{review_status:'corrected',corrected_text:summary});
        if(version!==workspaceVersion)return;reviewedSummary=summary;dirty=false;syncProgress();message('aiStatus','Reviewed recap saved. Ready to share.');el('shareSection').scrollIntoView({behavior:'smooth'});
    } catch(e) {if(version===workspaceVersion)message('aiStatus',e.message,true);}
    finally {if(version===workspaceVersion)setBusy(false);}
}
function resetRecapRecipients(addresses) {
    recapRecipients = [...new Set(addresses.map(email=>email.trim().toLowerCase()).filter(Boolean))]
        .map(email=>({email,selected:true}));
    el('newRecipientEmail').value='';
    message('recipientStatus','');
    renderRecapRecipients();
}
function renderRecapRecipients() {
    const list=el('recipientList');
    list.replaceChildren();
    if(!recapRecipients.length) {
        const empty=document.createElement('p');
        empty.className='muted';empty.textContent='No participants yet. Add a recipient below.';
        list.appendChild(empty);
    }
    for(const recipient of recapRecipients) {
        const label=document.createElement('label');label.className='check';
        label.style='display:flex;align-items:center;overflow-wrap:anywhere';
        const checkbox=document.createElement('input');
        checkbox.type='checkbox';checkbox.checked=recipient.selected;
        checkbox.onchange=()=>{recipient.selected=checkbox.checked;};
        label.appendChild(checkbox);
        label.appendChild(document.createTextNode(recipient.email));
        list.appendChild(label);
    }
}
function addRecapRecipient(event) {
    event.preventDefault();
    if(!activeMeeting||busy)return;
    const email=el('newRecipientEmail').value.trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        message('recipientStatus','Enter a valid email address.',true);return;
    }
    const existing=recapRecipients.find(recipient=>recipient.email===email);
    if(existing)existing.selected=true;
    else recapRecipients.push({email,selected:true});
    renderRecapRecipients();el('newRecipientEmail').value='';
    message('recipientStatus',existing?'Email already listed; selected for this recap.':'Recipient added and selected.');
}
async function sendRecap() {
    if(!activeMeeting||busy)return;
    if(!reviewedSummary||reviewedSummary!==el('aiResult').value) {message('broadcastStatus','Save a reviewed recap before sharing.',true);return;}
    const recipients=recapRecipients.filter(recipient=>recipient.selected).map(recipient=>recipient.email);
    if(!recipients.length) {message('broadcastStatus','Select at least one recipient.',true);return;}
    const version=workspaceVersion;setBusy(true,'Queuing recap…');
    try {
        const result=await jsonRequest('/broadcast','POST',{meetingName:activeMeeting.title,summary:reviewedSummary,recipients});
        if(version===workspaceVersion)message('broadcastStatus',result.message);
    } catch(e) {if(version===workspaceVersion)message('broadcastStatus',e.message,true);}
    finally {if(version===workspaceVersion)setBusy(false);}
}
function showDecisions(decisions) {el('decisionList').replaceChildren();for(const d of decisions){const li=document.createElement('li');li.textContent=d.description+' — '+d.author;el('decisionList').appendChild(li);} if(!decisions.length)el('decisionList').textContent='No decisions recorded yet.';}
async function addDecision(event) {
    event.preventDefault();if(!activeMeeting||busy)return;
    const version=workspaceVersion;setBusy(true,'Saving decision…');
    try {
        await jsonRequest('/meetings/'+activeMeeting.id+'/decisions','POST',{description:el('decisionText').value});
        const meeting=await requestAPI('/meetings/'+activeMeeting.id);if(version!==workspaceVersion)return;
        showDecisions(meeting.decisions);event.target.reset();message('decisionError','Decision saved.');
    } catch(e){if(version===workspaceVersion)message('decisionError',e.message,true);}
    finally{if(version===workspaceVersion)setBusy(false);}
}
function today(){const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
function showGroup(group){selectedGroup=group;showActionItems();}
function showActionItems(){
    ['open','overdue','completed'].forEach(g=>el('filter-'+g).className=g===selectedGroup?'active':'');el('actionsBody').replaceChildren();let count=0;
    for(const item of actionItems){const group=item.status==='completed'?'completed':item.due_date.slice(0,10)<today()?'overdue':'open';
        if(group!==selectedGroup||(el('onlyMine').checked&&!item.mine))continue;
        const row=document.createElement('tr');cell(row,item.description);link(cell(row,''),item.meeting_title||'Open meeting',()=>openMeeting(item.meeting_id));cell(row,item.assignee);cell(row,item.due_date.slice(0,10));
        const select=document.createElement('select');select.setAttribute('aria-label','Status for '+item.description);
        for(const [value,label] of [['open','Open'],['in_progress','In progress'],['completed','Completed']]){const option=document.createElement('option');option.value=value;option.textContent=label;option.selected=value===item.status;select.appendChild(option);}
        select.onchange=async()=>{select.disabled=true;try{await jsonRequest('/action-items/'+item.id,'PATCH',{status:select.value});await loadTasks();}catch(e){select.value=item.status;message('actionsStatus',e.message,true);}finally{select.disabled=false;}};
        cell(row,'').appendChild(select);el('actionsBody').appendChild(row);count++;
    }message('actionsStatus',count?'':'No '+selectedGroup+' tasks in this view.');
}
function showMeetingActions(){el('meetingActions').replaceChildren();if(!activeMeeting)return;for(const item of actionItems.filter(a=>a.meeting_id===activeMeeting.id)){const li=document.createElement('li');li.textContent=item.description+' · '+item.assignee+' · '+item.due_date.slice(0,10)+' · '+item.status.replace('_',' ');el('meetingActions').appendChild(li);}if(!el('meetingActions').children.length)el('meetingActions').textContent='No saved actions yet.';}
function clearSearch(){el('searchText').value='';filterMeetings();}
function searchHistory(event){event?.preventDefault();filterMeetings();}
function clearHistorySearch() {
    historyRequest++;el('historyQuery').value='';el('historyResults').replaceChildren();message('historyStatus','');
}
async function searchAllHistory(event) {
    event.preventDefault();const q=el('historyQuery').value.trim();const request=++historyRequest,session=sessionVersion;
    el('historyResults').replaceChildren();
    if(!q){message('historyStatus','Enter text to search.',true);return;}
    message('historyStatus','Searching meeting history...');
    try {
        const data=await requestAPI('/search?q='+encodeURIComponent(q));
        if(request!==historyRequest||session!==sessionVersion)return;
        let count=0;
        for(const [key,label] of [['meetings','Meeting'],['decisions','Decision'],['action_items','Action']]) {
            for(const item of data[key]||[]) {
                const li=document.createElement('li');
                link(li,label+': '+(item.title||item.description)+(item.meeting?' ? '+item.meeting:''),()=>openMeeting(item.meeting_id||item.id));
                el('historyResults').appendChild(li);count++;
            }
        }
        message('historyStatus',count?count+' result(s).':'No matching meetings, decisions, or action items.');
    } catch(e){if(request===historyRequest&&session===sessionVersion)message('historyStatus',e.message,true);}
}
async function createManualAction(event) {
    event.preventDefault();if(!activeMeeting||busy)return;
    const description=el('manualDescription').value.trim(),email=el('manualAssignee').value.trim().toLowerCase(),due=el('manualDue').value;
    if(!description||!email||!due||!el('manualConfirmed').checked){message('manualStatus','Complete and confirm all action fields.',true);return;}
    const version=workspaceVersion;setBusy(true,'Saving action...');
    try {
        await jsonRequest('/action-items','POST',{meeting_id:activeMeeting.id,description,assignee_email:email,due_date:due});
        if(version!==workspaceVersion)return;
        event.target.reset();await loadTasks();message('manualStatus','Action saved.');
    } catch(e){if(version===workspaceVersion)message('manualStatus',e.message,true);}
    finally{if(version===workspaceVersion)setBusy(false);}
}
async function sendReminders(){message('reminderStatus','Queuing reminders…');el('reminderList').replaceChildren();try{const data=await requestAPI('/reminders/run',{method:'POST'});for(const r of data.reminders){const li=document.createElement('li');li.textContent=r.owner+': '+r.description+' (due '+r.due_date+')';el('reminderList').appendChild(li);}message('reminderStatus',data.sent?'Queued '+data.sent+' reminder(s) for subscribed owners.':'No tasks need a reminder.');}catch(e){message('reminderStatus',e.message,true);}}
window.addEventListener?.('beforeunload', event=>{if(dirty||busy){event.preventDefault();event.returnValue='';}});
