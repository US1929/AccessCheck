import json
import sqlite3
import threading
from pathlib import Path

from .schemas import HistoryPoint, ScanResult


class ScanStorage:
    def __init__(self, db_path: str) -> None:
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._connection = sqlite3.connect(db_path, check_same_thread=False)
        self._connection.row_factory = sqlite3.Row
        self._lock = threading.Lock()

    def initialize(self) -> None:
        with self._lock:
            cursor = self._connection.cursor()
            cursor.executescript(
                """
                CREATE TABLE IF NOT EXISTS scans (
                    scan_id TEXT PRIMARY KEY,
                    url TEXT NOT NULL,
                    domain TEXT NOT NULL,
                    scanned_at TEXT NOT NULL,
                    score INTEGER NOT NULL,
                    critical INTEGER NOT NULL,
                    serious INTEGER NOT NULL,
                    moderate INTEGER NOT NULL,
                    minor INTEGER NOT NULL,
                    payload_json TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_scans_domain_date
                ON scans(domain, scanned_at DESC);
                """
            )
            self._connection.commit()

    def save_scan(self, result: ScanResult) -> None:
        payload_json = result.model_dump_json()
        with self._lock:
            cursor = self._connection.cursor()
            cursor.execute(
                """
                INSERT INTO scans (
                    scan_id,
                    url,
                    domain,
                    scanned_at,
                    score,
                    critical,
                    serious,
                    moderate,
                    minor,
                    payload_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    result.scan_id,
                    str(result.url),
                    result.domain,
                    result.scanned_at.isoformat(),
                    result.summary.score,
                    result.summary.by_severity["critical"],
                    result.summary.by_severity["serious"],
                    result.summary.by_severity["moderate"],
                    result.summary.by_severity["minor"],
                    payload_json,
                ),
            )
            self._connection.commit()

    def list_history(self, domain: str, limit: int = 30) -> list[HistoryPoint]:
        with self._lock:
            cursor = self._connection.cursor()
            rows = cursor.execute(
                """
                SELECT scan_id, scanned_at, score, critical, serious, moderate, minor
                FROM scans
                WHERE domain = ?
                ORDER BY scanned_at DESC
                LIMIT ?
                """,
                (domain, limit),
            ).fetchall()

        history = [
            HistoryPoint(
                scan_id=row["scan_id"],
                scanned_at=row["scanned_at"],
                score=row["score"],
                critical=row["critical"],
                serious=row["serious"],
                moderate=row["moderate"],
                minor=row["minor"],
            )
            for row in rows
        ]
        history.reverse()
        return history

    def get_scan_payload(self, scan_id: str) -> dict | None:
        with self._lock:
            cursor = self._connection.cursor()
            row = cursor.execute(
                "SELECT payload_json FROM scans WHERE scan_id = ?",
                (scan_id,),
            ).fetchone()

        if not row:
            return None

        return json.loads(row["payload_json"])
