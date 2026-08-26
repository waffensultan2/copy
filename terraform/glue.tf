# IAM Role that Glue will assume
resource "aws_iam_role" "glue_role" {
  name = "eventpass-glue-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Principal = {
          Service = "glue.amazonaws.com"
        }
        Action = "sts:AssumeRole"
      }
    ]
  })
}

# AWS managed Glue service policy
resource "aws_iam_role_policy_attachment" "glue_service_role" {
  role       = aws_iam_role.glue_role.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSGlueServiceRole"
}

# S3 permissions for Glue
resource "aws_iam_role_policy" "glue_s3_policy" {
  name = "eventpass-glue-s3-policy"
  role = aws_iam_role.glue_role.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "s3:ListBucket"
        ]
        Resource = "arn:aws:s3:::eventpass-pipeline-bucket"
      },
      {
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:PutObject",
          "s3:DeleteObject"
        ]
        Resource = "arn:aws:s3:::eventpass-pipeline-bucket/*"
      }
    ]
  })
}

resource "aws_glue_catalog_database" "eventpass" {
  name = "eventpass"
}

resource "aws_glue_crawler" "curated" {
  name          = "eventpass-curated-crawler"
  role          = aws_iam_role.glue_role.arn
  database_name = aws_glue_catalog_database.eventpass.name

  s3_target {
    path = "s3://${aws_s3_bucket.eventpass_pipeline_bucket.id}/curated/"
  }

  # Keep the catalog in sync during re-run
  schema_change_policy {
    update_behavior = "UPDATE_IN_DATABASE"
    delete_behavior = "DEPRECATE_IN_DATABASE"
  }
}
