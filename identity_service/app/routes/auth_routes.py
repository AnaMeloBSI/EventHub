
from datetime import datetime, timezone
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

    return jsonify(user.to_dict(include_photo=True)), 200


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
        "email": user.email,
        "photo": user.photo
    }), 200



ALLOWED_PHOTO_PREFIXES = ("data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,")
MAX_PHOTO_LENGTH = 400_000


def _now_iso():
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _current_user_or_404():
    user = db.session.get(User, request.current_user["sub"])
    if not user:
        return None, error_response("USER_NOT_FOUND", "User not found.", 404)
    return user, None


@auth_bp.route("/auth/me/photo", methods=["PUT"])
@require_role("ADMIN", "ORGANIZER", "PARTICIPANT")
def update_my_photo():
    """
    Atualiza a foto de perfil do usuário logado
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    parameters:
      - in: body
        name: body
        required: true
        schema:
          type: object
          required: [photo]
          properties:
            photo:
              type: string
              description: Imagem em data URL (jpeg, png ou webp), até ~300 KB
    responses:
      200:
        description: Foto atualizada
      400:
        description: Imagem inválida ou grande demais
    """
    user, err = _current_user_or_404()
    if err:
        return err

    photo = (request.get_json(silent=True) or {}).get("photo") or ""
    if not isinstance(photo, str) or not photo.startswith(ALLOWED_PHOTO_PREFIXES):
        return error_response("INVALID_PHOTO", "Photo must be a JPEG, PNG or WEBP image.", 400)
    if len(photo) > MAX_PHOTO_LENGTH:
        return error_response("PHOTO_TOO_LARGE", "Photo is too large.", 400)

    user.photo = photo
    user.updated_at = _now_iso()
    db.session.commit()
    return jsonify(user.to_dict(include_photo=True)), 200


@auth_bp.route("/auth/me/photo", methods=["DELETE"])
@require_role("ADMIN", "ORGANIZER", "PARTICIPANT")
def delete_my_photo():
    """
    Remove a foto de perfil do usuário logado
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    responses:
      200:
        description: Foto removida
    """
    user, err = _current_user_or_404()
    if err:
        return err
    user.photo = None
    user.updated_at = _now_iso()
    db.session.commit()
    return jsonify(user.to_dict(include_photo=True)), 200


@auth_bp.route("/auth/me/organizer-request", methods=["POST"])
@require_role("PARTICIPANT")
def request_organizer_role():
    """
    Participante pede para se tornar organizador
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    parameters:
      - in: body
        name: body
        required: true
        schema:
          type: object
          required: [reason]
          properties:
            reason:
              type: string
              example: "Sou professor de SI e vou organizar a semana acadêmica."
    responses:
      201:
        description: Pedido registrado
      400:
        description: Motivo não informado
      409:
        description: Já existe um pedido pendente
    """
    user, err = _current_user_or_404()
    if err:
        return err

    reason = ((request.get_json(silent=True) or {}).get("reason") or "").strip()
    if not reason:
        return error_response("VALIDATION_ERROR", "Field reason is required.", 400)
    if len(reason) > 500:
        return error_response("VALIDATION_ERROR", "reason must have at most 500 characters.", 400)
    if user.organizer_request_status == "PENDING":
        return error_response("REQUEST_ALREADY_PENDING", "There is already a pending organizer request.", 409)

    user.organizer_request_status = "PENDING"
    user.organizer_request_reason = reason
    user.organizer_request_at = _now_iso()
    user.updated_at = _now_iso()
    db.session.commit()
    return jsonify(user.to_dict()), 201


