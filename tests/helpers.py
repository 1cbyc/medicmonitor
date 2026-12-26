import unittest

from app import create_app, db
from app.models import DeviceData
from datetime import datetime

TOKEN = 'secret'


class AppTestCase(unittest.TestCase):
    """A fresh app with an empty in-memory database for each test."""

    def setUp(self):
        self.app = create_app({
            'TESTING': True,
            'SQLALCHEMY_DATABASE_URI': 'sqlite://',
            'INGEST_TOKEN': TOKEN,
            'SIMULATED': True,
        })
        self.context = self.app.app_context()
        self.context.push()
        db.create_all()
        self.client = self.app.test_client()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        db.engine.dispose()
        self.context.pop()

    def add(self, second, status='OK', device_id='device_1', **values):
        db.session.add(DeviceData(**{
            'timestamp': datetime(2026, 12, 26, 10, 0, second), 'heart_rate': 70 + second,
            'infusion_rate': 1.5, 'device_id': device_id, 'status': status, **values,
        }))
        db.session.commit()

    def post(self, second=1, token=TOKEN, **values):
        body = {'device_id': 'device_1', 'heart_rate': 80, 'infusion_rate': 1.5, 'status': 'OK',
                'timestamp': f'2026-12-26 10:00:{second:02d}', **values}
        return self.client.post('/api/readings', json=body, headers={'Authorization': f'Bearer {token}'})
