
from flask import Blueprint, request, jsonify, g

from app.auth import require_role, require_internal_service, error_response
from app.services import event_service
from app.services.event_service import BusinessError


event_bp = Blueprint("events", __name__)


@event_bp.errorhandler(BusinessError)
def handle_business_error(err):
    return error_response(
        err.status_code,
        err.code,
        err.message,
        err.details
    )


@event_bp.get("/health")
def health():
    return jsonify({
        "status": "ok",
        "service": "events-service"
    }), 200


@event_bp.get("/events")
def get_events():
    events = event_service.list_events(only_approved=True)
    return jsonify([e.to_dict() for e in events]), 200


@event_bp.get("/events/mine")
@require_role("ORGANIZER")
def get_my_events():
    events = event_service.list_my_events(
        g.current_user["user_id"]
    )
    return jsonify([event.to_dict() for event in events]), 200


# NOVA ROTA: listar eventos pendentes para o administrador
@event_bp.get("/events/pending")
@require_role("ADMIN")
def get_pending_events():
    events = event_service.list_events(only_approved=False)

    pending_events = [
        event for event in events
        if event.status == "PENDING"
    ]

    return jsonify([
        event.to_dict() for event in pending_events
    ]), 200


@event_bp.get("/events/all")
@require_role("ADMIN")
def get_all_events():
    events = event_service.list_events_by_status(request.args.get("status"))
    return jsonify([event.to_dict() for event in events]), 200


@event_bp.get("/events/<string:event_id>")
def get_event(event_id):
    event = event_service.get_event_by_id(event_id, only_approved=True)
    return jsonify(event.to_dict()), 200


@event_bp.post("/events")
@require_role("ORGANIZER")
def create_event():
    data = request.get_json(silent=True)
    event = event_service.create_event(
        data,
        organizer_id=g.current_user["user_id"]
    )
    return jsonify(event.to_dict()), 201


@event_bp.put("/events/<string:event_id>")
@require_role("ORGANIZER", "ADMIN")
def update_event(event_id):
    data = request.get_json(silent=True)
    event = event_service.update_event(event_id, data, g.current_user)
    return jsonify(event.to_dict()), 200


@event_bp.patch("/events/<string:event_id>/approve")
@require_role("ADMIN")
def approve_event(event_id):
    event = event_service.approve_event(event_id)
    return jsonify(event.to_dict()), 200


@event_bp.patch("/events/<string:event_id>/reject")
@require_role("ADMIN")
def reject_event(event_id):
    data = request.get_json(silent=True) or {}
    event = event_service.reject_event(event_id, data.get("reason"))
    return jsonify(event.to_dict()), 200


@event_bp.patch("/events/<string:event_id>/cancel")
@require_role("ADMIN")
def cancel_event(event_id):
    data = request.get_json(silent=True) or {}
    event = event_service.cancel_event(event_id, data.get("reason"))
    return jsonify(event.to_dict()), 200


@event_bp.patch("/events/<string:event_id>/archive")
@require_role("ADMIN")
def archive_event(event_id):
    data = request.get_json(silent=True) or {}
    event = event_service.set_event_archived(event_id, data.get("archived", True))
    return jsonify(event.to_dict()), 200


@event_bp.get("/internal/events/<string:event_id>")
@require_internal_service
def internal_get_event(event_id):
    event = event_service.get_event_by_id(
        event_id,
        only_approved=False
    )
    return jsonify(event.to_dict()), 200
