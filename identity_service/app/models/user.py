import uuid
from datetime import datetime, timezone
from werkzeug.security import generate_password_hash, check_password_hash
from app.extensions import db

class User(db.Model):
    __tablename__ = "users"

    user_id = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(db.String(20), nullable=False, default="PARTICIPANT")
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    photo = db.Column(db.Text, nullable=True)
    organizer_request_status = db.Column(db.String(20), nullable=True)
    organizer_request_reason = db.Column(db.Text, nullable=True)
    organizer_request_at = db.Column(db.String(30), nullable=True)
    created_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))
    updated_at = db.Column(db.String(30), nullable=False, default=lambda: datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"))

    def set_password(self, password: str):
        self.password_hash = generate_password_hash(password)

    def check_password(self, password: str) -> bool:
        return check_password_hash(self.password_hash, password)

    def to_dict(self, include_photo=False):
        data = {
            "user_id": self.user_id,
            "name": self.name,
            "email": self.email,
            "role": self.role,
            "is_active": self.is_active,
            "has_photo": bool(self.photo),
            "organizer_request_status": self.organizer_request_status,
            "organizer_request_reason": self.organizer_request_reason,
            "organizer_request_at": self.organizer_request_at,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }
        if include_photo:
            data["photo"] = self.photo
        return data