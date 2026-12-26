"""Turns raw readings into what the pages show. worker/src/data.js and pages.js hold the same rules."""
import math
import re
from datetime import datetime, timezone
from itertools import groupby

WINDOW = 100
PLOT_HEIGHT = 190


def natural(device_id):
    return [(1, int(p), '') if p.isdigit() else (0, 0, p.lower()) for p in re.split(r'(\d+)', device_id) if p]


def plural(n, word):
    return f"{n} {word}{'' if n == 1 else 's'}"


def rate(value):
    return 'none' if value is None else f'{value:.2f}'


def day(when):
    return f"{when.day} {when.strftime('%b')}"


def clock(when, newest):
    """Time of day, with the date added when it differs from the newest reading's date."""
    prefix = '' if when.date() == newest.date() else day(when) + ' '
    return prefix + when.strftime('%H:%M:%S')


def fix(n):
    """One decimal place, without a trailing .0, for SVG paths."""
    n = math.floor(n * 10 + 0.5) / 10
    return int(n) if n == int(n) else n


class Device:
    """One device and its readings, oldest first."""

    def __init__(self, device_id, readings):
        self.id = device_id
        self.readings = readings
        self.latest = readings[-1]
        self.faults = sum(r.status == 'FAULT' for r in readings)
        self.runs = []
        for fault, group in groupby(enumerate(readings), key=lambda pair: pair[1].status == 'FAULT'):
            indexes = [i for i, _ in group]
            self.runs.append({'fault': fault, 'from': indexes[0], 'to': indexes[-1]})
        now = self.runs[-1]
        self.in_fault = now['fault']
        self.since = readings[now['from']].timestamp
        # The fault began before the oldest reading we loaded.
        self.since_is_cut = now['fault'] and now['from'] == 0

    def tape(self):
        bad = good = ''
        for r in self.runs:
            width = 3 * (r['to'] - r['from'] + 1) - 1
            if r['fault']:
                bad += f"M{3 * r['from']} 0h{width}v26h-{width}z"
            else:
                good += f"M{3 * r['from']} 22h{width}v4h-{width}z"
        return {'bad': bad, 'good': good, 'width': 3 * len(self.readings) - 1}


def summarise(rows):
    groups = {}
    for r in rows:
        groups.setdefault(r.device_id, []).append(r)
    return [Device(device_id, readings) for device_id, readings in groups.items()]


def board_order(devices):
    """Devices in fault first, longest-running fault at the top."""
    return sorted(
        devices,
        key=lambda d: (not d.in_fault, d.since if d.in_fault else datetime.min, natural(d.id)),
    )


def fault_log(devices):
    """Back-to-back fault readings as single faults. Open ones first, then most recent."""
    log = []
    for d in devices:
        for r in d.runs:
            if not r['fault']:
                continue
            part = d.readings[r['from']:r['to'] + 1]
            log.append({
                'id': d.id,
                'start': part[0].timestamp,
                'end': part[-1].timestamp,
                'open': r['to'] == len(d.readings) - 1,
                'count': len(part),
                'heart': span([p.heart_rate for p in part], str),
                'infusion': span([p.infusion_rate for p in part], rate),
            })
    log.sort(key=lambda f: natural(f['id']))
    log.sort(key=lambda f: f['start'], reverse=True)
    log.sort(key=lambda f: not f['open'])
    return log


def span(values, show):
    known = [v for v in values if v is not None]
    if not known:
        return 'none'
    low, high = min(known), max(known)
    return show(low) if low == high else f'{show(low)} to {show(high)}'


def scale(values):
    """Round axis limits with at most six labelled ticks."""
    low, high = min(values), max(values)
    if low == high:
        low, high = low - 1, high + 1
    steps = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
    step = next((s for s in steps if (high - low) / s <= 5), 10000)
    first, last = math.ceil(low / step - 1e-9), math.floor(high / step + 1e-9)
    pad = (high - low) * 0.08
    return low - pad, high + pad, [fix(k * step) for k in range(first, last + 1)]


