locals {
  s3_bucket_folders = [
    "raw/",
    "athena-results/",
  ]
}

resource "aws_s3_bucket" "eventpass_pipeline_bucket" {
  bucket = "eventpass-pipeline-bucket"
}

resource "aws_s3_object" "folder_bucket" {
  bucket       = aws_s3_bucket.eventpass_pipeline_bucket.id
  for_each     = toset(local.s3_bucket_folders)
  key          = each.value
  content_type = "application/x-directory"
}
