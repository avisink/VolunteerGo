"""The aiSearch flag (FEATURE_FLAGS.md): off, /search and /opps answer 503 and the startup
opportunity load is skipped; the service itself still starts."""
import pytest
from fastapi.testclient import TestClient

import feature_flags
import main
from tests.conftest import SAMPLE_OPPS, _fake_api_response
from unittest.mock import patch

SHIPPED = feature_flags.FEATURE_FLAGS["aiSearch"]
UNAVAILABLE = {"error": "Feature temporarily unavailable", "feature": "aiSearch"}


@pytest.fixture
def ai_search_off():
    feature_flags.FEATURE_FLAGS["aiSearch"] = False
    yield
    feature_flags.FEATURE_FLAGS["aiSearch"] = SHIPPED


def test_ships_on():
    assert SHIPPED is True


def test_off_search_and_opps_answer_503(ai_search_off):
    with patch.object(main.requests, "get", return_value=_fake_api_response(SAMPLE_OPPS)) as mock_get:
        with TestClient(main.app) as client:  # the service still starts
            search = client.post("/search", json={"search_prompt": "beach"})
            opps = client.get("/opps")
            assert mock_get.call_count == 0  # startup load skipped
    assert search.status_code == 503 and search.json() == UNAVAILABLE
    assert opps.status_code == 503 and opps.json() == UNAVAILABLE


def test_on_search_answers(client):
    response = client.post("/search", json={"search_prompt": "beach"})
    assert response.status_code == 200
    assert response.json()["recommendations"][0]["id"] == 1
