import unittest
from unittest.mock import patch

from app.models import DeviceData
from tests.helpers import AppTestCase


@patch('app.routes.send_email_alert')
class TestSendingReadings(AppTestCase):

    def test_one_email_per_new_fault(self, email):
        for second, status in ((1, 'FAULT'), (2, 'FAULT'), (3, 'OK'), (5, 'FAULT'), (4, 'FAULT')):
            self.assertEqual(self.post(second, status=status).status_code, 201)
        self.assertEqual(email.call_count, 2)
        email.assert_called_with('device_1')

    def test_token_is_required(self, email):
        self.assertEqual(self.post(token='wrong').status_code, 401)
        self.assertEqual(self.post(token='').status_code, 401)
        self.app.config['INGEST_TOKEN'] = ''
        self.assertEqual(self.post(token='').status_code, 503)
        self.assertEqual(DeviceData.query.count(), 0)
        email.assert_not_called()

    def test_bad_reading_is_not_stored(self, email):
        self.assertEqual(self.post(heart_rate='fast').status_code, 400)
        self.assertEqual(DeviceData.query.count(), 0)


if __name__ == '__main__':
    unittest.main()
