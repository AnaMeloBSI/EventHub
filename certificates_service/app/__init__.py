from flask import Flask
from sqlalchemy import inspect, text
from app.config import Config
from app.extensions import db, swagger
from app.routes.certificate_routes import cert_bp

def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)

    db.init_app(app)
    swagger.init_app(app)

    app.register_blueprint(cert_bp)

    with app.app_context():
        db.create_all()
        _add_missing_columns()

    return app


def _add_missing_columns():
    columns = {c["name"] for c in inspect(db.engine).get_columns("certificates")}
    with db.engine.begin() as conn:
        if "role" not in columns:
            conn.execute(text("ALTER TABLE certificates ADD COLUMN role VARCHAR(20) NOT NULL DEFAULT 'PARTICIPANT'"))
        if "holder_email" not in columns:
            conn.execute(text("ALTER TABLE certificates ADD COLUMN holder_email VARCHAR(120)"))
