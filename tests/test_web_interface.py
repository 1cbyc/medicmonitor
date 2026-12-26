import unittest

from tests.helpers import AppTestCase


class TestWebInterface(AppTestCase):

    def page(self, path, status=200):
        response = self.client.get(path)
        self.assertEqual(response.status_code, status)
        return response.get_data(as_text=True)

    def test_pages_with_no_readings(self):
        self.assertIn('No readings yet', self.page('/'))
        self.assertIn('No faults', self.page('/faults'))
        self.assertIn('Page not found', self.page('/device/device_1', 404))

    def test_dashboard(self):
        self.add(1)
        self.add(2, 'FAULT', 'device_2')
        html = self.page('/')
        self.assertIn('<h1>1 of 2 devices in fault</h1>', html)
        self.assertIn('simulated readings, not a live feed', html)

    def test_device(self):
        for second, status in ((1, 'OK'), (2, 'FAULT'), (3, 'OK')):
            self.add(second, status)
        html = self.page('/device/device_1')
        self.assertIn('OK since 10:00:03. 1 of its last 3 readings was a fault', html)
        self.assertIn('class="shade" d="M250 0H750V190H250z"', html)

    def test_device_without_infusion_readings(self):
        self.add(1, infusion_rate=None)
        self.assertIn('has not sent any infusion rate readings', self.page('/device/device_1'))

    def test_faults(self):
        self.add(1, 'FAULT')
        self.assertIn('<h1>1 fault, 1 still open</h1>', self.page('/faults'))
        self.assertIn('nope has no recorded faults', self.page('/faults?device=nope'))

    def test_names_are_escaped(self):
        self.add(1, device_id='<b>x')
        self.assertNotIn('<b>x', self.page('/') + self.page('/faults'))

    def test_old_addresses_redirect(self):
        self.assertEqual(self.client.get('/alerts').location, '/faults')
        self.assertEqual(self.client.get('/historical').location, '/')


if __name__ == '__main__':
    unittest.main()
