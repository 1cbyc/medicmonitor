import hmac
import math

from flask import Blueprint, abort, current_app, jsonify, redirect, render_template, request, url_for
from sqlalchemy import func

from . import db
from .alert_system import send_email_alert
from .models import DeviceData
from .monitoring import WINDOW, board_order, charts, clock, day, fault_log, natural, parse_reading, plural, rate, summarise

LOG_WINDOW = 1000
PAGE_SIZE = 50

bp = Blueprint('main', __name__)


@bp.app_context_processor
def helpers():
    return {'clock': clock, 'day': day, 'plural': plural, 'rate': rate, 'simulated': current_app.config['SIMULATED']}


def load_recent(limit=WINDOW):
    """The last `limit` readings of every device, oldest first."""
    newest_first = func.row_number().over(
        partition_by=DeviceData.device_id,
        order_by=(DeviceData.timestamp.desc(), DeviceData.id.desc()),
    ).label('n')
    ranked = db.session.query(DeviceData.id, newest_first).subquery()
    return (
        DeviceData.query.join(ranked, DeviceData.id == ranked.c.id)
        .filter(ranked.c.n <= limit)
        .order_by(DeviceData.timestamp, DeviceData.id)
        .all()
    )


def newest_of(devices):
    return max((d.latest.timestamp for d in devices), default=None)


@bp.route('/health')
def health():
    return jsonify({'status': 'ok'})


@bp.route('/')
def dashboard():
    devices = board_order(summarise(load_recent()))
    return render_template('dashboard.html', devices=devices, newest=newest_of(devices))


@bp.route('/device/<device_id>')
def device(device_id):
    rows = (
        DeviceData.query.filter_by(device_id=device_id)
        .order_by(DeviceData.timestamp.desc(), DeviceData.id.desc())
        .limit(WINDOW)
        .all()
    )
    if not rows:
        abort(404)
    found = summarise(reversed(rows))[0]
    ids = sorted((r[0] for r in db.session.query(DeviceData.device_id).distinct()), key=natural)
    return render_template('device.html', device=found, ids=ids, chart=charts(found), newest=found.latest.timestamp)


@bp.route('/faults')
def faults():
    devices = summarise(load_recent(LOG_WINDOW))
    chosen = request.args.get('device', '')
    log = fault_log([d for d in devices if not chosen or d.id == chosen])
    last = max(1, math.ceil(len(log) / PAGE_SIZE))
    page = min(max(1, request.args.get('page', 1, type=int)), last)
    first = (page - 1) * PAGE_SIZE
    return render_template(
        'faults.html',
        log=log,
        shown=log[first:first + PAGE_SIZE],
        first=first,
        open_count=sum(f['open'] for f in log),
        page=page,
        last=last,
        chosen=chosen,
        ids=sorted((d.id for d in devices), key=natural),
        newest=newest_of(devices),
    )


# Old addresses from before the redesign.
@bp.route('/alerts')
def old_alerts():
    return redirect(url_for('main.faults'), 301)


@bp.route('/status')
@bp.route('/historical')
def old_charts():
    return redirect(url_for('main.dashboard'), 301)


@bp.app_errorhandler(404)
def not_found(_error):
    return render_template('not_found.html', newest=None), 404


@bp.route('/api/readings', methods=['POST'])
def receive_reading():
    token = current_app.config['INGEST_TOKEN']
    if not token:
        return jsonify({'error': 'Sending readings is switched off.'}), 503
    given = request.headers.get('Authorization', '').removeprefix('Bearer ')
    if not hmac.compare_digest(given.encode(), token.encode()):
        return jsonify({'error': 'Wrong or missing token.'}), 401
    reading, error = parse_reading(request.get_json(silent=True, force=True))
    if error:
        return jsonify({'error': error}), 400

    before = (
        DeviceData.query.filter_by(device_id=reading['device_id'])
        .order_by(DeviceData.timestamp.desc(), DeviceData.id.desc())
        .first()
    )
    # One email when a device goes into fault, not one for every fault reading.
    late = before is not None and before.timestamp > reading['timestamp']
    new_fault = reading['status'] == 'FAULT' and not late and (before is None or before.status != 'FAULT')
    db.session.add(DeviceData(**reading))
    db.session.commit()
    if new_fault:
        send_email_alert(reading['device_id'])
    return jsonify({'ok': True, 'reading': {**reading, 'timestamp': reading['timestamp'].isoformat(' ')}}), 201
