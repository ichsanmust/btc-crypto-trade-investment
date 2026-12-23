"""spot_plan_levels and spot_transactions.plan_level_id: DCA plan (Spot page)

Revision ID: 0006
Revises: 0005
"""
from alembic import op
import sqlalchemy as sa


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('spot_plan_levels',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('price_idr', sa.Numeric(precision=24, scale=4), nullable=False),
    sa.Column('amount_idr', sa.Numeric(precision=24, scale=2), nullable=False),
    sa.Column('hit_ts', sa.BigInteger(), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.add_column('spot_transactions', sa.Column('plan_level_id', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('spot_transactions', 'plan_level_id')
    op.drop_table('spot_plan_levels')
