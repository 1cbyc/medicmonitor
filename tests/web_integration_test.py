import os
import unittest
from unittest.mock import patch

from app.alert_system import send_email_alert
from tests.helpers import AppTestCase

SMTP = {'SENDER_EMAIL': 'from@example.com', 'RECEIVER_EMAIL': 'to@example.com', 'EMAIL_PASSWORD': 'pw',
        'SMTP_SERVER': 'smtp.example.com', 'SMTP_PORT': '465'}


class TestReadingToPageAndEmail(AppTestCase):

    @patch('app.alert_system.smtplib.SMTP_SSL')
    def test_fault_reaches_the_page_and_the_inbox(self, smtp):
        with patch.dict(os.environ, SMTP):
            self.post(status='FAULT')
        server = smtp.return_value.__enter__.return_value
        sender, receiver, message = server.sendmail.call_args.args
        self.assertEqual((sender, receiver), ('from@example.com', 'to@example.com'))
        self.assertIn('Fault detected in device_1', message)
        self.assertIn('1 of 1 device in fault', self.client.get('/').get_data(as_text=True))

    @patch('app.alert_system.smtplib.SMTP_SSL', side_effect=OSError('down'))
    def test_email_failure_keeps_the_reading(self, _smtp):
        with patch.dict(os.environ, SMTP):
            self.assertEqual(self.post(status='FAULT').status_code, 201)

    def test_email_is_skipped_until_configured(self):
        with patch.dict(os.environ, {k: '' for k in SMTP}):
            self.assertFalse(send_email_alert('device_1'))


if __name__ == '__main__':
    unittest.main()
