import boto3

client = boto3.client("dynamodb")
table_names = [
    "eventpass-data-interns-events",
    "eventpass-data-interns-users",
    "eventpass-data-interns-booths",
    "eventpass-data-interns-passes",
    "eventpass-data-interns-surveys",
    "eventpass-data-interns-survey-responses",
    "eventpass-data-interns-visits",
]

for name in table_names:
    client.create_table(
        TableName=name,
        AttributeDefinitions=[{"AttributeName": "id", "AttributeType": "S"}],
        KeySchema=[{"AttributeName": "id", "KeyType": "HASH"}],
        BillingMode="PAY_PER_REQUEST",
    )
    print(f"Creating {name}...")

waiter = client.get_waiter("table_exists")
for name in table_names:
    waiter.wait(TableName=name)
    print(f"{name} is active")