@auth_bp.route("/auth/users", methods=["GET"])
@require_role("ADMIN")
def list_users():
    """
    Lista os usuários (somente ADMIN)
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    parameters:
      - in: query
        name: role
        type: string
        enum: [ADMIN, ORGANIZER, PARTICIPANT]
      - in: query
        name: request
        type: string
        enum: [PENDING]
        description: Filtra quem tem pedido de organizador pendente
      - in: query
        name: q
        type: string
        description: Busca por nome ou e-mail
    responses:
      200:
        description: Lista de usuários
      403:
        description: Apenas ADMIN
    """
    query = User.query
    role = (request.args.get("role") or "").strip().upper()
    if role:
        if role not in VALID_ROLES:
            return error_response("VALIDATION_ERROR", "Invalid role filter.", 400)
        query = query.filter_by(role=role)
    if (request.args.get("request") or "").strip().upper() == "PENDING":
        query = query.filter_by(organizer_request_status="PENDING")
    term = (request.args.get("q") or "").strip().lower()
    if term:
        like = f"%{term}%"
        query = query.filter(db.or_(db.func.lower(User.name).like(like), db.func.lower(User.email).like(like)))
    users = query.order_by(User.name.asc()).all()
    return jsonify([u.to_dict() for u in users]), 200


@auth_bp.route("/auth/users/<string:user_id>", methods=["PATCH"])
@require_role("ADMIN")
def update_user(user_id):
    """
    Altera o perfil ou ativa/desativa um usuário (somente ADMIN)
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    parameters:
      - in: path
        name: user_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          type: object
          properties:
            role:
              type: string
              enum: [ADMIN, ORGANIZER, PARTICIPANT]
            is_active:
              type: boolean
    responses:
      200:
        description: Usuário atualizado
      400:
        description: Dados inválidos
      404:
        description: Usuário não encontrado
      409:
        description: O administrador não pode alterar a própria conta
    """
    user = db.session.get(User, user_id)
    if not user:
        return error_response("USER_NOT_FOUND", "User not found.", 404)
    if user.user_id == request.current_user["sub"]:
        return error_response("CANNOT_CHANGE_SELF", "Administrators cannot change their own account here.", 409)

    data = request.get_json(silent=True) or {}
    if "role" in data:
        role = str(data.get("role") or "").strip().upper()
        if role not in VALID_ROLES:
            return error_response("VALIDATION_ERROR", "Invalid role.", 400)
        user.role = role
        if role != "PARTICIPANT" and user.organizer_request_status == "PENDING":
            user.organizer_request_status = "APPROVED"
    if "is_active" in data:
        if not isinstance(data["is_active"], bool):
            return error_response("VALIDATION_ERROR", "is_active must be true or false.", 400)
        user.is_active = data["is_active"]

    user.updated_at = _now_iso()
    db.session.commit()
    return jsonify(user.to_dict()), 200


@auth_bp.route("/auth/users/<string:user_id>/organizer-request", methods=["PATCH"])
@require_role("ADMIN")
def decide_organizer_request(user_id):
    """
    Aprova ou recusa o pedido de organizador (somente ADMIN)
    ---
    tags:
      - Identity
    security:
      - Bearer: []
    parameters:
      - in: path
        name: user_id
        type: string
        required: true
      - in: body
        name: body
        required: true
        schema:
          type: object
          required: [approve]
          properties:
            approve:
              type: boolean
    responses:
      200:
        description: Pedido decidido
      404:
        description: Usuário não encontrado
      409:
        description: Não há pedido pendente
    """
    user = db.session.get(User, user_id)
    if not user:
        return error_response("USER_NOT_FOUND", "User not found.", 404)
    if user.organizer_request_status != "PENDING":
        return error_response("NO_PENDING_REQUEST", "This user has no pending organizer request.", 409)

    approve = (request.get_json(silent=True) or {}).get("approve")
    if not isinstance(approve, bool):
        return error_response("VALIDATION_ERROR", "approve must be true or false.", 400)

    user.organizer_request_status = "APPROVED" if approve else "REJECTED"
    if approve:
        user.role = "ORGANIZER"
    user.updated_at = _now_iso()
    db.session.commit()
    return jsonify(user.to_dict()), 200


@auth_bp.route("/internal/users/by-email", methods=["GET"])
@require_internal_service
def get_user_by_email_internal():
    email = (request.args.get("email") or "").strip().lower()
    user = User.query.filter_by(email=email).first() if email else None
    if not user:
        return error_response("USER_NOT_FOUND", "User not found.", 404)
    return jsonify({
        "user_id": user.user_id,
        "name": user.name,
        "email": user.email,
        "role": user.role
    }), 200
