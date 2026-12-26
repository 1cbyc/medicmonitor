from . import db

class DeviceData(db.Model):
    __tablename__ = 'device_data'
    id = db.Column(db.Integer, primary_key=True)
    timestamp = db.Column(db.DateTime, nullable=False, index=True)
    heart_rate = db.Column(db.Integer, nullable=False)
    infusion_rate = db.Column(db.Float, nullable=True)
    device_id = db.Column(db.String(50), nullable=False, index=True)
    status = db.Column(db.String(50), nullable=False)
