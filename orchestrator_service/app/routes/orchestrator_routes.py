from datetime import datetime, timezone
from flask import Blueprint, request, jsonify, g
from app.auth import require_role, error_response
from app.clients import service_clients
from app.clients.service_clients import OrchestrationError

orchestrator_bp = Blueprint("orchestrator", __name__)


@orchestrator_bp.errorhandler(OrchestrationError)
def handle_orchestration_error(err):
    return error_response(err.status_code, err.code, err.message, err.details)


def _event_has_ended(end_at):
    if not end_at:
        return False
    try:
        end_dt = datetime.fromisoformat(str(end_at).replace("Z", "+00:00"))
    except ValueError:
        return False
    if end_dt.tzinfo is None:
        end_dt = end_dt.replace(tzinfo=timezone.utc)
    return end_dt < datetime.now(timezone.utc)


@orchestrator_bp.get("/health")
def health():
    return jsonify({"status": "ok", "service": "orchestrator-service"}), 200


@orchestrator_bp.post("/registrations")
@require_role("PARTICIPANT")
def orchestrate_registration():
    """
    Orchestrate event registration flow (Validate Event -> Register -> Notify)
    ---
    tags:
      - Orchestrator
    security:
      - Bearer: []
    parameters:
      - in: body
        name: body
        required: true
        schema:
          type: object
          required:
            - event_id
          properties:
            event_id:
              type: string
    responses:
      201:
        description: Registration confirmed with notification status
      400:
        description: Missing event_id
      404:
        description: Event not found
      409:
        description: Event not approved, full, or duplicate registration
    """
    data = request.get_json(silent=True) or {}
    event_id = data.get("event_id")
    if not event_id:
        return error_response(400, "MISSING_FIELDS", "Field 'event_id' is required.")

    participant_id = g.current_user["user_id"]

    event_data = service_clients.get_event_details(event_id)
    if event_data.get("status") != "APPROVED":
        return error_response(409, "EVENT_NOT_APPROVED", "Event is not open for registration.")

    if _event_has_ended(event_data.get("end_at")):
        return error_response(409, "EVENT_ENDED", "This event has already ended.")

    registration_data = service_clients.create_domain_registration(
        event_id=event_id,
        participant_id=participant_id,
        capacity=event_data.get("capacity", 0),
    )

    notification_status = service_clients.send_registration_notification(
        user_id=participant_id,
        event_data=event_data,
        registration_data=registration_data,
    )

    response_payload = {
        **registration_data,
        "notification_status": notification_status,
    }
    return jsonify(response_payload), 201


@orchestrator_bp.patch("/events/<string:event_id>/cancel")
@require_role("ADMIN")
def orchestrate_event_cancellation(event_id):
    """
    Orchestrate event cancellation flow (Cancel Event -> List Registrations -> Notify Participants)
    ---
    tags:
      - Orchestrator
    security:
      - Bearer: []
    parameters:
      - in: path
        name: event_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          type: object
          required:
            - reason
          properties:
            reason:
              type: string
              example: "O palestrante não poderá comparecer."
    responses:
      200:
        description: Event cancelled and participants notified
      400:
        description: Missing reason
      403:
        description: Only ADMIN can cancel events
      404:
        description: Event not found
      409:
        description: Event is not approved or already cancelled
    """
    data = request.get_json(silent=True) or {}
    reason = (data.get("reason") or "").strip()
    if not reason:
        return error_response(400, "MISSING_REASON", "Field 'reason' is required.")

    authorization = request.headers.get("Authorization", "")

    event_data = service_clients.cancel_event(event_id, reason, authorization)

    registrations = service_clients.list_confirmed_registrations(event_id, authorization)
    if registrations is None:
        return jsonify({
            "event": event_data,
            "notification_status": "FAILED",
            "participants_notified": 0,
            "participants_total": None,
        }), 200

    notified = 0
    for reg in registrations:
        if service_clients.send_event_cancelled_notification(reg.get("participant_id"), event_data, reason):
            notified += 1

    if notified == len(registrations):
        status = "SENT"
    elif notified == 0:
        status = "FAILED"
    else:
        status = "PARTIAL"

    return jsonify({
        "event": event_data,
        "notification_status": status,
        "participants_notified": notified,
        "participants_total": len(registrations),
    }), 200
