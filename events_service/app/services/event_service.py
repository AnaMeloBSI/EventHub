
from datetime import datetime, timezone
from app.extensions import db
from app.models.event import Event, utc_now_iso

ALLOWED_EVENT_TYPES = {"LECTURE", "WORKSHOP", "COURSE", "ACADEMIC_WEEK", "OTHER"}
IFNMG_CAMPI = (
    "Almenara", "Araçuaí", "Arinos", "Diamantina", "Janaúba", "Januária",
    "Montes Claros", "Pirapora", "Porteirinha", "Salinas", "Teófilo Otoni",
)
DEFAULT_CAMPUS = "Januária"
REQUIRED_FIELDS = {"title", "description", "event_type", "location", "start_at", "end_at", "capacity"}


class BusinessError(Exception):
    def __init__(self, status_code, code, message, details=None):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}


def _parse_iso_datetime(value, field_name):
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        raise BusinessError(400, "INVALID_DATETIME", f"Field '{field_name}' must be ISO 8601 UTC.")


def _validate_event_payload(data, partial=False):
    if not isinstance(data, dict):
        raise BusinessError(400, "INVALID_JSON", "Request body must be a valid JSON object.")

    if not partial:
        missing = [f for f in REQUIRED_FIELDS if f not in data or data[f] in (None, "")]
        if missing:
            raise BusinessError(400, "MISSING_FIELDS", "Missing required fields.", {"missing": missing})

    if "event_type" in data and data["event_type"] not in ALLOWED_EVENT_TYPES:
        raise BusinessError(
            400,
            "INVALID_EVENT_TYPE",
            f"event_type must be one of {sorted(ALLOWED_EVENT_TYPES)}."
        )

    if "campus" in data and data["campus"] not in IFNMG_CAMPI:
        raise BusinessError(
            400,
            "INVALID_CAMPUS",
            f"campus must be one of {list(IFNMG_CAMPI)}."
        )

    if "capacity" in data:
        if not isinstance(data["capacity"], int) or isinstance(data["capacity"], bool) or data["capacity"] <= 0:
            raise BusinessError(400, "INVALID_CAPACITY", "capacity must be an integer greater than zero.")

    if "start_at" in data and "end_at" in data:
        start_dt = _parse_iso_datetime(data["start_at"], "start_at")
        end_dt = _parse_iso_datetime(data["end_at"], "end_at")
        if end_dt <= start_dt:
            raise BusinessError(400, "INVALID_DATE_RANGE", "end_at must be later than start_at.")


def create_event(data, organizer_id):
    _validate_event_payload(data, partial=False)
    event = Event(
        title=data["title"].strip(),
        description=data["description"].strip(),
        event_type=data["event_type"],
        location=data["location"].strip(),
        campus=data.get("campus") or DEFAULT_CAMPUS,
        start_at=data["start_at"],
        end_at=data["end_at"],
        capacity=data["capacity"],
        organizer_id=organizer_id,
        status="PENDING",
    )
    db.session.add(event)
    db.session.commit()
    return event


def list_events(only_approved=True):
    query = Event.query
    if only_approved:
        query = query.filter_by(status="APPROVED")
    return query.order_by(Event.start_at.asc()).all()


def list_my_events(organizer_id):
    return Event.query.filter_by(
        organizer_id=organizer_id
    ).order_by(
        Event.start_at.asc()
    ).all()


def get_event_by_id(event_id, only_approved=True):
    event = db.session.get(Event, event_id)
    if not event or (only_approved and event.status != "APPROVED"):
        raise BusinessError(404, "EVENT_NOT_FOUND", "Event was not found.")
    return event


