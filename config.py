import os

from dotenv import load_dotenv

load_dotenv()


def database_uri():
    uri = os.getenv('SQLALCHEMY_DATABASE_URI', 'postgresql://localhost:5432/medical_device_monitor')
    return uri.replace('postgresql://', 'postgresql+psycopg2://', 1)


class Config:
    """Every setting comes from the environment or .env. Never put a password in this file."""
    SQLALCHEMY_DATABASE_URI = database_uri()
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    # Devices send this token with each reading. Leave it empty to refuse all readings.
    INGEST_TOKEN = os.getenv('INGEST_TOKEN', '')
    # Set to false once real devices are sending readings.
    SIMULATED = os.getenv('SIMULATED', 'true').lower() == 'true'
