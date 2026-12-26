"""Creates or updates the tables, then loads the simulated readings if there are none."""
import csv
import os
from datetime import datetime

from flask_migrate import stamp, upgrade
from sqlalchemy import inspect

from app import create_app, db
from app.models import DeviceData

HERE = os.path.dirname(os.path.abspath(__file__))
MIGRATIONS = os.path.join(HERE, 'migrations')
SEED = os.path.join(HERE, 'data', 'simulated_data.csv')


def prepare_tables():
    tables = inspect(db.engine).get_table_names()
    if 'device_data' in tables and 'alembic_version' not in tables:
        # Made by an older version of this script, which skipped migrations.
        columns = {c['name'] for c in inspect(db.engine).get_columns('device_data')}
        stamp(MIGRATIONS, 'b7c40e19d2aa' if 'infusion_rate' in columns else 'a261e63c1e9c')
    upgrade(MIGRATIONS)


def seed():
    existing = DeviceData.query.count()
    if existing:
        print(f'Database already has {existing} readings.')
        return
    with open(SEED, newline='') as f:
        readings = [
            DeviceData(
                timestamp=datetime.fromisoformat(row['timestamp']),
                heart_rate=int(row['heart_rate']),
                infusion_rate=float(row['infusion_rate']) if row['infusion_rate'] else None,
                device_id=row['device_id'],
                status=row['status'],
            )
            for row in csv.DictReader(f)
        ]
    db.session.add_all(readings)
    db.session.commit()
    print(f'Loaded {len(readings)} simulated readings.')


if __name__ == '__main__':
    with create_app().app_context():
        prepare_tables()
        seed()
