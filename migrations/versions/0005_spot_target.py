"""spot_transactions.target_idr, target_hit_ts: sell target of a BUY and its Telegram alert (Spot page)

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa


revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column('spot_transactions', sa.Column('target_idr', sa.Numeric(precision=24, scale=4), nullable=True))
    op.add_column('spot_transactions', sa.Column('target_hit_ts', sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column('spot_transactions', 'target_hit_ts')
    op.drop_column('spot_transactions', 'target_idr')
