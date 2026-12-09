from flask import Flask
from sqlalchemy import inspect, text
from app.config import Config
from app.extensions import db, swagger
from app.routes.event_routes import event_bp


def create_app(test_config=None):
    app = Flask(__name__)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    app.config["SWAGGER"] = {
        "title": "EventHub - MS Events API",
        "uiversion": 3,
        "securityDefinitions": {
            "Bearer": {
                "type": "apiKey",
                "name": "Authorization",
                "in": "header",
                "description": "JWT Authorization header: Bearer <token>"
            }
        }
    }

    db.init_app(app)
    swagger.init_app(app)
    app.register_blueprint(event_bp)

    with app.app_context():
        db.create_all()
        _add_missing_columns()

    return app


def _add_missing_columns():
    columns = {c["name"] for c in inspect(db.engine).get_columns("events")}
    with db.engine.begin() as conn:
        if "status_reason" not in columns:
            conn.execute(text("ALTER TABLE events ADD COLUMN status_reason TEXT"))
        if "archived" not in columns:
            conn.execute(text("ALTER TABLE events ADD COLUMN archived BOOLEAN NOT NULL DEFAULT 0"))
        if "campus" not in columns:
            conn.execute(text("ALTER TABLE events ADD COLUMN campus VARCHAR(60) NOT NULL DEFAULT 'Januária'"))
        if "speaker_name" not in columns:
            conn.execute(text("ALTER TABLE events ADD COLUMN speaker_name VARCHAR(120)"))
        if "speaker_email" not in columns:
            conn.execute(text("ALTER TABLE events ADD COLUMN speaker_email VARCHAR(120)"))
