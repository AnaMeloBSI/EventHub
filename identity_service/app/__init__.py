from flask import Flask
from sqlalchemy import inspect, text
from app.config import Config
from app.extensions import db, swagger
from app.routes.auth_routes import auth_bp
from app.services.auth_service import seed_default_admin

def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)

    db.init_app(app)
    swagger.init_app(app)

    app.register_blueprint(auth_bp)

    with app.app_context():
        db.create_all()
        _add_missing_columns()
        seed_default_admin()

    return app


def _add_missing_columns():
    columns = {c["name"] for c in inspect(db.engine).get_columns("users")}
    new_columns = {
        "photo": "TEXT",
        "organizer_request_status": "VARCHAR(20)",
        "organizer_request_reason": "TEXT",
        "organizer_request_at": "VARCHAR(30)",
    }
    with db.engine.begin() as conn:
        for name, sql_type in new_columns.items():
            if name not in columns:
                conn.execute(text(f"ALTER TABLE users ADD COLUMN {name} {sql_type}"))
