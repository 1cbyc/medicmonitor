"""Store infusion rate and text device ids.

Revision ID: b7c40e19d2aa
Revises: a261e63c1e9c
Create Date: 2026-12-26 14:00:00

"""
from alembic import op
import sqlalchemy as sa


revision = 'b7c40e19d2aa'
down_revision = 'a261e63c1e9c'
branch_labels = None
depends_on = None


def upgrade():
    with op.batch_alter_table('device_data') as table:
        table.add_column(sa.Column('infusion_rate', sa.Float(), nullable=True))
        # Numbered devices take the names used everywhere else: 3 becomes device_3.
        table.alter_column(
            'device_id',
            existing_type=sa.Integer(),
            type_=sa.String(length=50),
            existing_nullable=False,
            postgresql_using="'device_' || device_id",
        )
        table.create_index('ix_device_data_timestamp', ['timestamp'])
        table.create_index('ix_device_data_device_id', ['device_id'])


def downgrade():
    with op.batch_alter_table('device_data') as table:
        table.drop_index('ix_device_data_device_id')
        table.drop_index('ix_device_data_timestamp')
        table.alter_column(
            'device_id',
            existing_type=sa.String(length=50),
            type_=sa.Integer(),
            existing_nullable=False,
            # Fails on a device name with no number in it, rather than losing which device it was.
            postgresql_using="regexp_replace(device_id, '\\D', '', 'g')::integer",
        )
        table.drop_column('infusion_rate')
