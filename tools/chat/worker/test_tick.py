"""Тести клієнта тіку (tools/chat/worker/tick.py): без мережі — підмінений opener."""
import io
import json
import unittest
import urllib.error

import tick


class Cfg:
    def __init__(self, key="k" * 32):
        self.key, self.base = key, "https://example.test"


class Resp(io.BytesIO):
    def __init__(self, status, body):
        super().__init__(json.dumps(body).encode()); self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class TickTest(unittest.TestCase):
    def test_ok_and_header(self):
        seen = {}

        def op(req, timeout):
            seen.update(url=req.full_url, key=req.get_header("X-bot-key"), timeout=timeout, method=req.get_method())
            return Resp(200, {"ok": True, "sla": {"sent": 1}})
        self.assertEqual(tick.main(cfg=Cfg(), opener=op), 0)
        self.assertEqual(seen, {"url": "https://example.test/api/bot/tick", "key": "k" * 32, "timeout": 30, "method": "POST"})

    def test_skipped_is_ok(self):
        self.assertEqual(tick.main(cfg=Cfg(), opener=lambda r, timeout: Resp(200, {"ok": True, "skipped": True})), 0)

    def test_http_error(self):
        def op(req, timeout):
            raise urllib.error.HTTPError(req.full_url, 401, "x", {}, io.BytesIO(b'{"error":"bad"}'))
        self.assertEqual(tick.main(cfg=Cfg(), opener=op), 1)

    def test_network_error(self):
        def op(req, timeout):
            raise urllib.error.URLError("down")
        self.assertEqual(tick.main(cfg=Cfg(), opener=op), 1)

    def test_no_key(self):
        self.assertEqual(tick.main(cfg=Cfg(key="")), 2)


if __name__ == "__main__":
    unittest.main()
