import unittest
from datetime import datetime
from types import SimpleNamespace

from app.monitoring import board_order, fault_log, summarise


def rows(**devices):
    """rows(device_1='.FF') gives an OK reading, then two faults."""
    return [
        SimpleNamespace(timestamp=datetime(2026, 12, 26, 10, 0, i), device_id=name, heart_rate=70 + i,
                        infusion_rate=1.5, status='FAULT' if mark == 'F' else 'OK')
        for name, marks in devices.items() for i, mark in enumerate(marks)
    ]


class TestFaultDetection(unittest.TestCase):

    def test_latest_reading_decides_the_state(self):
        fine, faulty = summarise(rows(device_1='FF.', device_2='.FF'))
        self.assertFalse(fine.in_fault)
        self.assertTrue(faulty.in_fault)
        self.assertEqual(faulty.since.second, 1)
        self.assertFalse(faulty.since_is_cut)

    def test_fault_older_than_the_loaded_readings(self):
        self.assertTrue(summarise(rows(device_1='FFF'))[0].since_is_cut)

    def test_longest_fault_comes_first(self):
        devices = summarise(rows(device_1='...', device_10='.FF', device_2='..F'))
        self.assertEqual([d.id for d in board_order(devices)], ['device_10', 'device_2', 'device_1'])

    def test_back_to_back_faults_are_one_fault(self):
        log = fault_log(summarise(rows(device_1='FF.F', device_2='.F..')))
        self.assertEqual([(f['id'], f['count'], f['open']) for f in log],
                         [('device_1', 1, True), ('device_2', 1, False), ('device_1', 2, False)])
        self.assertEqual(log[2]['heart'], '70 to 71')


if __name__ == '__main__':
    unittest.main()
