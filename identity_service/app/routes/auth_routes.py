
from flask import Blueprint, request, jsonify
from app.extensions import db
from app.models.user import User
from app.services.auth_service import (
    generate_access_token,
    require_role,
    require_internal_service,
    VALID_ROLES
)

auth_bp = Blueprint("auth", __name__)


def error_response(code: str, message: str, status: int, details=None):
    return jsonify({
        "error": {
            "code": code,
            "message": message,
            "details": details or {}
        }
    }), status


@auth_bp.route("/health", methods=["GET"])
def health():
    return jsonify({
        "status": "UP",
        "service": "identity-service"
    }), 200


@auth_bp.route("/auth/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not name or not email or not password:
        return error_response(
            "VALIDATION_ERROR",
            "Fields name, email and password are required.",
            400
        )

    if User.query.filter_by(email=email).first():
        return error_response(
            "EMAIL_ALREADY_EXISTS",
            "A user with this email already exists.",
            409
        )

    user = User(name=name, email=email, role="PARTICIPANT")
    user.set_password(password)

    db.session.add(user)
    db.session.commit()

    return jsonify(user.to_dict()), 201


@auth_bp.route("/auth/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}

    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""

    if not email or not password:
        return error_response(
            "VALIDATION_ERROR",
            "Fields email and password are required.",
            400
        )

    user = User.query.filter_by(email=email).first()

    if not user or not user.check_password(password) or not user.is_active:
        return error_response(
            "INVALID_CREDENTIALS",
            "Invalid email or password.",
            401
        )

    token = generate_access_token(user)

    return jsonify({
        "access_token": token,
        "token_type": "Bearer",
        "user": user.to_dict()
    }), 200


@auth_bp.route("/auth/me", methods=["GET"])
@require_role("ADMIN", "ORGANIZER", "PARTICIPANT")
def get_me():
    user_id = request.current_user["sub"]
    user = db.session.get(User, user_id)

    if not user:
        return error_response(
            "USER_NOT_FOUND",
            "User not found.",
            404
        )

    return jsonify(user.to_dict()), 200


@auth_bp.route("/auth/users", methods=["POST"])
@require_role("ADMIN")
def create_privileged_user():
    data = request.get_json(silent=True) or {}

    name = (data.get("name") or "").strip()
    email = (data.get("email") or "").strip().lower()
    password = data.get("password") or ""
    role = (data.get("role") or "").strip().upper()

    if not name or not email or not password or role not in VALID_ROLES:
        return error_response(
            "VALIDATION_ERROR",
            "Valid name, email, password and role are required.",
            400
        )

    if User.query.filter_by(email=email).first():
        return error_response(
            "EMAIL_ALREADY_EXISTS",
            "A user with this email already exists.",
            409
        )

    user = User(name=name, email=email, role=role)
    user.set_password(password)

    db.session.add(user)
    db.session.commit()

    return jsonify(user.to_dict()), 201


@auth_bp.route("/internal/users/<string:user_id>", methods=["GET"])
@require_internal_service
def get_user_internal(user_id):
    user = db.session.get(User, user_id)

    if not user:
        return error_response(
            "USER_NOT_FOUND",
            "User not found.",
            404
        )

    if user.role != "PARTICIPANT" or not user.is_active:
        return error_response(
            "USER_NOT_ELIGIBLE",
            "User is not an active participant.",
            404
        )

    return jsonify({
        "user_id": user.user_id,
        "name": user.name,
        "email": user.email
    }), 200
