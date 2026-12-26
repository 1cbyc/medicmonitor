import unittest
from datetime import datetime

from app.monitoring import natural, parse_reading, scale

GOOD = {'device_id': 'device_1', 'heart_rate': 80, 'infusion_rate': 2, 'status': 'OK', 'timestamp': '2026-12-26 10:00:00'}


class TestParseReading(unittest.TestCase):

    def test_good_reading(self):
        reading, error = parse_reading(GOOD)
        self.assertIsNone(error)
        self.assertEqual(reading['timestamp'], datetime(2026, 12, 26, 10))

    def test_times_become_utc(self):
        reading, _ = parse_reading({**GOOD, 'timestamp': '2026-12-26T12:00:00+02:00'})
        self.assertEqual(reading['timestamp'], datetime(2026, 12, 26, 10))

    def test_bad_readings_are_refused(self):
        for change in ({'device_id': ''}, {'device_id': '<script>'}, {'heart_rate': '70'}, {'heart_rate': -1},
                       {'heart_rate': True}, {'infusion_rate': 'x'}, {'status': 'BROKEN'},
                       {'timestamp': 'yesterday'}, {'timestamp': '2026-13-45 10:00:00'}):
            with self.subTest(change):
                self.assertIsNotNone(parse_reading({**GOOD, **change})[1])
        self.assertIsNotNone(parse_reading([])[1])


class TestDisplayHelpers(unittest.TestCase):

    def test_device_10_sorts_after_device_2(self):
        self.assertEqual(sorted(['device_10', 'device_2', 'pump'], key=natural), ['device_2', 'device_10', 'pump'])

    def test_scale(self):
        self.assertEqual(scale([42, 137])[2], [60, 80, 100, 120])
        self.assertTrue(scale([5, 5])[2])


if __name__ == '__main__':
    unittest.main()
