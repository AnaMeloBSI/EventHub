from unittest.mock import patch

from test_ana_services import registrations_client, events_client, make_token, INTERNAL_TOKEN


EVENT_OWNERS = {"evt-1": "org-1", "evt-2": "org-2"}


def _create_registration(client, event_id, participant_id):
    resp = client.post(
        "/internal/registrations",
        headers={"X-Internal-Token": INTERNAL_TOKEN},
        json={"event_id": event_id, "participant_id": participant_id, "capacity": 10},
    )
    assert resp.status_code == 201
    return resp.get_json()["registration_id"]


def _fake_event(event_id):
    return {"event_id": event_id, "organizer_id": EVENT_OWNERS.get(event_id)}


def test_registration_counts_are_public(registrations_client):
    _create_registration(registrations_client, "evt-1", "part-1")
    _create_registration(registrations_client, "evt-1", "part-2")
    _create_registration(registrations_client, "evt-2", "part-1")

    resp = registrations_client.get("/registrations/counts?event_ids=evt-1,evt-2,evt-3")
    assert resp.status_code == 200
    assert resp.get_json() == {"evt-1": 2, "evt-2": 1, "evt-3": 0}


def test_lookup_by_short_code_only_in_own_events(registrations_client):
    reg_1 = _create_registration(registrations_client, "evt-1", "part-1")
    reg_2 = _create_registration(registrations_client, "evt-2", "part-1")

    org_1 = {"Authorization": f"Bearer {make_token('org-1', 'ORGANIZER')}"}
    participant = {"Authorization": f"Bearer {make_token('part-1', 'PARTICIPANT')}"}

    with patch(
        "app.services.registration_service._fetch_event_from_service",
        side_effect=_fake_event,
    ):
        found = registrations_client.get(
            f"/registrations/lookup?code={reg_1[:8].upper()}", headers=org_1
        )
        assert found.status_code == 200
        assert found.get_json()["registration_id"] == reg_1

        other_event = registrations_client.get(
            f"/registrations/lookup?code={reg_2[:8]}", headers=org_1
        )
        assert other_event.status_code == 404

        too_short = registrations_client.get(
            "/registrations/lookup?code=abc", headers=org_1
        )
        assert too_short.status_code == 400

        forbidden = registrations_client.get(
            f"/registrations/lookup?code={reg_1[:8]}", headers=participant
        )
        assert forbidden.status_code == 403


def test_event_campus_is_validated_and_defaults_to_januaria(events_client):
    org = {"Authorization": f"Bearer {make_token('org-1', 'ORGANIZER')}"}
    base = {
        "title": "Minicurso de Docker",
        "description": "Containers na prática.",
        "event_type": "WORKSHOP",
        "location": "Laboratório 3",
        "start_at": "2027-03-15T17:00:00Z",
        "end_at": "2027-03-15T21:00:00Z",
        "capacity": 30,
    }

    sem_campus = events_client.post("/events", headers=org, json=base)
    assert sem_campus.status_code == 201
    assert sem_campus.get_json()["campus"] == "Januária"

    montes_claros = events_client.post("/events", headers=org, json={**base, "campus": "Montes Claros"})
    assert montes_claros.status_code == 201
    assert montes_claros.get_json()["campus"] == "Montes Claros"

    invalido = events_client.post("/events", headers=org, json={**base, "campus": "Campus X"})
    assert invalido.status_code == 400
