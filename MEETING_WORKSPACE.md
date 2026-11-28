# Meeting workspace

Open any meeting from Meetings, or select Create meeting to add one.

1. Upload audio and select Transcribe recording, try the sample recording, or type notes directly.
2. Correct the transcript in the notes editor. Check the approval box and select Approve and continue.
3. Select Generate summary & actions. The saved, approved notes are sent automatically.
4. Edit the summary. For each suggested action, enter or correct its description, registered assignee email, and due date. Confirm and save it, or dismiss it.
5. Check the summary approval box and select Save reviewed recap.
6. Review recipient emails and select Send reviewed recap. New recipients must confirm their email subscription first.

My tasks shows saved actions and links back to each meeting. Decisions and the agenda are alongside the meeting workflow. Search remains on Meetings; manual reminders are under My tasks.

Editing notes invalidates the current draft. Editing a summary or action requires review again. Navigating away warns about unsaved work. Reviewed summaries reopen only when their source matches the saved notes. Unconfirmed proposals are not restored after leaving; saved tasks remain listed to avoid duplicate assignments.

Deploy the frontend and API together using the existing setup workflow; no teardown or database schema migration is required. Verify the sequence above in the deployed browser, including reload after saving a recap, task creation, an error response, and sign-out while work is pending. Local tests use mocked services and do not verify AWS delivery.