def update_event(event_id, data, current_user):
    event = db.session.get(Event, event_id)
    if not event:
        raise BusinessError(404, "EVENT_NOT_FOUND", "Event was not found.")

    if current_user["role"] != "ADMIN" and event.organizer_id != current_user["user_id"]:
        raise BusinessError(403, "FORBIDDEN", "You can only edit your own events.")

    _validate_event_payload(data, partial=True)

    merged_start = data.get("start_at", event.start_at)
    merged_end = data.get("end_at", event.end_at)
    if _parse_iso_datetime(merged_end, "end_at") <= _parse_iso_datetime(merged_start, "start_at"):
        raise BusinessError(400, "INVALID_DATE_RANGE", "end_at must be later than start_at.")

    for field in ("title", "description", "event_type", "location", "campus", "start_at", "end_at", "capacity"):
        if field in data:
            val = data[field].strip() if isinstance(data[field], str) else data[field]
            setattr(event, field, val)

    event.updated_at = utc_now_iso()
    db.session.commit()
    return event


ALLOWED_STATUS_FILTERS = {"PENDING", "APPROVED", "REJECTED", "CANCELLED"}


def list_events_by_status(status=None):
    query = Event.query
    if status:
        status = status.strip().upper()
        if status not in ALLOWED_STATUS_FILTERS:
            raise BusinessError(
                400,
                "INVALID_STATUS",
                f"status must be one of {sorted(ALLOWED_STATUS_FILTERS)}."
            )
        query = query.filter_by(status=status)
    return query.order_by(Event.start_at.asc()).all()


def _clean_reason(reason):
    if reason is None:
        return None
    if not isinstance(reason, str):
        raise BusinessError(400, "INVALID_REASON", "reason must be a string.")
    reason = reason.strip()
    if len(reason) > 500:
        raise BusinessError(400, "INVALID_REASON", "reason must have at most 500 characters.")
    return reason or None


def _get_event_or_404(event_id):
    event = db.session.get(Event, event_id)
    if not event:
        raise BusinessError(404, "EVENT_NOT_FOUND", "Event was not found.")
    return event


def approve_event(event_id):
    event = _get_event_or_404(event_id)
    if event.status == "APPROVED":
        raise BusinessError(409, "ALREADY_APPROVED", "Event is already approved.")
    if event.status == "CANCELLED":
        raise BusinessError(409, "EVENT_CANCELLED", "A cancelled event cannot be approved.")
    event.status = "APPROVED"
    event.status_reason = None
    event.archived = False
    event.updated_at = utc_now_iso()
    db.session.commit()
    return event


def reject_event(event_id, reason=None):
    event = _get_event_or_404(event_id)
    if event.status == "REJECTED":
        raise BusinessError(409, "ALREADY_REJECTED", "Event is already rejected.")
    if event.status != "PENDING":
        raise BusinessError(409, "EVENT_NOT_PENDING", "Only pending events can be rejected.")
    event.status = "REJECTED"
    event.status_reason = _clean_reason(reason)
    event.updated_at = utc_now_iso()
    db.session.commit()
    return event


def cancel_event(event_id, reason):
    event = _get_event_or_404(event_id)
    reason = _clean_reason(reason)
    if not reason:
        raise BusinessError(400, "MISSING_REASON", "A reason is required to cancel an event.")
    if event.status == "CANCELLED":
        raise BusinessError(409, "ALREADY_CANCELLED", "Event is already cancelled.")
    if event.status != "APPROVED":
        raise BusinessError(409, "EVENT_NOT_APPROVED", "Only approved events can be cancelled.")
    event.status = "CANCELLED"
    event.status_reason = reason
    event.updated_at = utc_now_iso()
    db.session.commit()
    return event


def _has_ended(event):
    end_dt = _parse_iso_datetime(event.end_at, "end_at")
    if end_dt.tzinfo is None:
        end_dt = end_dt.replace(tzinfo=timezone.utc)
    return end_dt < datetime.now(timezone.utc)


def set_event_archived(event_id, archived):
    event = _get_event_or_404(event_id)
    if not isinstance(archived, bool):
        raise BusinessError(400, "INVALID_ARCHIVED", "archived must be true or false.")

    can_archive = event.status in ("REJECTED", "CANCELLED") or (
        event.status == "APPROVED" and _has_ended(event)
    )
    if not can_archive:
        raise BusinessError(
            409,
            "EVENT_NOT_ARCHIVABLE",
            "Only rejected, cancelled or finished events can be archived."
        )

    event.archived = archived
    event.updated_at = utc_now_iso()
    db.session.commit()
    return event
