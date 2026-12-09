"""Fetch public conference metadata into a separate, resumable staging directory."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

SOURCES = {
    "iclr": "https://media.githubusercontent.com/media/papercopilot/paperlists/main/iclr/iclr2027.json",
    "neurips_abstracts": "https://neurips.cc/static/virtual/data/neurips-2026-abstracts.json",
    "icml_abstracts": "https://icml.cc/static/virtual/data/icml-2026-abstracts.json",
    "neurips_program": "https://neurips.cc/static/virtual/data/neurips-2026-orals-posters.json",
    "icml_program": "https://icml.cc/static/virtual/data/icml-2026-orals-posters.json",
}

def download(directory, key):
    dest = directory / (key + ".json")
    if dest.exists():
        return
    session = requests.Session()
    session.mount("https://", HTTPAdapter(max_retries=Retry(total=3, backoff_factor=2, status_forcelist=[429, 502, 503, 504])))
    with session.get(SOURCES[key], stream=True, timeout=(15, 90)) as result:
        result.raise_for_status()
        tmp = dest.with_suffix(".part")
        with tmp.open("wb") as out:
            for data in result.iter_content(262144):
                out.write(data)
        if not json.loads(tmp.read_bytes()):
            raise ValueError(f"Empty response for {key}")
        tmp.replace(dest)
        print(key, dest.stat().st_size, result.headers.get("Last-Modified"), flush=True)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("directory", type=Path)
    directory = parser.parse_args().directory
    directory.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(5) as pool:
        list(pool.map(lambda key: download(directory, key), SOURCES))
