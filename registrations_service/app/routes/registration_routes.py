
from flask import Blueprint, request, jsonify, g

from app.auth import require_role, require_internal_service, error_response
from app.services import registration_service
from app.services.registration_service import BusinessError


registration_bp = Blueprint("registrations", __name__)


@registration_bp.errorhandler(BusinessError)
def handle_business_error(err):
    return error_response(
        err.status_code,
        err.code,
        err.message,
        err.details
    )


@registration_bp.get("/health")
def health():
    return jsonify({
        "status": "ok",
        "service": "registrations-service"
    }), 200


@registration_bp.post("/internal/registrations")
@require_internal_service
def internal_create_registration():
    data = request.get_json(silent=True) or {}

    reg = registration_service.create_registration(
        event_id=data.get("event_id"),
        participant_id=data.get("participant_id"),
        capacity=data.get("capacity"),
    )

    return jsonify(reg.to_dict()), 201


@registration_bp.get("/internal/registrations/check-attendance")
@require_internal_service
def internal_check_attendance():
    event_id = request.args.get("event_id")
    participant_id = request.args.get("participant_id")

    if not event_id or not participant_id:
        return error_response(
            400,
            "MISSING_PARAMS",
            "event_id and participant_id query params are required."
        )

    result = registration_service.check_attendance(
        event_id,
        participant_id
    )

    return jsonify(result), 200


@registration_bp.get("/registrations/counts")
def get_registration_counts():
    event_ids = (request.args.get("event_ids") or "").split(",")
    counts = registration_service.count_confirmed_registrations(event_ids)
    return jsonify(counts), 200


@registration_bp.get("/registrations/stats")
@require_role("ADMIN")
def get_registration_stats():
    return jsonify(registration_service.registration_stats()), 200


@registration_bp.get("/registrations/lookup")
@require_role("ORGANIZER", "ADMIN")
def lookup_registration():
    result = registration_service.lookup_registration_by_code(
        request.args.get("code"),
        g.current_user
    )
    return jsonify(result), 200


@registration_bp.get("/registrations/me")
@require_role("PARTICIPANT")
def get_my_registrations():
    regs = registration_service.list_my_registrations(
        g.current_user["user_id"]
    )

    return jsonify([r.to_dict() for r in regs]), 200


@registration_bp.delete("/registrations/<string:registration_id>")
@require_role("PARTICIPANT", "ADMIN")
def delete_registration(registration_id):
    reg = registration_service.cancel_registration(
        registration_id,
        g.current_user
    )

    return jsonify(reg.to_dict()), 200


@registration_bp.get("/events/<string:event_id>/registrations")
@require_role("ORGANIZER", "ADMIN")
def get_event_registrations(event_id):
    regs = registration_service.list_event_registrations(
        event_id,
        g.current_user
    )

    return jsonify(regs), 200


@registration_bp.patch("/registrations/<string:registration_id>/attendance")
@require_role("ORGANIZER", "ADMIN")
def patch_attendance(registration_id):
    data = request.get_json(silent=True) or {}

    reg = registration_service.mark_attendance(
        registration_id,
        data.get("attendance_status"),
        g.current_user
    )

    return jsonify(reg.to_dict()), 200


@registration_bp.get("/registrations/<string:registration_id>/qr")
@require_role("PARTICIPANT", "ORGANIZER", "ADMIN")
def validate_qr_code(registration_id):
    if g.current_user["role"] == "PARTICIPANT":
        result = registration_service.get_participant_qr(
            registration_id,
            g.current_user
        )
    else:
        result = registration_service.get_registration_for_qr(
            registration_id,
            g.current_user,
            request.args.get("event_id")
        )

    return jsonify(result), 200


@registration_bp.post("/registrations/<string:registration_id>/qr/confirm")
@require_role("ORGANIZER", "ADMIN")
def confirm_qr_code_attendance(registration_id):
    data = request.get_json(silent=True) or {}
    reg = registration_service.confirm_qr_attendance(
        registration_id,
        g.current_user,
        data.get("event_id")
    )

    return jsonify({
        "message": "Attendance confirmed successfully.",
        "registration": reg.to_dict()
    }), 200
