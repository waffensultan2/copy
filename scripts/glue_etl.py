import sys

import pyspark.sql.functions as F
from awsglue.context import GlueContext
from awsglue.job import Job
from awsglue.utils import getResolvedOptions
from pyspark.context import SparkContext
from pyspark.sql import Window
from pyspark.sql.types import ArrayType, StringType, StructField, StructType

args = getResolvedOptions(sys.argv, ["JOB_NAME", "BUCKET"])
sc = SparkContext()
glue = GlueContext(sc)
spark = glue.spark_session
job = Job(glue)
job.init(args["JOB_NAME"], args)
BUCKET = args["BUCKET"]
RAW = f"s3://{BUCKET}/raw"
CUR = f"s3://{BUCKET}/clean/curated"


# ---- helper: unwrap DynamoDB-typed columns ({"S":..}/{"N":..}/{"BOOL":..}) ----
def unwrap(df):
    for c, t in df.dtypes:
        if t.startswith("struct"):
            fields = [f.name for f in df.schema[c].dataType.fields]
            src = "S" if "S" in fields else ("N" if "N" in fields else "BOOL")
            col = F.col(f"{c}.{src}")
            if src == "N":
                col = col.cast("double")
            if src == "BOOL":
                col = col.cast("boolean")
            df = df.withColumn(c, col)
    return df


def load(name):
    return unwrap(spark.read.option("multiLine", True).json(f"{RAW}/{name}.json"))


events = load("events")
users = load("users")
booths = load("booths")
passes = load("passes")
visits = load("visits")
surveys = load("surveys")
responses = load("survey-responses")

# ---- dimensions ----
events_clean = (
    events.dropna(subset=["id", "name", "startDate", "endDate"])
    .filter(~F.col("isDeleted"))
    .withColumn("start_ts", F.to_timestamp("startDate"))
    .withColumn("end_ts", F.to_timestamp("endDate"))
    .filter(
        F.col("start_ts").isNotNull() & F.col("end_ts").isNotNull()
    )  # drop unparseable dates
    .filter(F.col("start_ts") <= F.col("end_ts"))  # drop end-before-start
    .filter(F.col("maxCapacity") > 0)  # drop nonsensical capacity
    .dropDuplicates(["id"])
    .dropDuplicates(["name", "venue", "startDate"])  # same event re-entered
)
dim_events = events_clean.selectExpr(
    "id as event_id",
    "name",
    "venue",
    "startDate as start_date",
    "endDate as end_date",
    "cast(maxCapacity as int) as max_capacity",
    "status",
    "createdBy as created_by",
)

VALID_ROLES = {"admin", "staff", "operator", "organizer"}
VALID_STATUSES = {"active", "inactive", "suspended"}
EMAIL_RE = r"^[^@\s]+@[^@\s]+\.[^@\s]+$"
users_clean = (
    users.dropna(subset=["id", "name", "email"])
    .filter(~F.col("isDeleted"))
    .filter(F.col("email").rlike(EMAIL_RE))
    .filter(F.col("role").isin(VALID_ROLES))
    .filter(F.col("status").isin(VALID_STATUSES))
    .filter(F.col("createdAt") <= F.col("updatedAt"))
    .withColumn("email", F.lower(F.trim(F.col("email"))))  # normalize before dedup
)
w = Window.partitionBy("email").orderBy(F.col("updatedAt").desc())
users_latest = (
    users_clean.withColumn("rn", F.row_number().over(w))
    .filter(F.col("rn") == 1)
    .drop("rn")
)
dim_users = users_latest.selectExpr("id as user_id", "name", "email", "role", "status")

booths_clean = (
    booths.dropna(subset=["id", "name", "eventId"])
    .filter(~F.col("isDeleted"))
    .filter(F.col("createdAt") <= F.col("updatedAt"))  # sanity check on the "dates"
    .dropDuplicates(["id"])
    .dropDuplicates(["eventId", "name"])  # same vendor/booth name per event = dup
)
dim_booths = booths_clean.selectExpr(
    "id as booth_id", "name", "eventId as event_id", "createdBy as created_by"
)

