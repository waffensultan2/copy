import json

import boto3
from boto3.dynamodb.types import TypeSerializer

client = boto3.client("dynamodb")
serializer = TypeSerializer()
s3 = boto3.client("s3")
BUCKET = "eventpass-pipeline-bucket"

my_tables = {
    "eventpass-data-interns-events": "events.json",
    "eventpass-data-interns-users": "users.json",
    "eventpass-data-interns-booths": "booths.json",
    "eventpass-data-interns-passes": "passes.json",
    "eventpass-data-interns-surveys": "surveys.json",
    "eventpass-data-interns-survey-responses": "survey-responses.json",
    "eventpass-data-interns-visits": "visits.json"
}


def export_to_s3(table_name, bucket, key):
    items = []
    paginator = client.get_paginator("scan")
    for page in paginator.paginate(TableName=table_name):
        items.extend(
            page["Items"]
        )  # already in low-level {"S":...} format from client.scan
    s3.put_object(Bucket=bucket, Key=key, Body=json.dumps(items))
    print(f"Exported {len(items)} items from {table_name} to s3://{bucket}/{key}")


for table, filename in my_tables.items():
    export_to_s3(table, BUCKET, f"raw/{filename}")
