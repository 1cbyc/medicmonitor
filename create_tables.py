"""Kept so old instructions still work. init_db.py now sets up the database."""
from app import create_app
from init_db import prepare_tables, seed

if __name__ == '__main__':
    with create_app().app_context():
        prepare_tables()
        seed()
