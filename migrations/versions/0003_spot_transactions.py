"""spot_transactions: manual BTC spot buys/sells on Indodax (Spot page)

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa


revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('spot_transactions',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('side', sa.String(length=4), nullable=False),
    sa.Column('executed_ts', sa.BigInteger(), nullable=False),
    sa.Column('price_idr', sa.Numeric(precision=24, scale=4), nullable=False),
    sa.Column('quantity', sa.Numeric(precision=24, scale=10), nullable=False),
    sa.Column('total_idr', sa.Numeric(precision=24, scale=2), nullable=False),
    sa.Column('fee_idr', sa.Numeric(precision=20, scale=2), nullable=False),
    sa.Column('exchange', sa.String(length=32), nullable=False),
    sa.Column('notes', sa.Text(), nullable=True),
    sa.Column('created_ts', sa.BigInteger(), nullable=False),
    sa.Column('updated_ts', sa.BigInteger(), nullable=False),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index('ix_spot_transactions_executed_ts', 'spot_transactions', ['executed_ts'])


def downgrade() -> None:
    op.drop_index('ix_spot_transactions_executed_ts', table_name='spot_transactions')
    op.drop_table('spot_transactions')
