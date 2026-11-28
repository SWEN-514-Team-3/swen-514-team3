# Meeting Momentum — User Guide

Template 5: Team Meeting and Action Hub. Use Meeting Momentum to keep meeting notes, decisions, assigned tasks, and follow-ups together. Amazon Transcribe converts recordings into editable text. Amazon Bedrock drafts summaries and actions for review.

## Before setup

You need access to the team GitHub repository, an AWS account with deployment permissions, an existing Terraform-state bucket/prefix, and a browser. GitHub Actions installs the deployment tools; local Terraform is optional.

In **Settings → Environments**, select or create your deployment environment. Configure:

| Type | Name | Value |
|---|---|---|
| Secret | `AWS_ACCESS_KEY_ID` | Deployment identity's access key ID |
| Secret | `AWS_SECRET_ACCESS_KEY` | Matching secret key |
| Secret, if temporary credentials | `AWS_SESSION_TOKEN` | Matching session token |
| Secret | `TF_STATE_KEY` | Your assigned state path, e.g. `state/HaimarR/terraform.tfstate` |
| Variable | `AWS_REGION` | `us-east-1` for this project's tested configuration |
| Variable | `TF_STATE_BUCKET` | Existing team state bucket name |
| Optional variable | `PROJECT_NAME` | Default: `meeting-momentum`; use a unique name for separate deployments in one account |

Keep the same account, region, project name, and state key for Setup and Teardown. Use separate state keys for independent deployments. Never commit AWS keys or passwords. Course prerequisites include AWS access and the remote state location; they are not recreated by the application workflow.

The current roles do not apply a permissions boundary. If your account requires one, update the Terraform roles before deployment; setting the existing boundary variable alone does not apply it.

## Deploy or update

1. Open **Actions → Setup → Run workflow**.
2. Select the branch containing the version to deploy and your GitHub environment.
3. Select **plan**, run it, and inspect proposed changes. Review replacements before proceeding.
4. Run Setup again with **apply** using the same branch and environment.
5. Wait for success, including **Create tables and load sample data**.
6. Open `frontend_website_url` in the **Terraform output** step.

Setup creates infrastructure, uploads code and audio, creates database tables, and loads samples. Updates use the same workflow; teardown is not required. Existing application log groups are adopted during apply. Schema additions are automatic.

Allow up to the course's **30-minute setup limit**. Actual duration varies; record a fresh run before submission. A successful run should show table row counts, a website URL, and a working login page. Hard-refresh after updating frontend code.

## Sign in

Select **Sign in**. On the Cognito page, register an email address, verify the email code, and log in. Passwords require at least 12 characters with uppercase, lowercase, a number, and a symbol. Your identity appears in the header. Select **Sign out** to end the browser session.

Participants and assignees must sign in once before you add their emails to a meeting or action.

## Run a meeting

1. In **Meetings**, select **Create meeting**. Enter title, date, agenda, and participant emails. Select **Create and open meeting**.
2. Enter notes, or select a short audio file and **Transcribe recording**. **Try sample recording** uses the included audio.
3. Edit the resulting transcript. Select **Save notes**, or check the approval box and select **Approve and continue**.
4. Under **Decisions**, enter a decision and select **Record decision**.
5. To create a task without AI, expand **Create an action** under **Saved action items**. Enter description, registered assignee email, and due date; confirm and save.

Recordings, transcript results, and review status are linked to the meeting. Approval saves your corrected transcript alongside the original result.

![Meeting workspace](docs/screenshots/workspace.png)

## Generate and share a recap

1. After approving notes, select **Generate summary & actions**.
2. Edit the summary. Confirm each proposed action's description, assignee, and due date. **Save action** or **Dismiss** every proposal.
3. Check the summary approval box and select **Save reviewed recap**.
4. In **Share recap**, uncheck unwanted recipients. Use **Add email** for another address. All listed participants and newly added emails start selected.
5. Select **Send reviewed recap**. The message identifies queued and pending recipients.

Confirmed recipients are queued immediately. New recipients must confirm the SNS subscription email. Allow up to 15 minutes after confirmation, then resend only to those addresses to avoid duplicates. Queued does not mean delivered; check the inbox/spam folder.

Editing source notes clears the current draft. Editing a summary requires review again. Unsaved proposals are discarded when you leave; saved tasks remain.

![Reviewed recap and recipients](docs/screenshots/sharing.png)

## Tasks, reminders, and history

- **My tasks:** use Open, Overdue, or Completed. Uncheck **Only items assigned to me** to see other tasks. Change the status dropdown to update progress. The meeting link opens its workspace.
- **Reminders:** owners with confirmed email subscriptions receive scheduled reminders for unfinished tasks due soon or overdue. To test immediately, open **My tasks → Reminder tools → Send reminders now**. Due dates use the database date; the daily schedule runs at 13:00 UTC.
- **Meeting filter:** type a title or date to filter the loaded list instantly.
- **Full history:** expand **Search all meeting history** to search meeting text, decisions, and action descriptions. Select a result to open its meeting.

