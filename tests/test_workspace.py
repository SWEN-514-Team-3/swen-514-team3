import importlib.util
import json
import unittest
from unittest.mock import Mock, patch

spec = importlib.util.spec_from_file_location('workspace_handler', 'lambda/handler.py')
handler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handler)

class WorkspaceTests(unittest.TestCase):
    def test_search_returns_meeting_links_for_all_categories(self):
        db=Mock()
        db.run.side_effect=[[('m','Planning')],[('Decision','Planning','m')],[('Task','Planning','open','m')]]
        with patch.object(handler,'database',return_value=db):
            result=handler.search_history({'queryStringParameters':{'q':'plan'}})
        body=json.loads(result['body'])
        self.assertEqual(body['decisions'][0]['meeting_id'],'m')
        self.assertEqual(body['action_items'][0]['meeting_id'],'m')
        for call in db.run.call_args_list:
            self.assertEqual(call.kwargs['q'],'plan')
            self.assertIn('strpos',call.args[0])

    def test_approved_transcript_and_notes_are_saved_in_one_transaction(self):
        db=Mock();db.run.return_value=[('record',)]
        with patch.object(handler,'database',return_value=db):
            result=handler.update_meeting({'pathParameters':{'id':'meeting'},'body':json.dumps({
                'notes':'Corrected transcript','transcription_id':'record','approved':True})})
        self.assertEqual(result['statusCode'],200)
        self.assertEqual(db.run.call_args_list[1].kwargs['review'],'corrected')
        self.assertEqual(db.run.call_args_list[1].kwargs['meeting'],'meeting')
        self.assertEqual(db.run.call_args_list[-1].args[0],'COMMIT')

    def test_foreign_transcription_rolls_back_without_updating_notes(self):
        db=Mock();db.run.return_value=[]
        with patch.object(handler,'database',return_value=db):
            result=handler.update_meeting({'pathParameters':{'id':'meeting'},'body':json.dumps({
                'notes':'text','transcription_id':'foreign'})})
        self.assertEqual(result['statusCode'],400)
        self.assertEqual(db.run.call_args_list[-1].args[0],'ROLLBACK')
        self.assertFalse(any('UPDATE meetings' in c.args[0] for c in db.run.call_args_list))
