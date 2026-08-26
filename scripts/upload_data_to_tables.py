import json
import os

import boto3

client = boto3.client("dynamodb")

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
DATASET_DIR = os.path.join(SCRIPT_DIR, "..", "dataset")


def chunks(lst, n=25):
    for i in range(0, len(lst), n):
        yield lst[i : i + n]


def load_table(table_name, filepath):
    items = json.load(open(filepath))
    for batch in chunks(items):
        request_items = {table_name: [{"PutRequest": {"Item": item}} for item in batch]}
        response = client.batch_write_item(RequestItems=request_items)
        unprocessed = response.get("UnprocessedItems", {})
        while unprocessed:
            response = client.batch_write_item(RequestItems=unprocessed)
            unprocessed = response.get("UnprocessedItems", {})
    print(f"Loaded {len(items)} items into {table_name}")


file_map = {
    "eventpass-data-interns-events": "events.json",
    "eventpass-data-interns-users": "users.json",
    "eventpass-data-interns-booths": "booths.json",
    "eventpass-data-interns-passes": "passes.json",
    "eventpass-data-interns-surveys": "surveys.json",
    "eventpass-data-interns-survey-responses": "survey-responses.json",
    "eventpass-data-interns-visits": "visits.json",
}

for table, filename in file_map.items():
    full_path = os.path.join(DATASET_DIR, filename)
    load_table(table, full_path)