![Meetings and history search](docs/screenshots/meetings.png)
![Task list](docs/screenshots/tasks.png)

## Samples and acceptance check

Setup includes one owner, three members, three meetings, four decisions, six action items, and `Recording.m4a`. Seeded users are database examples, **not Cognito login accounts**. Their `example.com` addresses cannot receive email. Register real test accounts before demonstrating assignment and reminders.

For a useful AI test, enter:

> The team confirmed login works. Alex will test logout by December 5, 2026; Alex's email is YOUR_REGISTERED_EMAIL. We agreed that every AI action needs human review. Testing failed uploads still needs an owner and deadline.

Replace the email. Expect a factual summary, a logout-testing action, and blank fields for unspecified owners/dates. Model wording varies; check accuracy before saving.

Rehearse with two accounts: create a meeting and decision, assign a task, sign in as its assignee, update status, trigger a reminder, transcribe audio, review AI output, share, reload, search history, and sign out. Also try transcription without a file to demonstrate a handled error.

## Troubleshooting

| Problem | Action |
|---|---|
| State bucket returns 403 | Check deployment identity, bucket policy, and exact case-sensitive state prefix. |
| User email not found | Have that person register and sign in once; check the spelling. |
| Session expired / 401 | Sign out and sign in again. |
| Transcription fails | Use supported short audio (M4A, MP3, MP4, WAV, FLAC, OGG, AMR, WebM). Try the sample. Uploads pass through API Gateway/Lambda, so large files can exceed payload limits. |
| AI unavailable / incomplete | Retry with shorter approved notes. If persistent, inspect the API Lambda logs and Bedrock permissions. |
| Recap does not arrive | Check selected recipients, subscription confirmation, filter propagation, and spam. Remove example addresses when testing. |
| Old interface | Hard-refresh and confirm Setup deployed the intended branch. |
| Teardown waits on subnets | Wait for Lambda network-interface release. If it fails, inspect the error and rerun Teardown against the same state. Do not launch Setup concurrently or delete state. |

Known limits: single shared team workspace; advanced per-user access controls are not implemented. Review is required because AI can be inaccurate. Transcription status is refreshed while the page polls; closing it stops polling, not the AWS job. Use short recordings and synthetic/project-approved data. Recipient selections are temporary and reset on reopening a meeting.

## Remove the deployment

1. Open **Actions → Teardown → Run workflow**.
2. Select the deployed branch and the same environment. Enter `destroy`.
3. Leave the recovery Lambda field empty during normal teardown.
4. Wait for workflow success and `Destroy complete!`.
5. Check that the project's RDS instance, four Lambda functions/log groups, CloudFront distribution, application buckets, VPC endpoints, Cognito pool, SNS topic, and schedule are gone. The prerequisite remote-state bucket remains.

Teardown deletes application data and accounts; export anything needed first. Network-interface and CloudFront cleanup can take longer than setup. A green workflow is not a substitute for checking leftovers from earlier failed deployments. Run Setup again to verify repeatability before submission.

## Architecture

![AWS architecture](docs/architecture.svg)

| Service | Role |
|---|---|
| S3 + CloudFront | Private frontend files served over HTTPS; separate audio/transcript storage |
| Cognito | Registration, verification, login, logout |
| API Gateway + Lambda | Authenticated routes and application processing |
| RDS PostgreSQL | Related users, meetings, decisions, actions, uploads, and AI records; joins and constraints suit this data |
| Secrets Manager | RDS credentials |
| Transcribe / Bedrock | Primary transcription / summary and action-draft extension |
| EventBridge + SNS | Recap routing, daily reminders, email delivery |
| CloudWatch Logs | Lambda troubleshooting; Terraform-managed retention and removal |

Private subnets and service endpoints connect the database and AWS services. GitHub Actions runs Terraform and database initialization. RDS and interface endpoints are ongoing cost drivers; transcription and model requests add usage costs.

## Development verification and attribution

Run `node --test tests/*.test.cjs`. With Python and boto3 installed, run `python -m unittest discover -s tests -p "test_*.py"`. Use `terraform fmt -check -recursive` and `terraform validate` in `infrastructure` after initialization. Tests mock AWS; deployed acceptance and cleanup must also be checked.

Screenshots show the actual local UI with synthetic data, not live AWS acceptance evidence. See [ATTRIBUTION.md](ATTRIBUTION.md) for external dependencies and data notes. OpenAI Codex/ChatGPT assisted with UI, Terraform, Lambda code, debugging, tests, and documentation. Verification included code review, local tests, Terraform validation, and team-reported deployed testing of earlier versions. Re-test this version in AWS. Team members should add any other tools they used before submission.
