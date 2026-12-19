from bti.__main__ import startup_warnings
from bti.auth import set_password


def test_warns_on_missing_user(session):
    w = startup_warnings(session)
    assert len(w) == 1 and "user" in w[0]
    set_password(session, "owner", "correct-horse-battery", 0)
    assert startup_warnings(session) == []