def charts(device):
    """Everything the device page needs to draw its two charts."""
    times = [r.timestamp.replace(microsecond=0, tzinfo=timezone.utc).timestamp() for r in device.readings]
    n, start, total = len(times), times[0], times[-1] - times[0]
    if total:
        xs = [fix((t - start) / total * 1000) for t in times]
    else:
        xs = [fix(i / (n - 1) * 1000) if n > 1 else 500 for i in range(n)]
    edges = [0] + [fix((a + b) / 2) for a, b in zip(xs, xs[1:])] + [1000]
    shade = ''.join(
        f"M{edges[r['from']]} 0H{edges[r['to'] + 1]}V{PLOT_HEIGHT}H{edges[r['from']]}z"
        for r in device.runs if r['fault']
    )
    newest = device.latest.timestamp
    plots = [
        plot(device, xs, 'heart_rate', 'Heart rate', 'bpm', str),
        plot(device, xs, 'infusion_rate', 'Infusion rate', 'mL/hr', rate),
    ]
    axis = [
        clock(datetime.fromtimestamp(start + total * k / 3, timezone.utc).replace(tzinfo=None), newest)
        for k in range(4)
    ]
    points = [
        {
            'x': x,
            't': clock(r.timestamp, newest),
            'heart_rate': r.heart_rate,
            'infusion_rate': None if r.infusion_rate is None else rate(r.infusion_rate),
            'f': int(r.status == 'FAULT'),
        }
        for x, r in zip(xs, device.readings)
    ]
    return {'plots': plots, 'shade': shade, 'axis': axis, 'points': points, 'height': PLOT_HEIGHT}


def plot(device, xs, key, title, unit, show):
    values = [getattr(r, key) for r in device.readings]
    known = [v for v in values if v is not None]
    if not known:
        return {'title': title, 'empty': True}
    low, high, ticks = scale(known)

    def y(value):
        return fix((high - value) / (high - low) * PLOT_HEIGHT)

    path, pen = '', False
    for x, value in zip(xs, values):
        if value is None:
            pen = False
            continue
        path += f"{'L' if pen else 'M'}{x} {y(value)}"
        pen = True
    return {
        'key': key, 'title': title, 'unit': unit, 'empty': False, 'path': path,
        'latest': 'none' if values[-1] is None else show(values[-1]),
        'grid': ''.join(f'M0 {y(t)}H1000' for t in ticks),
        'ticks': [{'label': t, 'top': y(t)} for t in ticks],
    }


STAMP = re.compile(r'^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})?$')


def is_number(value, highest):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= highest


def parse_reading(body):
    """Checks one posted reading. Returns (reading, None) or (None, error). Times without a zone are UTC."""
    if not isinstance(body, dict):
        return None, 'Send a JSON object.'
    device_id = body.get('device_id')
    device_id = device_id.strip() if isinstance(device_id, str) else ''
    if not re.fullmatch(r'[A-Za-z0-9_.-]{1,50}', device_id):
        return None, 'device_id must be 1 to 50 letters, digits, dots, dashes or underscores.'
    heart = body.get('heart_rate')
    if not is_number(heart, 400):
        return None, 'heart_rate must be a number from 0 to 400.'
    infusion = body.get('infusion_rate')
    if infusion is not None and not is_number(infusion, 10000):
        return None, 'infusion_rate must be a number from 0 to 10000.'
    status = body.get('status') or 'OK'
    if status not in ('OK', 'FAULT'):
        return None, 'status must be OK or FAULT.'
    when = datetime.now(timezone.utc)
    if body.get('timestamp') is not None:
        text = str(body['timestamp'])
        try:
            if not STAMP.match(text):
                raise ValueError(text)
            when = datetime.fromisoformat(text)
        except ValueError:
            return None, 'timestamp must look like 2026-12-26 13:51:05.'
        when = when.astimezone(timezone.utc) if when.tzinfo else when
    return {
        'timestamp': when.replace(tzinfo=None, microsecond=0),
        'device_id': device_id,
        'heart_rate': math.floor(heart + 0.5),
        'infusion_rate': infusion,
        'status': status,
    }, None
