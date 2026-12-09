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


def _base_event(**extra):
    data = {
        "title": "Palestra de IA",
        "description": "Introdução.",
        "event_type": "LECTURE",
        "location": "Auditório",
        "start_at": "2027-05-10T13:00:00Z",
        "end_at": "2027-05-10T15:00:00Z",
        "capacity": 50,
    }
    data.update(extra)
    return data


def test_organizer_edit_sends_event_back_to_approval(events_client):
    org = {"Authorization": f"Bearer {make_token('org-1', 'ORGANIZER')}"}
    admin = {"Authorization": f"Bearer {make_token('adm-1', 'ADMIN')}"}

    created = events_client.post(
        "/events",
        headers=org,
        json=_base_event(speaker_name="Profa. Ana", speaker_email="Ana@IFNMG.edu.br"),
    )
    assert created.status_code == 201
    event = created.get_json()
    assert event["speaker_email"] == "ana@ifnmg.edu.br"

    events_client.patch(f"/events/{event['event_id']}/approve", headers=admin)

    edited = events_client.put(f"/events/{event['event_id']}", headers=org, json={"location": "Sala 2"})
    assert edited.status_code == 200
    assert edited.get_json()["status"] == "PENDING"

    events_client.patch(f"/events/{event['event_id']}/approve", headers=admin)
    admin_edit = events_client.put(f"/events/{event['event_id']}", headers=admin, json={"capacity": 60})
    assert admin_edit.get_json()["status"] == "APPROVED"

    bad_email = events_client.post("/events", headers=org, json=_base_event(speaker_email="ana@"))
    assert bad_email.status_code == 400


def test_checkin_rejects_qr_from_another_event(registrations_client):
    reg = _create_registration(registrations_client, "evt-1", "part-1")
    org_1 = {"Authorization": f"Bearer {make_token('org-1', 'ORGANIZER')}"}

    with patch(
        "app.services.registration_service._fetch_event_from_service",
        side_effect=_fake_event,
    ), patch(
        "app.services.registration_service._fetch_participant_from_identity",
        return_value={"user_id": "part-1", "name": "Aluno", "email": "a@ifnmg.edu.br"},
    ):
        wrong = registrations_client.post(
            f"/registrations/{reg}/qr/confirm", headers=org_1, json={"event_id": "evt-2"}
        )
        assert wrong.status_code == 409

        right = registrations_client.post(
            f"/registrations/{reg}/qr/confirm", headers=org_1, json={"event_id": "evt-1"}
        )
        assert right.status_code == 200


def test_registration_stats_only_for_admin(registrations_client):
    _create_registration(registrations_client, "evt-1", "part-1")
    _create_registration(registrations_client, "evt-1", "part-2")

    admin = {"Authorization": f"Bearer {make_token('adm-1', 'ADMIN')}"}
    org = {"Authorization": f"Bearer {make_token('org-1', 'ORGANIZER')}"}

    stats = registrations_client.get("/registrations/stats", headers=admin)
    assert stats.status_code == 200
    assert stats.get_json()["totals"]["confirmed"] == 2
    assert stats.get_json()["by_event"]["evt-1"]["confirmed"] == 2

    assert registrations_client.get("/registrations/stats", headers=org).status_code == 403