# ---- explode questionsJson -> dim_questions ----
q_schema = ArrayType(
    StructType(
        [
            StructField("id", StringType()),
            StructField("type", StringType()),
            StructField("label", StringType()),
        ]
    )
)
dim_questions = surveys.withColumn(
    "q", F.explode(F.from_json("questionsJson", q_schema))
).selectExpr(
    "q.id as question_id",
    "id as survey_id",
    "eventId as event_id",
    "q.type as type",
    "q.label as label",
)

# ---- explode answersJson -> fact_survey_answers ----
a_schema = ArrayType(
    StructType(
        [StructField("questionId", StringType()), StructField("value", StringType())]
    )
)

responses_clean = (
    responses.dropna(subset=["id", "surveyId", "eventId", "guestId", "submittedAt"])
    .filter(~F.col("isDeleted"))
    .withColumn("submitted_ts", F.to_timestamp("submittedAt"))
    .filter(F.col("submitted_ts").isNotNull())  # drop unparseable dates
    .filter(
        F.col("submitted_ts") <= F.current_timestamp()
    )  # drop future-dated submissions
    .dropDuplicates(["id"])
)
# keep only the latest response per guest per survey
w = Window.partitionBy("surveyId", "guestId").orderBy(F.col("submitted_ts").desc())
responses_latest = (
    responses_clean.withColumn("rn", F.row_number().over(w))
    .filter(F.col("rn") == 1)
    .drop("rn", "submitted_ts")
)
fact_survey_answers = responses_latest.withColumn(
    "a", F.explode(F.from_json("answersJson", a_schema))
).selectExpr(
    "id as response_id",
    "surveyId as survey_id",
    "eventId as event_id",
    "guestId as guest_id",
    "a.questionId as question_id",
    "a.value as value",
    "cast(submittedAt as timestamp) as submitted_at",
)

# ---- facts ----
VALID_STATUSES = {"active", "expired", "used", "pending"}
VALID_PASS_TYPES = {"General Admission", "VIP", "Speaker", "Exhibitor", "Media"}
passes_clean = (
    passes.dropna(subset=["id", "guestId", "eventId"])
    .filter(~F.col("isDeleted"))
    .filter(F.col("createdAt") <= F.col("updatedAt"))
    .filter(F.col("status").isin(VALID_STATUSES))
    .filter(F.col("passType").isin(VALID_PASS_TYPES))
    .dropDuplicates(["id"])
    .dropDuplicates(["qrCode"])  # each QR code must map to exactly one pass
    .dropDuplicates(["guestId", "eventId"])  # one pass per guest per event
)
fact_passes = passes_clean.selectExpr(
    "id as pass_id",
    "guestId as guest_id",
    "eventId as event_id",
    "company",
    "jobRole as job_role",
    "passType as pass_type",
    "status",
    "rewardClaimed as reward_claimed",
)

visits_clean = (
    visits.dropna(subset=["id", "passId", "eventId", "boothId", "visitedAt"])
    .filter(~F.col("isDeleted"))
    .withColumn("visited_ts", F.to_timestamp("visitedAt"))
    .filter(F.col("visited_ts").isNotNull())  # drop unparseable dates
    .filter(F.col("visited_ts") <= F.current_timestamp())  # drop future-dated scans
    .dropDuplicates(["id"])
    .dropDuplicates(
        ["passId", "boothId", "visitedAt"]
    )  # exact duplicate scan, not a repeat visit
    .drop("visited_ts")
)
fact_visits = visits_clean.selectExpr(
    "id as visit_id",
    "passId as pass_id",
    "eventId as event_id",
    "boothId as booth_id",
    "cast(visitedAt as timestamp) as visited_at",
    "operatorId as operator_id",
)


def write(df, name, partition=False):
    w = df.write.mode("overwrite").format("parquet")
    if partition:
        w = w.partitionBy("event_id")
    w.save(f"{CUR}/{name}")


write(dim_events, "dim_events")
write(dim_users, "dim_users")
write(dim_booths, "dim_booths")
write(dim_questions, "dim_questions")
write(fact_passes, "fact_passes", True)
write(fact_visits, "fact_visits", True)
write(fact_survey_answers, "fact_survey_answers", True)
job.commit()
