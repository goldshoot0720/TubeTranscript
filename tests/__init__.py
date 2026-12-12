"""Offline fixtures shared by HTTP and end-to-end job tests."""

import json

import requests


def response(data, status=200):
    result = requests.Response()
    result.status_code = status
    result._content = json.dumps(data).encode()
    return result
